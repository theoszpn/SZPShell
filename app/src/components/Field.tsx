// Text-like fields: TextField, Select, and the Field wrapper (label + message).
import { ChevronDown } from "lucide-react";
import type { InputHTMLAttributes, ReactNode } from "react";
import { cx } from "./cx";
import styles from "./Field.module.css";

export function Field(props: { label?: ReactNode; htmlFor?: string; hint?: ReactNode; error?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <div className={cx(styles.field, props.className)}>
      {props.label && (
        <label className={styles.label} htmlFor={props.htmlFor}>
          {props.label}
        </label>
      )}
      {props.children}
      {props.error ? (
        <span className={styles.error} role="alert">
          {props.error}
        </span>
      ) : (
        props.hint && <span className={styles.hint}>{props.hint}</span>
      )}
    </div>
  );
}

export interface TextFieldProps extends Omit<InputHTMLAttributes<HTMLInputElement>, "onChange" | "prefix"> {
  value: string;
  onChange: (value: string) => void;
  invalid?: boolean;
  prefix?: ReactNode;
  suffix?: ReactNode;
  mono?: boolean;
}

export function TextField({ value, onChange, invalid, prefix, suffix, mono, className, ...rest }: TextFieldProps) {
  return (
    <span className={cx(styles.control, invalid && styles.invalid, className)}>
      {prefix && <span className={styles.affix}>{prefix}</span>}
      <input
        className={cx(styles.input, mono && styles.mono)}
        value={value}
        aria-invalid={invalid || undefined}
        spellCheck={false}
        autoComplete="off"
        onChange={(event) => onChange(event.target.value)}
        {...rest}
      />
      {suffix && <span className={styles.affix}>{suffix}</span>}
    </span>
  );
}

export function Select<T extends string>(props: { value: T; onChange: (value: T) => void; options: { value: T; label: string }[]; label: string; id?: string }) {
  return (
    <span className={cx(styles.control, styles.select)}>
      <select id={props.id} className={styles.input} aria-label={props.label} value={props.value} onChange={(event) => props.onChange(event.target.value as T)}>
        {props.options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
      <ChevronDown className={styles.chevron} aria-hidden />
    </span>
  );
}
