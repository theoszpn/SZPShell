// JSON in localStorage. A broken or unavailable store never breaks the app: the fallback is used.
export function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(`szpshell.${key}`);
    return raw === null ? fallback : (JSON.parse(raw) as T);
  } catch {
    return fallback;
  }
}

export function writeJson(key: string, value: unknown): void {
  localStorage.setItem(`szpshell.${key}`, JSON.stringify(value));
}

export function storedBytes(key: string): number {
  return (localStorage.getItem(`szpshell.${key}`)?.length ?? 0) * 2;
}

export function removeKey(key: string): void {
  localStorage.removeItem(`szpshell.${key}`);
}
