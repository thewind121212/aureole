import { Local } from "@/app/Language";
import { useId, useLayoutEffect, useRef, useState } from "react";
import { useMetadata } from "@/app/Metadata";
import { cx } from "@/lib/cx";
import styles from "./Hero.module.scss";

export function HeroSummary({ text }: { text: string }) {
  const localized = useMetadata(text);
  const id = useId();
  const paragraph = useRef<HTMLParagraphElement>(null);
  const [expanded, setExpanded] = useState(false);
  const [clipped, setClipped] = useState(false);

  useLayoutEffect(() => {
    const node = paragraph.current;
    if (!node || expanded) return;
    const measure = () => setClipped(node.scrollHeight > node.clientHeight + 1);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, [expanded, localized]);

  return (
    <div className={styles.synopsis}>
      <p ref={paragraph} id={id} className={cx(styles.summary, !expanded && styles.collapsed)}>
        {localized}
      </p>
      {clipped && (
        <button type="button" aria-controls={id} aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
          <Local text={expanded ? "Show less" : "Read more"} />
        </button>
      )}
    </div>
  );
}
