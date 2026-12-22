// A scrolling area that the keyboard can reach: it takes a tab stop only when there is something to scroll,
// so that pages which fit add none.
import { forwardRef, useEffect, useImperativeHandle, useRef, useState, type ReactNode } from "react";
import { cx } from "./cx";
import styles from "./ScrollRegion.module.css";

export const ScrollRegion = forwardRef<HTMLDivElement, { label: string; className?: string; children: ReactNode }>(function ScrollRegion(props, outer) {
  const ref = useRef<HTMLDivElement>(null);
  const [scrolls, setScrolls] = useState(false);
  useImperativeHandle(outer, () => ref.current!, []);

  useEffect(() => {
    const element = ref.current!;
    const measure = () => setScrolls(element.scrollHeight > element.clientHeight + 1 || element.scrollWidth > element.clientWidth + 1);
    measure();
    const sizes = new ResizeObserver(measure);
    sizes.observe(element);
    // Content may grow without the region itself changing size.
    const content = new MutationObserver(measure);
    content.observe(element, { childList: true, subtree: true });
    return () => {
      sizes.disconnect();
      content.disconnect();
    };
  }, []);

  return (
    <div ref={ref} className={cx(styles.region, props.className)} tabIndex={scrolls ? 0 : undefined} role={scrolls ? "region" : undefined} aria-label={scrolls ? props.label : undefined}>
      {props.children}
    </div>
  );
});
