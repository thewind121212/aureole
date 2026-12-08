import styles from "./FullPageLoader.module.scss";

/** A centered halo while the first answer from the server is on its way. */
export function FullPageLoader({ label }: { label: string }) {
  return (
    <div className={styles.page} role="status">
      <span aria-hidden className={styles.halo} />
      <span className="visually-hidden">{label}</span>
    </div>
  );
}
