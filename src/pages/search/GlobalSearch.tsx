import { Local, useLanguage, displayTitle, label } from "@/app/Language";
import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { flushSync } from "react-dom";
import { ArrowLeft, ArrowRight, ChevronRight, Clock3, Film, Search, Sparkles, X } from "lucide-react";
import { Link, useLocation, useNavigate } from "react-router";
import { paths } from "@/app/paths";
import { useCurrentUser } from "@/app/CurrentUser";
import { IconButton } from "@/components/ui/IconButton";
import { Button } from "@/components/ui/Button";
import { exploreToMediaCard } from "../explore/exploreCard";
import styles from "@/components/media/Hero.module.scss";
import { useResults } from "./useResults";
import { useSearchViewport } from "./useSearchViewport";
import ui from "./Search.module.scss";

function recent(key: string): string[] {
  try {
    const items: unknown = JSON.parse(localStorage.getItem(key) ?? "[]");
    return Array.isArray(items) ? items.filter((x) => typeof x === "string").slice(0, 5) : [];
  } catch {
    return [];
  }
}

export function GlobalSearch({ initial = "", taste = false }: { initial?: string; taste?: boolean }) {
  const { user, can } = useCurrentUser();
  const aiSearch = can("ai_search");
  const [byTaste, setByTaste] = useState(taste && aiSearch);
  const { language } = useLanguage();
  const key = "aureole.recent." + user?.id;
  const [title, setTitle] = useState(taste ? "" : initial);
  const [prompt, setPrompt] = useState(taste ? initial : "");
  const value = byTaste ? prompt : title;
  const [open, setOpen] = useState(false);
  const [selected, select] = useState(-1);
  const input = useRef<HTMLInputElement>(null);
  const description = useRef<HTMLTextAreaElement>(null);
  const root = useRef<HTMLDivElement>(null);
  const id = useId();
  const navigate = useNavigate();
  const location = useLocation();
  const q = value.trim();
  const vi = language === "vi";
  const tasteLabel = vi ? "Mô tả phim bạn muốn xem" : "Describe what you want to watch";
  const tasteAction = vi ? "Gợi ý" : "Recommend";
  const searchLabel = vi ? "Tìm phim hoặc diễn viên" : "Search movies, shows or actors";
  const examples = vi
    ? ["Phim chiến tranh kinh điển, cảm động", "Trinh thám hài giống Bad Monkey, ít bạo lực", "Anime nhẹ nhàng, chữa lành"]
    : ["Classic war films that move you", "A mystery like Bad Monkey, with dry humor", "Gentle, feel-good anime"];
  const privacy = vi ? "Chỉ gửi mô tả cho AI khi bạn bấm Gợi ý." : "Your prompt is sent to AI only when you submit.";
  const { owned, downloads, more, loading, error } = useResults(open && !byTaste ? q : "", "all", true);
  const rows = byTaste ? [] : q
    ? [
        ...owned.map((e) => ({ card: e.card, year: e.year, source: "Library" })),
        ...downloads.map((e) => ({ card: e.card, year: e.year, source: e.card.downloading?.detail })),
        ...more.map((t) => ({ card: exploreToMediaCard(t), year: t.year, source: "Explore" })),
      ]
        .slice(0, 5)
        .map(({ card, year, source }) => ({
          title: card.explore ? displayTitle(card.explore, language) : card.title,
          to: card.to,
          source,
          detail: [label(card.kindLabel, language), year || null, source && label(source, language)].filter(Boolean).join(" · "),
          src: card.art.src,
        }))
    : recent(key).map((title) => ({ title, to: paths.search(title), source: "Recent", detail: "", src: null }));
  const visible = open && !byTaste && (!!q || rows.length > 0);
  const ModeIcon = byTaste ? Sparkles : Search;
  const mobile = useSearchViewport(root, open, visible);
  const active = mobile && byTaste ? description : input;
  const placeholder = mobile ? (vi ? "Phim, diễn viên…" : "Title or actor…")
    : (vi ? "Tìm phim, chương trình hoặc diễn viên…" : "Search movies, shows or actors…");

  function close() {
    setOpen(false);
    select(-1);
  }
  function dismiss() {
    close();
    active.current?.blur();
  }
  function focus() {
    setOpen(true);
    select(-1);
  }
  function edit(text: string) {
    if (byTaste) setPrompt(text);
    else setTitle(text);
    focus();
  }
  function switchMode(toTaste: boolean) {
    if (toTaste === byTaste) {
      active.current?.focus({ preventScroll: true });
      return;
    }
    // Focus the new control during the tap so the mobile keyboard remains available.
    flushSync(() => {
      if (toTaste && !prompt) setPrompt(title.slice(0, 600));
      setByTaste(toTaste);
      focus();
    });
    (mobile && toTaste ? description : input).current?.focus({ preventScroll: true });
  }
  /** From a title search: hand the same words to AI, for a description that matches no title. */
  function askAi(text: string) {
    const ask = text.slice(0, 600);
    setPrompt(ask);
    setByTaste(true);
    dismiss();
    navigate(paths.tasteSearch, { state: { prompt: ask, owner: user?.id } });
  }
  function remember(text: string) {
    if (text)
      try {
        localStorage.setItem(key, JSON.stringify([text, ...recent(key).filter((s) => s !== text)].slice(0, 5)));
      } catch {
        /* Storage is optional. */
      }
    dismiss();
  }
  function keyDown(e: KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>) {
    if (e.nativeEvent.isComposing) return;
    if (e.key === "Escape") {
      e.preventDefault();
      dismiss();
    } else if (byTaste && mobile && e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      e.currentTarget.form?.requestSubmit();
    } else if (!byTaste && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
      e.preventDefault();
      setOpen(true);
      select((i) => e.key === "ArrowDown" ? Math.min(i + 1, rows.length - 1) : Math.max(i - 1, -1));
    }
  }
  useEffect(() => {
    if (location.state?.focusSearch) active.current?.focus();
  }, [location.state, active]);
  useLayoutEffect(() => {
    const field = description.current;
    if (!field) return;
    field.style.height = "auto";
    if (open) field.style.height = field.scrollHeight + "px";
  }, [value, open, mobile, byTaste]);
  useEffect(() => {
    if (selected >= 0) document.getElementById(id + selected)?.scrollIntoView({ block: "nearest" });
  }, [selected, id]);

  return (
    <div
      ref={root}
      className={styles.searchWrap + " " + ui.field}
      data-mobile={mobile || undefined}
      data-open={open || undefined}
      data-mode={byTaste ? "ai" : "title"}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) close();
      }}
      onMouseDown={(e) => {
        if (mobile && (e.target as Element).closest("button, a")) e.preventDefault();
      }}
    >
      {aiSearch && (
        <div role="group" aria-label={vi ? "Cách tìm" : "Search mode"} className={ui.modes}>
          <button type="button" aria-pressed={!byTaste} onMouseDown={(e) => e.preventDefault()} onClick={() => switchMode(false)}>
            <Search aria-hidden size={15} />
            {vi ? "Tìm phim" : "Find a title"}
          </button>
          <button type="button" aria-pressed={byTaste} onMouseDown={(e) => e.preventDefault()} onClick={() => switchMode(true)}>
            <Sparkles aria-hidden size={15} />
            {vi ? "AI gợi ý phim" : "AI picks for you"}
          </button>
        </div>
      )}
      <form
        id={id + "-form"}
        role="search"
        className={styles.search}
        onClick={(e) => {
          if (e.target === e.currentTarget) active.current?.focus();
        }}
        onSubmit={(e) => {
          e.preventDefault();
          if (byTaste) {
            if (q) {
              dismiss();
              navigate(paths.tasteSearch, { state: { prompt: q, owner: user?.id } });
            }
            return;
          }
          const row = rows[selected];
          if (q || row) {
            remember(q || row?.title || "");
            navigate(row?.to ?? paths.search(q));
          }
        }}
      >
        {mobile ? (
          <IconButton
            variant="ghost" className={ui.control} icon={open ? ArrowLeft : ModeIcon}
            label={open ? (vi ? "Đóng tìm kiếm" : "Close search") : byTaste ? tasteLabel : searchLabel}
            onClick={() => open ? dismiss() : active.current?.focus()}
          />
        ) : (
          <ModeIcon aria-hidden className={ui.modeIcon} />
        )}
        {mobile && byTaste ? (
          <textarea ref={description} rows={1} maxLength={600} enterKeyHint="send"
            aria-label={vi ? "Mô tả gu phim" : "Describe your taste"}
            aria-describedby={open ? id + "-privacy" : undefined}
            placeholder={vi ? "Mô tả phim bạn muốn xem…" : "Describe what you want to watch…"} value={value}
            onFocus={focus} onChange={e => edit(e.target.value)} onKeyDown={keyDown} />
        ) : (
          <input
            ref={input}
            enterKeyHint="search"
            type="search"
            role="combobox"
            aria-label={byTaste ? tasteLabel : searchLabel}
            maxLength={byTaste ? 600 : undefined}
            aria-expanded={visible}
            aria-controls={visible ? id : undefined}
            aria-autocomplete={byTaste ? "none" : "list"}
            aria-activedescendant={visible && rows[selected] ? id + selected : undefined}
            autoComplete="off"
            placeholder={byTaste
              ? (vi ? "Mô tả phim bạn muốn xem, AI chọn giúp…" : "Describe what you want to watch, AI picks…")
              : placeholder}
            value={value}
            onFocus={focus}
            onClick={() => setOpen(true)}
            onChange={e => edit(e.target.value)}
            onKeyDown={keyDown}
          />
        )}
        {mobile ? (
          <>
            {value && <IconButton variant="ghost" icon={X} className={ui.control}
              label={vi ? "Xóa nội dung" : "Clear text"}
              onClick={() => { edit(""); active.current?.focus({ preventScroll: true }); }} />}
          </>
        ) : (
          <Button type="submit" size="sm" icon={byTaste ? Sparkles : undefined}>
            {byTaste ? tasteAction : vi ? "Tìm kiếm" : "Search"}
          </Button>
        )}
      </form>
      {open && byTaste && (
        <div className={ui.results + " " + ui.hint} onMouseDown={(e) => e.preventDefault()}>
          {mobile && q && (
            <Button type="submit" form={id + "-form"} block icon={Sparkles}>
              {vi ? "Gợi ý phim" : "Recommend movies"}
            </Button>
          )}
          <p className={ui.explain}>
            {vi
              ? "Mô tả thể loại, tâm trạng hoặc một phim bạn thích. AI chọn 5 phim hợp nhất, thường mất vài phút. Bạn cứ duyệt tiếp, chuông sẽ báo khi xong."
              : "Describe a genre, a mood or a film you liked. AI picks the 5 best matches, usually in a few minutes. Keep browsing: the bell tells you when they're ready."}
          </p>
          <p className={ui.section}>{vi ? "Thử một ví dụ" : "Try an example"}</p>
          <div className={ui.examples}>
            {examples.map((text) => (
              <button key={text} type="button" className={ui.example}
                onClick={() => { edit(text); active.current?.focus({ preventScroll: true }); }}>
                <Sparkles size={14} aria-hidden /> <span>{text}</span>
              </button>
            ))}
          </div>
          <small id={id + "-privacy"}>{privacy}</small>
        </div>
      )}
      {visible && (
        <div className={ui.results} onMouseDown={(e) => e.preventDefault()}>
          {mobile && q && (
            <button className={ui.all} type="submit" form={id + "-form"}>
              <Search size={18} aria-hidden />
              <span>{vi ? "Tìm" : "Search for"} “{q}”</span>
              <ArrowRight size={18} aria-hidden />
            </button>
          )}
          {mobile && !q && <p className={ui.section}>{vi ? "Tìm kiếm gần đây" : "Recent searches"}</p>}
          <div id={id} role="listbox" aria-label={vi ? "Gợi ý tìm kiếm" : "Suggestions"} aria-busy={loading}>
            {rows.map((r, i) => (
              <Link key={r.to + i} id={id + i} role="option" tabIndex={-1} aria-selected={selected === i} to={r.to}
                onClick={() => remember(q || r.title)}>
                {r.src ? <img src={r.src} alt="" /> : mobile && (q ? <Film aria-hidden /> : <Clock3 aria-hidden />)}
                {mobile ? (
                  <>
                    <div className={ui.copy}><span>{r.title}</span>{r.detail && <small>{r.detail}</small>}</div>
                    <ChevronRight aria-hidden />
                  </>
                ) : (
                  <><span>{r.title}</span><small>{r.source && <Local text={r.source} />}</small></>
                )}
              </Link>
            ))}
          </div>
          {mobile && q && !rows.length && (
            <p className={ui.message} role="status">
              {loading ? (vi ? "Đang tìm phim…" : "Searching…") : error
                ? (vi ? "Không tải được gợi ý." : "Suggestions unavailable.")
                : (vi ? "Không có phim phù hợp." : "No matches found.")}
            </p>
          )}
          {!mobile && q && (
            <Link to={paths.search(q)} onClick={() => remember(q)}>
              <span>{vi ? "Xem tất cả kết quả cho" : "See all results for"} “{q}”</span>
            </Link>
          )}
          {q && (
            <button type="button" className={ui.askAi} onClick={() => askAi(q)}>
              <Sparkles size={18} aria-hidden />
              <span>{vi ? "Nhờ AI gợi ý phim theo" : "Ask AI for picks like"} “{q}”</span>
              <ArrowRight size={18} aria-hidden />
            </button>
          )}
        </div>
      )}
    </div>
  );
}
