import { useId } from "react";
import styles from "./Logo.module.css";

/** SZPMath's sigma and typing cursor, on a black square: the SZPShell mark. */
export function Logo(props: { size?: number; title?: string }) {
  const size = props.size ?? 28;
  const gradient = useId();
  return (
    <svg width={size} height={size} viewBox="0 0 120 120" aria-hidden={props.title ? undefined : true} role={props.title ? "img" : undefined} aria-label={props.title}>
      <defs>
        <linearGradient id={gradient} x1="0" y1="0" x2="0.6" y2="1">
          <stop offset="0" stopColor="var(--logo-from)" />
          <stop offset="1" stopColor="var(--logo-to)" />
        </linearGradient>
      </defs>
      <rect width="120" height="120" rx="27" fill={`url(#${gradient})`} />
      {/* The edge keeps one pixel at any size, so the black square never melts into a dark background. */}
      <rect className={styles.edge} x="1" y="1" width="118" height="118" rx="26" />
      <polygon points="30,27 76,27 76,40 48,40 66,60 48,80 76,80 76,93 30,93 30,86 52,60 30,34" fill="var(--logo-ink)" />
      <rect x="86" y="27" width="6" height="66" rx="3" fill="var(--logo-cursor)" />
    </svg>
  );
}
