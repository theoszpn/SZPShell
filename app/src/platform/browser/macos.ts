// The simulated computer seen as a Mac (`?os=macos`). Its disk and shell are written once, with Windows
// paths: this turns what comes out into Mac paths, and what goes in back again.
import type { PlatformApi } from "@szpshell/core/api";
import type { ShellProfile } from "@szpshell/core/types";

/** zsh and bash speak the syntax the simulation knows as Git Bash. */
export const MAC_PROFILES: ShellProfile[] = [
  { id: "zsh", kind: "gitbash", label: "zsh" },
  { id: "bash", kind: "gitbash", label: "bash" },
];

export const isSimulatedMac = (): boolean => new URLSearchParams(location.search).get("os") === "macos";

const toMac = (text: string): string =>
  text
    .replace(/(?<![A-Za-z])C:\\([\p{L}\p{N}_.@\\-]*)/gu, (_, rest: string) => `/${rest.replaceAll("\\", "/")}`)
    // Git Bash's drive prefix, which follows a colour code in the prompt.
    .replace(/\/c(?=\/(Users|Projets)\b)/g, "");

const toSimulated = (text: string): string => text.replace(/(?<![\w.~:/\\])\/(?:Users|Projets)\b[\p{L}\p{N}_.@/-]*/gu, (path) => `C:${path.replaceAll("/", "\\")}`);

function deep(value: unknown, change: (text: string) => string): unknown {
  if (typeof value === "string") return change(value);
  if (Array.isArray(value)) return value.map((each) => deep(each, change));
  if (value && Object.getPrototypeOf(value) === Object.prototype) return Object.fromEntries(Object.entries(value).map(([key, each]) => [key, deep(each, change)]));
  return value;
}

type Method = (...args: unknown[]) => unknown;

function seen<T extends object>(api: T): T {
  const wrap = (method: Method): Method => (...args) => {
    const given = args.map((arg) => (typeof arg === "function" ? (...out: unknown[]) => (arg as Method)(...out.map((each) => deep(each, toMac))) : deep(arg, toSimulated)));
    const result = method.apply(api, given);
    return result instanceof Promise ? result.then((each) => deep(each, toMac)) : result;
  };
  return Object.fromEntries(Object.entries(api).map(([name, method]) => [name, wrap(method as Method)])) as T;
}

export function asMac(platform: PlatformApi): PlatformApi {
  const { terminals, state, files, projects, claude, system } = platform;
  return { terminals: seen(terminals), state: seen(state), files: seen(files), projects: seen(projects), claude: seen(claude), system: seen(system) };
}
