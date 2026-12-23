// Danger rules (SPEC 10.1). A command is only ever READ here, never run.
// `destructive` asks for a second confirmation; `caution` shows one quiet line.
// False alarms matter as much as misses: text inside quotes is never a command.
import type { DangerFinding, DangerLevel } from "../types";
import { programOf, splitCommand, type Segment, type Word } from "./split";

const flags = (args: Word[]) => args.filter((a) => !a.quoted && /^(-|\/[A-Za-z?])/.test(a.text)).map((a) => a.text);
/** Words that are not flags. A PowerShell list (`a, b`) is several targets, not names with commas. */
const plain = (args: Word[]) =>
  args
    .filter((a) => a.quoted || !/^-/.test(a.text))
    .flatMap((a) => (a.quoted ? [a.text] : a.text.split(",")))
    .filter((t) => t !== "");
const hasFlag = (args: Word[], re: RegExp) => flags(args).some((f) => re.test(f));
/** bash short flags may be grouped: -rf, -fr, -Rf. */
const hasShort = (args: Word[], letter: string) => flags(args).some((f) => /^-[A-Za-z]+$/.test(f) && f.toLowerCase().includes(letter));
const psFlag = (args: Word[], name: string) => {
  // PowerShell accepts any unambiguous prefix: -Rec, -Recurse, -r is ambiguous but common.
  const re = new RegExp(`^-(${name.slice(0, 1)}|${name.slice(0, 3)}[a-z]*)$`, "i");
  return flags(args).some((f) => re.test(f) && name.toLowerCase().startsWith(f.slice(1).toLowerCase()));
};

interface Hit {
  level: DangerLevel;
  rule: string;
  targets?: string[];
}

const DOWNLOADERS = /^(curl|wget|iwr|irm|invoke-webrequest|invoke-restmethod)$/;
const SHELLS = /^(bash|sh|zsh|iex|invoke-expression|powershell|pwsh|cmd|python|python3|node)$/;
const REG_PATH = /^(hk(lm|cu|cr|u|cc)|hkey_[a-z_]+|registry::)[:\\]/i;

