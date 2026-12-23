// The app drawn small, in a given theme: what a theme tile shows.
import { cx } from "../../components/cx";
import styles from "./welcome.module.css";

export function Miniature({ theme, follows }: { theme: "light" | "dark"; follows: boolean }) {
  const surface = follows && theme === "light" ? "light" : "dark";
  return (
    <span className={styles.mini} data-theme={theme} aria-hidden>
      <span className={styles.miniRail}>
        <i />
        <i />
        <i />
      </span>
      <span className={styles.miniMain}>
        <span className={styles.miniStrip}>
          <i />
        </span>
        <span className={styles.miniPane} data-term={surface}>
          <i className={styles.miniOk} />
          <i />
          <i />
          <span className={cx(styles.miniBox)} />
        </span>
      </span>
    </span>
  );
}
