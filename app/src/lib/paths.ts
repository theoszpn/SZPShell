// Folder paths as the interface shows them.

export interface Segment {
  label: string;
  /** The folder this part of the path leads to. */
  path: string;
}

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
