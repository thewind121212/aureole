import { filmKey, useFilmSearches } from "@/app/FilmSearches";
import { useEffect, useEffectEvent, useState } from "react";
import { useLocation, useNavigate } from "react-router";
import { type FilmFormat, type FilmSearch } from "@/api";
import { useLanguage } from "@/app/Language";
import { paths } from "@/app/paths";
import { Notice } from "@/components/feedback/Notice";
import { Button, ButtonLink } from "@/components/ui/Button";
import { ChoiceGroup } from "@/components/ui/ChoiceGroup";
import { ExploreCard } from "../explore/AvailableCard";
import { exploreToMediaCard } from "../explore/exploreCard";

import styles from "./Search.module.scss";

const formats = [
  { value: "any", label: "All" },
  { value: "movie", label: "Movies" },
  { value: "tv", label: "TV Shows" },
] as const;

type Picks = Extract<FilmSearch, { status: "ready" }>["items"];

/** The picks of one format: a movie or a show (the server calls TV titles "show"). */
function ofFormat(items: Picks, format: FilmFormat): Picks {
  if (format === "any") return items;
  return items.filter(item => item.title.kind === (format === "tv" ? "show" : "movie"));
}

export function FilmResults({ prompt }: { prompt: string }) {
  const vi = useLanguage().language === "vi";
  const navigate = useNavigate();
  const { state } = useLocation();
  const format: FilmFormat = formats.find(f => f.value === state?.format)?.value ?? "any";
  const { jobs, start } = useFilmSearches();
  const find = (f: FilmFormat) => jobs.find(j => filmKey(j.prompt, j.format) === filmKey(prompt, f));
  // A search of its own for this format, if one was run; else the format's
  // share of the "All" picks. Switching tabs only filters: each search is
  // several model calls and minutes long, so a new one is never started for a tab.
  const own = find(format);
  const all = find("any");
  const job = own ?? (format === "any" ? undefined : all);
  const narrowed = !own && job !== undefined;
  const result = job?.result;
  const items = result?.status === "ready" ? (narrowed ? ofFormat(result.items, format) : result.items) : [];

  // Only a prompt sent from the search box starts a search: its state has no
  // format. The page remounts on every navigation, tab switches included.
  const submitted = state?.format === undefined;
  const begin = useEffectEvent(() => start(prompt, format));
  useEffect(() => {
    if (prompt && submitted) begin();
  }, [prompt, submitted]);

  const choices = formats.map(choice => {
    const picks = (find(choice.value) ?? (choice.value === "any" ? undefined : all))?.result;
    const mine = find(choice.value)?.result;
    return {
      ...choice,
      count: mine?.status === "ready" ? mine.items.length :
        picks?.status === "ready" ? ofFormat(picks.items, choice.value).length : undefined,
    };
  });
  const formatName = format === "tv" ? (vi ? "phim bộ" : "TV shows") : (vi ? "phim lẻ" : "movies");
  const searchOnly = (
    <Button variant="secondary" onClick={() => start(prompt, format)}>
      {format === "any" ? (vi ? "Tìm gợi ý" : "Find picks") : vi ? `Tìm riêng ${formatName}` : `Search ${formatName} only`}
    </Button>
  );

  function retry() {
    if (job) start(prompt, job.format, true);
  }
  return (
    <>
      <h1 className={styles.heading}>{vi ? "Gợi ý theo gu" : "Picks for your taste"}</h1>
      {!prompt ? <p>{vi ? "Nhập tên phim hoặc mô tả gu của bạn." : "Enter a title or describe your taste."}</p> : <>
        <p className={styles.prompt}>{prompt}</p>
        <ChoiceGroup label="Format" choices={choices} value={format} onChange={next => {
          if (next !== format) navigate(paths.tasteSearch, { state: { ...state, format: next }, replace: true });
        }} />
        {!job ? (
          <Notice title={format === "any" ? (vi ? "Chưa tìm gợi ý cho mô tả này." : "No search for this prompt yet.") :
            vi ? `Chưa tìm ${formatName} cho mô tả này.` : `No ${formatName} search for this prompt yet.`}
            action={searchOnly} />
        ) : !result || result.status === "pending" ? (
          <Waiting started={job.started} vi={vi} />
        ) : result.status !== "ready" ? (
          <Notice kind="error" title={result.status === "busy" ?
            (vi ? "Đang có nhiều yêu cầu. Vui lòng thử lại sau." : "Service busy. Please try again later.") :
            (vi ? "Chưa lấy được gợi ý." : "Could not load picks.")}
            action={<Button onClick={retry}>Try again</Button>} />
        ) : !items.length ? (
          narrowed ? (
            <Notice title={vi ? `Không có ${formatName} trong ${result.items.length} gợi ý hàng đầu.` :
              `None of the top ${result.items.length} picks are ${formatName}.`} action={searchOnly}>
              {vi ? "Tìm riêng sẽ chạy một lượt gợi ý mới, mất vài phút." : "A separate search runs new picks and takes a few minutes."}
            </Notice>
          ) : (
            <Notice title={vi ? "Chưa có phim phù hợp. Thử đổi mô tả hoặc thể loại." : "No matches. Try another prompt or format."} />
          )
        ) : <>
          {narrowed && (
            <div className={styles.narrowed}>
              <p>
                {vi ? `${items.length} trong ${result.items.length} gợi ý hàng đầu là ${formatName}.` :
                  `${items.length} of the top ${result.items.length} picks are ${formatName}.`}
              </p>
              {searchOnly}
            </div>
          )}
          {result.ranking_lens && (
            <details className={styles.lens}>
              <summary>{vi ? "Vì sao các phim này được chọn?" : "How these picks were ranked"}</summary>
              <p>{result.ranking_lens}</p>
            </details>
          )}
          <ol className={styles.picks}>
            {items.map((item, index) => (
              <li key={item.cand_id}>
                <div className={styles.score}>
                  <strong>#{index + 1}</strong>
                  {item.match_score != null && <span>{item.match_score}% {vi ? "hợp gu" : "match"}</span>}
                </div>
                <ExploreCard data={exploreToMediaCard(item.title)} size="lg" />
                {item.imdb_rating != null && <small>IMDb ★ {item.imdb_rating}</small>}
                {item.badge && <p>{item.badge}</p>}
                {(item.why || item.difference) && (
                  <details>
                    <summary>{vi ? "Vì sao hợp gu?" : "Why this pick?"}</summary>
                    <p>{item.why}</p>
                    {item.difference && <p><b>{vi ? "Điểm khác biệt" : "What’s different"}</b> · {item.difference}</p>}
                  </details>
                )}
              </li>
            ))}
          </ol>
        </>}
      </>}
    </>
  );
}

function Waiting({ started, vi }: { started?: number; vi: boolean }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const seconds = started ? Math.max(0, Math.floor((now - started) / 1000)) : 0;
  return (
    <div className={styles.waiting}>
      <div className={styles.loading}>
        <strong role="status">{vi ? "Đang tìm phim hợp gu" : "Finding your picks"}</strong>
        <time>{Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, "0")}</time>
      </div>
      <p>{vi ? "Bạn có thể tiếp tục duyệt phim. Aureole sẽ báo trong ứng dụng khi có kết quả." :
        "Keep browsing. Aureole will notify you in the app when your picks are ready."}</p>
      <div>
        <ButtonLink to={paths.home} variant="secondary">{vi ? "Về trang chủ" : "Home"}</ButtonLink>
        <ButtonLink to={paths.status} variant="ghost">{vi ? "Xem trạng thái" : "View status"}</ButtonLink>
      </div>
    </div>
  );
}
