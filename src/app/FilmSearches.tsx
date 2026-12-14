import { createContext, use, useCallback, useEffect, useEffectEvent, useState, type ReactNode } from "react";
import { Link, useLocation } from "react-router";
import { CheckCircle2, CircleAlert, X } from "lucide-react";
import { api, type FilmFormat, type FilmSearch } from "@/api";
import { useLanguage } from "./Language";
import { paths } from "./paths";
import styles from "./FilmSearches.module.scss";

type Job = {
  prompt: string;
  format: FilmFormat;
  started: number;
  unread: boolean;
  result?: FilmSearch;
};

const DAY = 86_400_000;
const MAX_RECENT = 8;
export function pending(job: Job) {
  return !job.result || job.result.status === "pending";
}

export function filmKey(prompt: string, format: FilmFormat) {
  return format + ":" + prompt.trim().replace(/\s+/g, " ");
}

function load(key: string): Job[] {
  try {
    const saved: Job[] = JSON.parse(localStorage.getItem(key) ?? "[]");
    return saved.filter(job => typeof job.prompt === "string" && ["movie","tv","any"].includes(job.format)
      && job.started > Date.now() - DAY && job.result &&
      (job.result.status !== "ready" || Array.isArray(job.result.items))).slice(0, MAX_RECENT);
  } catch {
    return [];
  }
}

interface Searches {
  jobs: Job[];
  owner: number;
  start: (prompt: string, format: FilmFormat, retry?: boolean) => void;
  dismiss: (job: Job) => void;
}

const Context = createContext<Searches | null>(null);
export function useFilmSearches() {
  const context = use(Context);
  if (!context) throw new Error("Missing FilmSearchProvider");
  return context;
}

// One worker per pending search. Navigation never cancels a search and a restored
// job only checks its status, without re-submitting the prompt to the model.
function Worker({ job, update }: { job: Job; update: (data: FilmSearch) => void }) {
  const jobId = job.result?.status === "pending" ? job.result.id : undefined;
  const report = useEffectEvent(update);
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    let timer: number;
    let requesting = false;
    let failures = 0;
    async function poll() {
      window.clearTimeout(timer);
      if (requesting || (jobId && document.hidden)) return;
      requesting = true;
      try {
        const data = jobId ? await api.filmSearchStatus(jobId, signal) :
          await api.filmSearch(job.prompt, job.format, signal);
        if (signal.aborted) return;
        failures = 0;
        if (data.status !== "pending" || !jobId) return report(data);
      } catch {
        if (signal.aborted) return;
        if (!jobId || ++failures >= 4) return report({ status: "failed" });
      } finally {
        requesting = false;
      }
      timer = window.setTimeout(poll, failures ? 5000 * failures : 3000);
    }
    void poll();
    document.addEventListener("visibilitychange", poll);
    return () => {
      controller.abort();
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", poll);
    };
  }, [jobId, job.prompt, job.format]);
  return null;
}

export function FilmSearchProvider({ children, owner }: { children: ReactNode; owner: number }) {
  const storage = "aureole.filmsearch." + owner;
  const [jobs, setJobs] = useState<Job[]>(() => load(storage));
  const [toast, setToast] = useState<number>();
  const location = useLocation();
  const vi = useLanguage().language === "vi";
  const viewing = location.pathname + location.search === paths.tasteSearch && location.state?.owner === owner
    ? filmKey(location.state.prompt, location.state.format ?? "any") : null;

  useEffect(() => {
    try {
      localStorage.setItem(storage, JSON.stringify(jobs.filter(j => j.result)));
    } catch { /* Private browsing can disable storage. */ }
  }, [jobs, storage]);

  const start = useCallback((prompt: string, format: FilmFormat, retry = false) => {
    const key = filmKey(prompt, format);
    const started = Date.now();
    setJobs(previous => {
      const recent = previous.filter(j => j.started > started - DAY);
      const existing = recent.find(j => filmKey(j.prompt, j.format) === key);
      if (existing && (!retry || pending(existing))) return previous;
      const rest = recent.filter(j => j !== existing);
      const keep = [...rest.filter(pending), ...rest.filter(j => !pending(j))].slice(0, MAX_RECENT - 1);
      return [{ prompt, format, started, unread: false }, ...keep];
    });
  }, []);

  function dismiss(job: Job) {
    setJobs(prev => prev.filter(j => j !== job));
  }

  function update(job: Job, result: FilmSearch) {
    const unread = result.status !== "pending" && viewing !== filmKey(job.prompt, job.format);
    setJobs(prev => prev.map(j => j === job ? { ...j, result, unread } : j));
    if (unread) setToast(job.started);
  }

  useEffect(() => {
    if (!viewing) return;
    setJobs(prev => prev.some(j => j.unread && filmKey(j.prompt, j.format) === viewing)
      ? prev.map(j => filmKey(j.prompt, j.format) === viewing ? { ...j, unread: false } : j)
      : prev);
  }, [viewing]);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(undefined), 12000);
    return () => clearTimeout(timer);
  }, [toast]);

  const notice = jobs.find(j => j.started === toast && j.unread);
  const ready = notice?.result?.status === "ready";
  const watching = location.pathname.startsWith("/watch/") || location.pathname.startsWith("/live/");
  return (
    <Context value={{ jobs, owner, start, dismiss }}>
      {children}
      {jobs.filter(pending).map(job =>
        <Worker key={filmKey(job.prompt, job.format)} job={job} update={data => update(job, data)} />
      )}
      {notice && !watching && (
        <aside className={styles.toast} role="status">
          {ready ? <CheckCircle2 aria-hidden /> : <CircleAlert aria-hidden />}
          <Link to={paths.tasteSearch} state={{ owner, prompt: notice.prompt, format: notice.format }}>
            <strong>{ready ? (vi ? "Gợi ý đã sẵn sàng" : "Your picks are ready") : (vi ? "Chưa lấy được gợi ý" : "Search failed")}</strong>
            <span>{notice.prompt}</span>
            <b>{ready ? (vi ? "Xem kết quả" : "View results") : (vi ? "Xem chi tiết" : "View details")} →</b>
          </Link>
          <button type="button" onClick={() => setToast(undefined)} aria-label={vi ? "Đóng thông báo" : "Dismiss notification"}>
            <X aria-hidden />
          </button>
        </aside>
      )}
    </Context>
  );
}