function check(segment: Segment, previous: Segment | null): Hit[] {
  const { name, args } = programOf(segment);
  const hits: Hit[] = [];
  const sub = args.find((a) => !a.quoted && !/^-/.test(a.text))?.text.toLowerCase() ?? "";
  const rest = args.slice(args.findIndex((a) => a.text.toLowerCase() === sub) + 1);
  const targets = plain(args);

  switch (name) {
    case "rm":
    case "rmdir":
    case "rd":
    case "del":
    case "erase":
    case "ri":
    case "remove-item": {
      const recursive = hasShort(args, "r") || hasFlag(args, /^--recursive$/i) || psFlag(args, "recurse") || hasFlag(args, /^\/s$/i);
      const forced = hasShort(args, "f") || hasFlag(args, /^--force$/i) || psFlag(args, "force") || hasFlag(args, /^\/[fq]$/i);
      const registry = targets.some((t) => REG_PATH.test(t));
      if (registry) hits.push({ level: "destructive", rule: "registry-delete", targets });
      else if (recursive) hits.push({ level: "destructive", rule: "delete-recursive", targets: targets.filter((t) => !/^\/[a-z]$/i.test(t)) });
      else if (forced) hits.push({ level: "destructive", rule: "delete-forced", targets: targets.filter((t) => !/^\/[a-z]$/i.test(t)) });
      else if (targets.some((t) => /[*?]/.test(t))) hits.push({ level: "caution", rule: "delete-wildcard", targets });
      break;
    }
    case "format":
      if (targets.some((t) => /^[a-z]:$/i.test(t))) hits.push({ level: "destructive", rule: "format-disk", targets });
      break;
    case "diskpart":
    case "format-volume":
    case "clear-disk":
    case "initialize-disk":
    case "remove-partition":
    case "mkfs":
    case "fdisk":
    case "parted":
      hits.push({ level: "destructive", rule: "disk-tool", targets });
      break;
    case "dd":
      if (args.some((a) => /^of=/.test(a.text))) hits.push({ level: "destructive", rule: "disk-tool", targets: args.filter((a) => /^of=/.test(a.text)).map((a) => a.text.slice(3)) });
      break;
    case "git": {
      // Skip git's own options before the subcommand: `git -C . reset --hard`, `git -c a=b push -f`.
      let g = 0;
      while (g < args.length && !args[g]!.quoted && /^-/.test(args[g]!.text)) g += /^(-C|-c|--git-dir|--work-tree|--namespace|--exec-path|--super-prefix|--config-env)$/.test(args[g]!.text) ? 2 : 1;
      const sub = (args[g]?.text ?? "").toLowerCase();
      const rest = args.slice(g + 1);
      if (sub === "reset" && hasFlag(rest, /^--hard$/)) hits.push({ level: "destructive", rule: "git-reset-hard" });
      else if (sub === "clean" && (hasShort(rest, "f") || hasFlag(rest, /^--force$/))) hits.push({ level: "destructive", rule: "git-clean" });
      else if (sub === "push" && (hasFlag(rest, /^(--force|--force-with-lease(=.*)?|--mirror|--delete)$/) || hasShort(rest, "f") || plain(rest).some((t) => /^\+|^:/.test(t)))) hits.push({ level: "destructive", rule: "git-push-force" });
      else if ((sub === "checkout" && rest.some((a) => a.text === "--") && plain(rest).some((t) => t === ".")) || (sub === "restore" && plain(rest).some((t) => t === "."))) hits.push({ level: "caution", rule: "git-discard" });
      else if (sub === "branch" && hasShort(rest, "d") && flags(rest).some((f) => f === "-D")) hits.push({ level: "caution", rule: "git-branch-delete" });
      else if (sub === "stash" && /^(drop|clear)$/.test(plain(rest)[0] ?? "")) hits.push({ level: "caution", rule: "git-stash-drop" });
      break;
    }
    case "shutdown":
    case "restart-computer":
    case "stop-computer":
    case "reboot":
    case "poweroff":
      if (!(name === "shutdown" && hasFlag(args, /^[/-]a$/i))) hits.push({ level: "caution", rule: "shutdown" });
      break;
    case "reg":
      if (/^(delete|import|restore|unload)$/.test(sub)) hits.push({ level: "destructive", rule: "registry-delete", targets: plain(rest) });
      else if (/^(add|copy)$/.test(sub)) hits.push({ level: "caution", rule: "registry-edit", targets: plain(rest) });
      break;
    case "regedit":
      hits.push({ level: "caution", rule: "registry-edit", targets });
      break;
    case "set-itemproperty":
    case "new-itemproperty":
    case "new-item":
    case "sp":
      if (targets.some((t) => REG_PATH.test(t))) hits.push({ level: "caution", rule: "registry-edit", targets });
      break;
    case "remove-itemproperty":
    case "rp":
      if (targets.some((t) => REG_PATH.test(t))) hits.push({ level: "destructive", rule: "registry-delete", targets });
      break;
    case "taskkill":
    case "stop-process":
    case "kill":
    case "pkill":
    case "killall":
      if (hasFlag(args, /^(\/f|-9|-kill|-sigkill)$/i) || psFlag(args, "force") || name === "killall" || name === "pkill") hits.push({ level: "caution", rule: "kill-forced", targets });
      break;
    case "chmod":
    case "chown":
    case "icacls":
    case "takeown":
      if (hasShort(args, "r") || hasFlag(args, /^(\/t|\/r|--recursive)$/i)) hits.push({ level: "caution", rule: "permissions-recursive", targets });
      break;
    case "set-executionpolicy":
      hits.push({ level: "caution", rule: "execution-policy" });
      break;
    case "mv":
    case "move":
    case "move-item":
    case "cp":
    case "copy":
    case "copy-item":
    case "xcopy":
    case "robocopy":
      if (name === "robocopy" && hasFlag(args, /^\/(mir|purge)$/i)) hits.push({ level: "destructive", rule: "mirror-copy", targets });
      break;
    case "docker":
      if ((sub === "system" && plain(rest)[0] === "prune") || (sub === "volume" && /^(rm|prune)$/.test(plain(rest)[0] ?? ""))) hits.push({ level: "caution", rule: "docker-prune" });
      break;
    case "find":
      if (args.some((a) => !a.quoted && a.text === "-delete")) hits.push({ level: "destructive", rule: "delete-recursive", targets: targets.slice(0, 1) });
      break;
    case "esptool":
    case "esptool.py":
      // Wipes the whole flash memory of a board.
      if (args.some((a) => /^erase[-_](flash|region)$/i.test(a.text))) hits.push({ level: "destructive", rule: "board-erase" });
      break;
    default:
      break;
  }

  // Something downloaded and handed straight to a shell.
  if (segment.joinedBy === "|" && previous && DOWNLOADERS.test(programOf(previous).name) && SHELLS.test(name)) {
    hits.push({ level: "destructive", rule: "download-run", targets: plain(programOf(previous).args).filter((t) => /^https?:/i.test(t)) });
  }
  if ((name === "iex" || name === "invoke-expression") && args.some((a) => /\b(iwr|irm|invoke-webrequest|invoke-restmethod|downloadstring|curl|wget)\b/i.test(a.text))) {
    hits.push({ level: "destructive", rule: "download-run" });
  }
  if (/^(bash|sh|zsh)$/.test(name) && args.some((a) => /^<\(/.test(a.text)) && args.some((a) => /curl|wget/.test(a.text))) hits.push({ level: "destructive", rule: "download-run" });

  // `>` replaces a file's content; `>>` only adds.
  const overwrites = segment.redirects.filter((r) => r.op === ">" && !/^(nul|\/dev\/null|\$null|&\d)$/i.test(r.target)).map((r) => r.target);
  if (overwrites.length > 0) hits.push({ level: "caution", rule: "overwrite-redirect", targets: overwrites });
  if ((name === "out-file" || name === "set-content") && !psFlag(args, "append") && previous) hits.push({ level: "caution", rule: "overwrite-redirect", targets });
  return hits;
}

/** Every danger found in a command line, most serious first. Empty for a normal command. */
export function findDangers(line: string, depth = 0): DangerFinding[] {
  if (line.length > 20000) line = line.slice(0, 20000);
  const segments = splitCommand(line);
  const out: DangerFinding[] = [];
  // A command hidden inside another: a script block (`% { Remove-Item … }`), `cmd /c …`,
  // `xargs rm …`, `find -exec rm …`, `bash -c "…"`, `powershell -Command "…"`.
  if (depth < 3) {
    const inner: string[] = [];
    if (/[{}]/.test(line)) inner.push(line.replace(/\$\{[^}]*\}/g, " ").replace(/[{}]/g, " ; "));
    for (const segment of segments) {
      const { name, args } = programOf(segment);
      const words = (from: number) => args.slice(from).map((w) => (w.quoted ? `"${w.text}"` : w.text)).join(" ");
      if (name === "cmd") {
        const at = args.findIndex((a) => /^\/[ck]$/i.test(a.text));
        if (at >= 0) inner.push(args.slice(at + 1).map((w) => w.text).join(" "));
      } else if (name === "xargs") inner.push(words(args.findIndex((a) => a.quoted || !/^-/.test(a.text))));
      else if (name === "find") {
        const at = args.findIndex((a) => /^-(exec|execdir|ok)$/.test(a.text));
        if (at >= 0) inner.push(words(at + 1));
      } else if (/^(bash|sh|zsh|powershell|pwsh|wsl)$/.test(name)) {
        const at = args.findIndex((a) => /^(-c|-command|-encodedcommand|--)$/i.test(a.text));
        if (at >= 0 && args[at + 1]) inner.push(args.slice(at + 1).map((w) => w.text).join(" "));
        // `wsl rm -rf x`, `wsl -d Ubuntu -e rm -rf x`: what follows wsl's own options runs in Linux.
        else if (name === "wsl") {
          let k = 0;
          while (k < args.length && !args[k]!.quoted && /^-/.test(args[k]!.text)) k += /^(-d|--distribution|-u|--user|--cd)$/.test(args[k]!.text) ? 2 : 1;
          if (k < args.length) inner.push(args.slice(k).map((w) => (w.quoted ? `"${w.text}"` : w.text)).join(" "));
        }
      }
    }
    for (const text of inner) for (const found of findDangers(text, depth + 1)) if (!out.some((o) => o.rule === found.rule)) out.push(found);
  }
  segments.forEach((segment, i) => {
    const previous = i > 0 ? segments[i - 1]! : null;
    for (const hit of check(segment, previous)) {
      const match = segment.words.map((w) => (w.quoted ? `"${w.text}"` : w.text)).join(" ");
      if (!out.some((o) => o.rule === hit.rule && o.match === match)) out.push({ level: hit.level, rule: hit.rule, match, targets: (hit.targets ?? []).slice(0, 20) });
    }
  });
  const rank: Record<DangerLevel, number> = { destructive: 0, caution: 1, normal: 2 };
  return out.sort((a, b) => rank[a.level] - rank[b.level]);
}

export function dangerLevel(line: string): DangerLevel {
  return findDangers(line)[0]?.level ?? "normal";
}

/** Every rule id, for translations and tests. */
export const DANGER_RULES = [
  "delete-recursive",
  "delete-forced",
  "delete-wildcard",
  "format-disk",
  "disk-tool",
  "git-reset-hard",
  "git-clean",
  "git-push-force",
  "git-discard",
  "git-branch-delete",
  "git-stash-drop",
  "shutdown",
  "registry-delete",
  "registry-edit",
  "kill-forced",
  "permissions-recursive",
  "execution-policy",
  "mirror-copy",
  "docker-prune",
  "download-run",
  "overwrite-redirect",
  "board-erase",
] as const;
