import { ArrowLeft } from "lucide-react";
import { useParams } from "react-router";
import { paths } from "@/app/paths";
import { ButtonLink } from "@/components/ui/Button";
import { cx } from "@/lib/cx";
import styles from "./PlaceholderPage.module.scss";

/** Holds a route open until its real screen is built. */
export function PlaceholderPage({ title }: { title: string }) {
  const { movieId, show } = useParams();
  const subject = movieId ?? show;

  return (
    <div className={cx("container", styles.page)}>
      <p className={styles.eyebrow}>Coming soon</p>
      <h1 className={styles.title}>{title}</h1>
      <p className={styles.text}>
        This screen is not built yet.
        {subject && (
          <>
            {" "}
            It will open <code>{subject}</code>.
          </>
        )}
      </p>
      <ButtonLink to={paths.home} variant="secondary" icon={ArrowLeft}>
        Back to Home
      </ButtonLink>
    </div>
  );
}
