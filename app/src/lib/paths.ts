// Folder paths as the interface shows them.

export interface Segment {
  label: string;
  /** The folder this part of the path leads to. */
  path: string;
}

/** The desktop refuses to start anything in a folder that is gone (it never starts it elsewhere). */
export const isFolderGone = (error: unknown): boolean => String(error instanceof Error ? error.message : error).includes("folder-not-found");

/** `C:\Projets\meteo`, `\\wsl.localhost\Ubuntu\home\sam` or `/home/sam`, cut into clickable parts. */
export function segments(path: string): Segment[] {
  const windows = path.includes("\\") || /^[A-Za-z]:/.test(path);
  const separator = windows ? "\\" : "/";
  const unc = path.startsWith("\\\\");
  const parts = path.split(/[\\/]+/).filter(Boolean);
  if (!windows && path.startsWith("/")) {
    return [{ label: "/", path: "/" }, ...parts.map((label, i) => ({ label, path: `/${parts.slice(0, i + 1).join("/")}` }))];
  }
  if (unc) {
    // Server and share together make the root.
    const root = `\\\\${parts.slice(0, 2).join("\\")}`;
    return [{ label: root, path: root }, ...parts.slice(2).map((label, i) => ({ label, path: `${root}\\${parts.slice(2, i + 3).join("\\")}` }))];
  }
  return parts.map((label, i) => {
    const joined = parts.slice(0, i + 1).join(separator);
    return { label, path: i === 0 && /^[A-Za-z]:$/.test(label) ? `${label}\\` : joined };
  });
}

export function baseName(path: string): string {
  return path.replace(/[\\/]+$/, "").split(/[\\/]/).pop() || path;
}

/** A long path cut in the middle, keeping its start and, above all, its file name. */
export function middlePath(path: string, max: number): string {
  if (path.length <= max) return path;
  const name = baseName(path);
  if (name.length >= max - 2) return `…${name.slice(-(max - 1))}`;
  const head = path.slice(0, Math.max(0, max - name.length - 2));
  return `${head}…${path.slice(path.length - name.length - 1)}`;
}
