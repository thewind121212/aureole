import { Logo } from "@/components/brand/Logo";
import styles from "./Footer.module.scss";

export function Footer() {
  return (
    <footer className={styles.footer}>
      <div className="container">
        <Logo className={styles.logo} />
      </div>
      <div aria-hidden className={styles.watermark}>
        Aureole
      </div>
    </footer>
  );
}
