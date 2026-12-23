// Files and folders in the output become links once the disk says they exist. xterm asks for one line at
// a time, on hover, so nothing here runs while the user types or output streams.
import { primaryKey } from "../../lib/os";
import type { ILink, ILinkProvider } from "@xterm/xterm";
import { platform } from "../../platform";
import { useSettings } from "../../state/settings";
import { useTerminals } from "../../state/terminals";
import { useUi, type LinkTarget } from "../../state/ui";
import { resolvePath } from "../pathResolve";
import type { TerminalController } from "../controller";
import { activate, defaultAction } from "./actions";
import { findCandidates, type Candidate } from "./candidates";

/** How long an answer of the disk is believed. */
const TTL = 15_000;
const cache = new Map<string, { at: number; answer: Promise<{ exists: boolean; dir: boolean }> }>();

function stat(path: string): Promise<{ exists: boolean; dir: boolean }> {
  const known = cache.get(path);
  if (known && Date.now() - known.at < TTL) return known.answer;
  if (cache.size > 2000) cache.clear();
  const answer = platform.files.stat([path]).then(
    ([found]) => ({ exists: found?.exists ?? false, dir: found?.dir ?? false }),
    () => ({ exists: false, dir: false }),
  );
  cache.set(path, { at: Date.now(), answer });
  return answer;
}

export interface Found {
  candidate: Candidate;
  target: Omit<LinkTarget, "x" | "y">;
}

/** The candidates of one line of output that exist, resolved from the folder of the block they are in. */
export async function existing(terminalId: string, cwd: string | null, text: string): Promise<Found[]> {
  const info = useTerminals.getState().infos[terminalId];
  if (!info) return [];
  const context = {
    kind: info.kind,
    cwd: cwd ?? info.cwd,
    home: useSettings.getState().info?.home ?? "",
    ...(info.profileId.startsWith("wsl:") ? { distro: info.profileId.slice(4) } : {}),
  };
  const checked = await Promise.all(
    findCandidates(text).map(async (candidate) => {
      const path = resolvePath(candidate.path, context);
      if (!path) return null;
      const found = await stat(path);
      if (!found.exists) return null;
      return { candidate, target: { kind: "path" as const, target: path, terminalId, line: candidate.line, column: candidate.column, dir: found.dir } };
    }),
  );
  return checked.filter((c) => c !== null);
}

export function linkProvider(terminal: TerminalController): ILinkProvider {
  return {
    provideLinks(bufferLine, callback) {
      const buffer = terminal.term.buffer.active;
      // The whole logical line, wrapped rows joined.
      let first = bufferLine - 1;
      while (first > 0 && buffer.getLine(first)?.isWrapped) first--;
      let text = "";
      for (let i = first; i === first || buffer.getLine(i)?.isWrapped; i++) text += buffer.getLine(i)?.translateToString(false) ?? "";
      if (!text.trim()) return callback(undefined);
      const block = terminal.blocks?.blocks().reverse().find((b) => b.line <= first && (b.endLine === null || first < b.endLine));
      const cols = terminal.term.cols;
      const at = (offset: number) => ({ x: (offset % cols) + 1, y: first + Math.floor(offset / cols) + 1 });
      void existing(terminal.id, block?.cwd ?? null, text.trimEnd()).then((found) => {
        const links: ILink[] = found.map(({ candidate, target }) => ({
          range: { start: at(candidate.start), end: at(candidate.end - 1) },
          text: target.target,
          activate(event) {
            if (primaryKey(event)) void activate(defaultAction(target), target);
            else useUi.getState().showLinkMenu({ ...target, x: event.clientX, y: event.clientY });
          },
          hover: () => terminal.showTarget(target.line ? `${target.target}:${target.line}` : target.target),
          leave: () => terminal.showTarget(null),
        }));
        callback(links.length ? links : undefined);
      });
    },
  };
}
