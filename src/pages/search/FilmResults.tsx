import { filmKey, useFilmSearches } from "@/app/FilmSearches";
import { useEffect, useState } from "react";
import { useLocation, useNavigate } from "react-router";
import { type FilmFormat } from "@/api";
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

export function FilmResults({ prompt }: { prompt: string }) {
  const vi = useLanguage().language === "vi";
  const navigate = useNavigate();
  const { state } = useLocation();
  const format: FilmFormat = formats.find(f => f.value === state?.format)?.value ?? "any";
  const { jobs, start } = useFilmSearches();
  const job = jobs.find(j => filmKey(j.prompt, j.format) === filmKey(prompt, format));
  const result = job?.result;
  useEffect(() => {
    if (prompt) start(prompt, format);
  }, [prompt, format, start]);

  function retry() {
    start(prompt, format, true);
  }
  return (
    <>
      <h1 className={styles.heading}>{vi ? "Gợi ý theo gu" : "Picks for your taste"}</h1>
      {!prompt ? <p>{vi ? "Nhập tên phim hoặc mô tả gu của bạn." : "Enter a title or describe your taste."}</p> : <>
        <p className={styles.prompt}>{prompt}</p>
        <ChoiceGroup label="Format" choices={formats} value={format} onChange={next => {
          if (next !== format) navigate(paths.tasteSearch, { state: { ...state, format: next } });
        }} />
        {!result || result.status === "pending" ? (
          <Waiting started={job?.started} vi={vi} />
        ) : result.status !== "ready" ? (
          <Notice kind="error" title={result.status === "busy" ?
            (vi ? "Đang có nhiều yêu cầu. Vui lòng thử lại sau." : "Service busy. Please try again later.") :
            (vi ? "Chưa lấy được gợi ý." : "Could not load picks.")}
            action={<Button onClick={retry}>Try again</Button>} />
        ) : !result.items.length ? (
          <Notice title={vi ? "Chưa có phim phù hợp. Thử đổi mô tả hoặc thể loại." : "No matches. Try another prompt or format."} />
        ) : <>
          {result.ranking_lens && (
            <details className={styles.lens}>
              <summary>{vi ? "Vì sao các phim này được chọn?" : "How these picks were ranked"}</summary>
              <p>{result.ranking_lens}</p>
            </details>
          )}
          <ol className={styles.picks}>
            {result.items.map(item => (
              <li key={item.cand_id}>
                <div className={styles.score}>
                  <strong>#{item.rank}</strong>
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
