import { Local, useLanguage, displayTitle } from "@/app/Language";
import { useEffect, useId, useRef, useState } from "react";
import { Search } from "lucide-react";
import { Link, useLocation, useNavigate } from "react-router";
import { paths } from "@/app/paths";
import { useCurrentUser } from "@/app/CurrentUser";
import { Button } from "@/components/ui/Button";
import { exploreToMediaCard } from "../explore/exploreCard";
import styles from "@/components/media/Hero.module.scss";
import { useResults } from "./useResults";
import ui from "./Search.module.scss";

function recent(key: string): string[] {
  try {
    const items: unknown = JSON.parse(localStorage.getItem(key) ?? "[]");
    return Array.isArray(items) ? items.filter((x) => typeof x === "string").slice(0, 5) : [];
  } catch {
    return [];
  }
}
export function GlobalSearch({ initial = "" }: { initial?: string }) {
  const { language } = useLanguage();
  const { user } = useCurrentUser();
  const key = "aureole.recent." + user?.id;
  const [value, setValue] = useState(initial);
  const [open, setOpen] = useState(false);
  const [selected, select] = useState(-1);
  const input = useRef<HTMLInputElement>(null);
  const root = useRef<HTMLDivElement>(null);
  const id = useId();
  const navigate = useNavigate();
  const location = useLocation();
  const q = value.trim();
  const { owned, downloads, more } = useResults(open ? q : "", "all", true);
  const rows = q
    ? [
        ...owned.map((e) => ({ card: e.card, label: "Library" })),
        ...downloads.map((e) => ({ card: e.card, label: e.card.downloading?.detail })),
        ...more.map((t) => ({ card: exploreToMediaCard(t), label: "Explore" })),
      ]
        .slice(0, 5)
        .map(({ card, label }) => ({
          title: card.explore ? displayTitle(card.explore, language) : card.title,
          to: card.to,
          label,
          src: card.art.src,
        }))
    : recent(key).map((title) => ({ title, to: paths.search(title), label: "Recent", src: null }));
  const visible = open && (!!q || rows.length > 0);
  function close() {
    setOpen(false);
    select(-1);
    if (root.current?.popover === "manual") {
      root.current.hidePopover();
      root.current.removeAttribute("popover");
    }
  }
  function focus() {
    const node = root.current;
    if (
      node &&
      matchMedia("(max-width: 640px)").matches &&
      typeof node.showPopover === "function" &&
      !node.matches(":popover-open")
    ) {
      node.popover = "manual";
      node.showPopover();
    }
    setOpen(true);
    select(-1);
  }
  function remember() {
    if (q)
      try {
        localStorage.setItem(key, JSON.stringify([q, ...recent(key).filter((s) => s !== q)].slice(0, 5)));
      } catch {
        /* Storage is optional. */
      }
    close();
  }
  useEffect(() => {
    if (location.state?.focusSearch) input.current?.focus();
  }, [location.state]);
  useEffect(() => {
    if (!visible || root.current?.popover === "manual") return;
    const frame = requestAnimationFrame(() => root.current?.scrollIntoView({ block: "center", behavior: "instant" }));
    return () => cancelAnimationFrame(frame);
  }, [visible]);
  useEffect(() => {
    if (selected >= 0) document.getElementById(id + selected)?.scrollIntoView({ block: "nearest" });
  }, [selected, id]);
  return (
    <div
      ref={root}
      className={styles.searchWrap + " " + ui.field}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) close();
      }}
    >
      <form
        role="search"
        className={styles.search}
        onSubmit={(e) => {
          e.preventDefault();
          const to = rows[selected]?.to ?? (q ? paths.search(q) : null);
          if (to) {
            remember();
            navigate(to);
          }
        }}
      >
        <Search aria-hidden className={styles.searchIcon} />
        <input
          ref={input}
          type="search"
          role="combobox"
          aria-label="Search library and Explore"
          aria-expanded={visible}
          aria-controls={visible ? id : undefined}
          aria-autocomplete="list"
          aria-activedescendant={visible && rows[selected] ? id + selected : undefined}
          autoComplete="off"
          placeholder={language === "vi" ? "Tìm phim, chương trình hoặc diễn viên…" : "Search movies, shows or actors…"}
          value={value}
          onFocus={focus}
          onClick={() => setOpen(true)}
          onChange={(e) => {
            setValue(e.target.value);
            setOpen(true);
            select(-1);
          }}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.preventDefault();
              close();
              input.current?.blur();
            }
            if (e.key === "ArrowDown" || e.key === "ArrowUp") {
              e.preventDefault();
              setOpen(true);
              select((i) => (e.key === "ArrowDown" ? Math.min(i + 1, rows.length - 1) : Math.max(i - 1, -1)));
            }
          }}
        />
        <Button type="submit" size="sm">
          Search
        </Button>
      </form>
      <button className={ui.cancel} type="button" onClick={close}>
        Cancel
      </button>
      {visible && (
        <div
          className={ui.results}
          id={id}
          role="listbox"
          aria-label="Suggestions"
          onMouseDown={(e) => e.preventDefault()}
        >
          {rows.map((r, i) => (
            <Link key={r.to + i} id={id + i} role="option" aria-selected={selected === i} to={r.to} onClick={remember}>
              {r.src && <img src={r.src} alt="" />}
              <span>{r.title}</span>
              <small>{r.label && <Local text={r.label} />}</small>
            </Link>
          ))}
          {q && (
            <Link role="option" aria-selected={false} to={paths.search(q)} onClick={remember}>
              See all results for “{q}”
            </Link>
          )}
        </div>
      )}
    </div>
  );
}
