import { useEffect, useRef, useState } from "react";
import { apiFetch } from "@/api/http";
import { useLanguage, type Language } from "./Language";

const cache = new Map<string, string>();
const pending = new Map<string, Promise<string>>();
type Job = { text: string; resolve: (result: string) => void };
const queues: Record<Language, Job[]> = { vi: [], en: [] };
let running = false;

async function drain() {
  if (running) return;
  running = true;
  while (queues.vi.length || queues.en.length) {
    const target = queues.vi.length ? "vi" : "en";
    const queue = queues[target];
    const batch: Job[] = [];
    let bytes = 0;
    while (queue.length && batch.length < 8) {
      bytes += new TextEncoder().encode(queue[0]!.text).length;
      if (bytes > 24000) break;
      batch.push(queue.shift()!);
    }
    const texts = batch.map((job) => job.text);
    const result = await apiFetch<string[]>("/api/metadata/translate", {
      method: "POST",
      json: { target, texts },
    }).catch(() => null);
    batch.forEach(({ text, resolve }, i) => {
      const key = target + text;
      const translated = result?.[i];
      if (typeof translated === "string" && translated.trim()) {
        if (cache.size >= 500) cache.delete(cache.keys().next().value!);
        cache.set(key, translated);
      }
      pending.delete(key);
      resolve(cache.get(key) ?? text);
    });
  }
  running = false;
}

function translate(text: string, target: Language) {
  const key = target + text;
  const existing = pending.get(key);
  if (existing) return existing;
  const promise = new Promise<string>((resolve) => {
    queues[target].push({ text, resolve });
    queueMicrotask(drain);
  });
  pending.set(key, promise);
  return promise;
}

// Keep catalog records untouched so the original is always available on a language switch.
export function useMetadata(text?: string | null) {
  const { language } = useLanguage();
  const [value, setValue] = useState({ key: "", text: "" });
  const source = text ?? "";
  const key = language + source;
  const normalized = source.normalize("NFC");
  // An English biography may contain a Vietnamese name. Prefer sentence-level clues.
  const vietnamese =
    /(?:^|\s)(?:của|và|một|những|trong|là|được|với|khi|từ|cho|đã|phim)(?:\s|[.,!?]|$)/iu.test(normalized) ||
    (!/\b(?:the|and|for|with|born|was|who|from|her|his|their)\b/i.test(normalized) &&
      /[ăâđêôơưạ-ỹáàảãéèíìóòúùý]/iu.test(normalized));
  const needed = !!source && vietnamese !== (language === "vi") && /[a-z]/i.test(source);
  useEffect(() => {
    if (!needed || cache.has(key) || new TextEncoder().encode(source).length > 24000) return;
    let active = true;
    translate(source, language).then((text) => {
      if (active) setValue({ key, text });
    });
    return () => {
      active = false;
    };
  }, [key, source, language, needed]);
  return needed ? (cache.get(key) ?? (value.key === key ? value.text : source)) : source;
}

// Request episode descriptions only as their rows approach the viewport.
export function Metadata({ text }: { text: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [visible, setVisible] = useState(false);
  const translated = useMetadata(visible ? text : "");
  useEffect(() => {
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry?.isIntersecting) {
          setVisible(true);
          observer.disconnect();
        }
      },
      { rootMargin: "120px" },
    );
    if (ref.current) observer.observe(ref.current);
    return () => observer.disconnect();
  }, []);
  return <span ref={ref}>{translated || text}</span>;
}
