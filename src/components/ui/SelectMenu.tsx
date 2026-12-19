import { createPortal } from "react-dom";
import { useLanguage, label as localLabel } from "@/app/Language";
import { useEffect, useLayoutEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { Check, ChevronDown, Search, X, type LucideIcon } from "lucide-react";
import { cx } from "@/lib/cx";
import { normalizeSearch } from "@/lib/search";
import styles from "./SelectMenu.module.scss";

export interface SelectOption<T extends string> {
  value: T;
  label: string;
  hint?: string;
  tone?: "rose" | "accent";
}

interface SelectMenuProps<T extends string> {
  triggerLabel?: string;
  large?: boolean;
  label: string;
  options: readonly SelectOption<T>[];
  value: T;
  onChange: (value: T) => void;
  icon?: LucideIcon;
  align?: "left" | "right";
  className?: string;
  /** Long lists get a filter automatically. */
  searchable?: boolean;
  /** Render the panel in document.body so clipped popovers don't cut it off. */
  portal?: boolean;
  onOpenChange?: (open: boolean) => void;
}

export function SelectMenu<T extends string>({
  triggerLabel,
  large,
  label,
  options,
  value,
  onChange,
  icon: Icon,
  align = "right",
  className,
  searchable = options.length >= 7,
  portal = false,
  onOpenChange,
}: SelectMenuProps<T>) {
  const floating = Boolean(triggerLabel) || portal;
  const { language } = useLanguage();
  const searchLabel = `${localLabel("Search", language)} ${localLabel(label, language).toLowerCase()}`;
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listId = useId();
  const selectedIndex = Math.max(
    0,
    options.findIndex((o) => o.value === value),
  );
  const selected = options[selectedIndex];
  const showSearch = searchable || query.length > 0;
  const needle = normalizeSearch(query).replaceAll(" ", "");
  const filtered = needle
    ? options.filter((option) =>
        [option.label, localLabel(option.label, language), option.value].some((text) =>
          normalizeSearch(text).replaceAll(" ", "").includes(needle),
        ),
      )
    : options;
  const active = Math.min(activeIndex, filtered.length - 1);
  const activeId = active >= 0 ? `${listId}-opt-${active}` : undefined;

  function filter(text: string) {
    setQuery(text);
    setActiveIndex(text ? 0 : selectedIndex);
    if (listRef.current) listRef.current.scrollTop = 0;
  }

  function close() {
    setOpen(false);
    triggerRef.current?.focus({ preventScroll: true });
  }

  function choose(index: number) {
    const option = filtered[index];
    if (!option) return;
    close();
    if (option.value !== value) onChange(option.value);
  }

  const onOpenChangeRef = useRef(onOpenChange);
  onOpenChangeRef.current = onOpenChange;
  useEffect(() => {
    onOpenChangeRef.current?.(open);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node) && !menuRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, [open]);

  // Anchor the panel inside the visible viewport, including above a phone keyboard.
  useLayoutEffect(() => {
    const panel = menuRef.current;
    const root = rootRef.current;
    const list = listRef.current;
    if (!open || !panel || !root || !list) return;
    const viewport = window.visualViewport;
    const position = () => {
      const rect = root.getBoundingClientRect();
      const margin = 12;
      const layout = getComputedStyle(document.documentElement);
      const nav = parseFloat(layout.getPropertyValue("--nav-bottom")) || 0;
      const tabs = parseFloat(layout.getPropertyValue("--tab-bar-height")) || 0;
      const top = viewport?.offsetTop ?? 0;
      const bottom = Math.min(top + (viewport?.height ?? window.innerHeight), window.innerHeight - tabs);
      const below = bottom - rect.bottom - margin - 8;
      const above = rect.top - Math.max(nav, top) - margin - 8;
      const up = below < (showSearch ? 320 : Math.min(list.scrollHeight + 18, 320)) && above > below;
      panel.style.maxHeight = Math.max(0, Math.min(320, up ? above : below)) + "px";
      panel.classList.toggle(styles.above!, up);
      const preferred = align === "left" ? rect.left : rect.right - panel.offsetWidth;
      const rightLimit = document.documentElement.clientWidth - margin - panel.offsetWidth;
      const left = Math.max(margin, Math.min(preferred, rightLimit));
      panel.style.left = (floating ? left : left - rect.left) + "px";
      if (floating) {
        panel.style.top = (up ? rect.top - panel.offsetHeight - 8 : rect.bottom + 8) + "px";
        panel.style.bottom = "auto";
      }
    };
    position();
    (inputRef.current ?? list).focus({ preventScroll: true });
    window.addEventListener("resize", position);
    window.addEventListener("scroll", position, { passive: true });
    viewport?.addEventListener("resize", position);
    viewport?.addEventListener("scroll", position);
    return () => {
      window.removeEventListener("resize", position);
      window.removeEventListener("scroll", position);
      viewport?.removeEventListener("resize", position);
      viewport?.removeEventListener("scroll", position);
    };
  }, [open, align, options.length, showSearch, floating]);

  useLayoutEffect(() => {
    const list = listRef.current;
    const option = list?.children[active] as HTMLElement | undefined;
    if (!open || !list || !option) return;
    const top = option.offsetTop;
    const bottom = top + option.offsetHeight;
    if (top < list.scrollTop) list.scrollTop = top;
    else if (bottom > list.scrollTop + list.clientHeight) list.scrollTop = bottom - list.clientHeight;
  }, [open, active, query]);

  function handleKey(event: KeyboardEvent<HTMLElement>) {
    event.stopPropagation();
    if (event.nativeEvent.isComposing || event.altKey || event.metaKey || event.ctrlKey) return;
    const key = event.key;
    if (key === "Tab") {
      close();
    } else if (key === "Escape") {
      event.preventDefault();
      close();
    } else if (key === "ArrowDown" || key === "ArrowUp") {
      event.preventDefault();
      if (filtered.length)
        setActiveIndex((active + (key === "ArrowDown" ? 1 : -1) + filtered.length) % filtered.length);
    } else if ((key === "Home" || key === "End") && !query) {
      event.preventDefault();
      setActiveIndex(key === "Home" ? 0 : Math.max(0, filtered.length - 1));
    } else if (key === "Enter" || (!showSearch && key === " ")) {
      event.preventDefault();
      choose(active);
    } else if (!showSearch && key.length === 1) {
      event.preventDefault();
      filter(key);
    }
  }

  // Download menus can sit inside an animated episode row or a clipped hero.
  const panel = open && (
    <div
      ref={menuRef}
      className={cx(styles.menu, floating && styles.floating, styles[align], showSearch && styles.searchable)}
      onKeyDown={handleKey}
    >
      {showSearch && (
        <div className={styles.search}>
          <Search aria-hidden />
          <input
            ref={inputRef}
            role="combobox"
            type="text"
            autoComplete="off"
            spellCheck={false}
            aria-label={searchLabel}
            placeholder={`${searchLabel}…`}
            aria-expanded="true"
            aria-controls={listId}
            aria-autocomplete="list"
            aria-activedescendant={activeId}
            value={query}
            onChange={(event) => filter(event.target.value)}
          />
          {query && (
            <button
              type="button"
              aria-label={language === "vi" ? "Xóa tìm kiếm" : "Clear search"}
              tabIndex={-1}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                filter("");
                inputRef.current?.focus({ preventScroll: true });
              }}
            >
              <X aria-hidden />
            </button>
          )}
        </div>
      )}
      <div
        ref={listRef}
        id={listId}
        role="listbox"
        tabIndex={-1}
        aria-label={label}
        aria-activedescendant={showSearch ? undefined : activeId}
        className={styles.options}
      >
        {filtered.map((option, index) => (
          <button
            key={option.value}
            id={`${listId}-opt-${index}`}
            type="button"
            role="option"
            aria-selected={option.value === value}
            tabIndex={-1}
            className={cx(
              styles.option,
              option.tone && styles[option.tone],
              option.value === value && styles.selected,
              index === active && styles.focused,
            )}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => choose(index)}
          >
            <span className={styles.optionCopy}>
              <span className={styles.optionLabel}>{localLabel(option.label, language)}</span>
              {option.hint && <span className={styles.optionHint}>{option.hint}</span>}
            </span>
            <span className={styles.check} aria-hidden>
              {option.value === value && <Check />}
            </span>
          </button>
        ))}
      </div>
      {!filtered.length && (
        <p role="status" className={styles.empty}>
          {language === "vi" ? "Không có kết quả" : "No matches found"}
        </p>
      )}
    </div>
  );

  return (
    <div
      ref={rootRef}
      className={cx(styles.root, className)}
      onBlur={(event) => {
        if (event.relatedTarget && !menuRef.current?.contains(event.relatedTarget) && !event.currentTarget.contains(event.relatedTarget)) setOpen(false);
      }}
    >
      <button
        ref={triggerRef}
        type="button"
        className={cx(styles.trigger, large && styles.large)}
        aria-label={label}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        onClick={() => {
          filter("");
          setOpen(!open);
        }}
        onKeyDown={(event) => {
          if (event.metaKey || event.ctrlKey || event.altKey || event.nativeEvent.isComposing) return;
          const typed = event.key.length === 1 && event.key !== " ";
          if (typed || ["ArrowDown", "ArrowUp", "Enter", " "].includes(event.key)) {
            event.preventDefault();
            event.stopPropagation();
            filter(typed ? event.key : "");
            setOpen(true);
          }
        }}
      >
        {Icon && <Icon className={styles.leadIcon} aria-hidden />}
        <span className={styles.value}>{triggerLabel ?? localLabel(selected?.label ?? "", language)}</span>
        <ChevronDown className={cx(styles.chevron, open && styles.chevronOpen)} aria-hidden />
      </button>
      {open && (floating ? createPortal(panel, document.body) : panel)}
    </div>
  );
}
