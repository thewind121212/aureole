import { Local } from "@/app/Language";
import { cx } from "@/lib/cx";
import styles from "./ChoiceGroup.module.scss";

export interface Choice<T extends string> {
  value: T;
  label: string;
  count?: number;
}

interface ChoiceGroupProps<T extends string> {
  /** Names the group for screen readers. */
  label: string;
  choices: readonly Choice<T>[];
  value: T;
  onChange: (value: T) => void;
  /** `tabs`: underlined text row. `segmented`: pill switch. */
  variant?: "tabs" | "segmented";
  className?: string;
}

/** One picked value out of a few, shown as tabs or as a segmented switch. */
export function ChoiceGroup<T extends string>({
  label,
  choices,
  value,
  onChange,
  variant = "tabs",
  className,
}: ChoiceGroupProps<T>) {
  return (
    <div role="group" aria-label={label} className={cx(styles.group, styles[variant], className)}>
      {choices.map((choice) => (
        <button
          key={choice.value}
          type="button"
          aria-pressed={choice.value === value}
          className={styles.choice}
          onClick={() => onChange(choice.value)}
        >
          <Local text={choice.label} />
          {choice.count !== undefined && <span className={styles.count}>{choice.count}</span>}
        </button>
      ))}
    </div>
  );
}
