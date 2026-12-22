// A light reading of a command line: enough to tell a command from the text it prints.
// It never runs anything. Quoted text is kept as one word and never read as a command or a flag.

export interface Word {
  text: string;
  quoted: boolean;
}

export interface Segment {
  words: Word[];
  /** What joined it to the previous segment: `|` pipes output into it. */
  joinedBy: "" | "|" | ";" | "&&" | "||" | "&";
  /** Redirections found in the segment: operator and target. */
  redirects: Array<{ op: ">" | ">>"; target: string }>;
}

/** Splits a command line into segments and words. Understands the quoting of bash, PowerShell and cmd well enough for warnings. */
export function splitCommand(line: string): Segment[] {
  const segments: Segment[] = [];
  let words: Word[] = [];
  let redirects: Segment["redirects"] = [];
  let joinedBy: Segment["joinedBy"] = "";
  let current = "";
  let quoted = false;
  let has = false;
  let pendingRedirect: ">" | ">>" | null = null;

  const endWord = () => {
    if (!has) return;
    if (pendingRedirect) {
      redirects.push({ op: pendingRedirect, target: current });
      pendingRedirect = null;
    } else words.push({ text: current, quoted });
    current = "";
    quoted = false;
    has = false;
  };
  const endSegment = (next: Segment["joinedBy"]) => {
    endWord();
    if (words.length > 0 || redirects.length > 0) segments.push({ words, joinedBy, redirects });
    words = [];
    redirects = [];
    joinedBy = next;
  };

  for (let i = 0; i < line.length; i++) {
    const c = line[i]!;
    const next = line[i + 1];
    if (c === '"' || c === "'") {
      const close = line.indexOf(c, i + 1);
      const end = close < 0 ? line.length : close;
      current += line.slice(i + 1, end);
      quoted = true;
      has = true;
      i = end;
    } else if (c === "\\" && next !== undefined && /["'\s;|&>]/.test(next)) {
      // bash escape of a special character
      current += next;
      has = true;
      i++;
    } else if (c === "`" && next !== undefined && next !== "\n") {
      // PowerShell escape character
      current += next;
      has = true;
      i++;
    } else if (c === "<" && /^<[a-z0-9](?:[a-z0-9 .-]{0,28}[a-z0-9])?>/.test(line.slice(i, i + 32))) {
      // A `<part>` of a saved command is a word to fill in, not a redirection.
      const end = line.indexOf(">", i);
      current += line.slice(i, end + 1);
      has = true;
      i = end;
    } else if (/\s/.test(c)) {
      if (c === "\n") endSegment(";");
      else endWord();
    } else if (c === ";") endSegment(";");
    else if (c === "|" && next === "|") {
      endSegment("||");
      i++;
    } else if (c === "|") endSegment("|");
    else if (c === "&" && next === "&") {
      endSegment("&&");
      i++;
    } else if (c === "&" && !has && words.length === 0) {
      // PowerShell call operator at the start of a command: skip it.
    } else if (c === "&" && next !== ">") endSegment("&");
    else if (c === ">") {
      // `2>` and `&>` keep their digit out of the words; `>&1` is not a file.
      if (has && /^[0-9*&]$/.test(current)) {
        current = "";
        has = false;
      }
      endWord();
      if (next === "&") {
        i++;
        while (i + 1 < line.length && /[0-9-]/.test(line[i + 1]!)) i++;
        continue;
      }
      pendingRedirect = next === ">" ? ">>" : ">";
      if (next === ">") i++;
    } else {
      current += c;
      has = true;
    }
  }
  endSegment("");
  return segments;
}

/** The program a segment runs: skips `sudo`, `env`, `time`, `VAR=x` prefixes. Lower-case, without path or `.exe`. */
export function programOf(segment: Segment): { name: string; args: Word[] } {
  let i = 0;
  const w = segment.words;
  while (i < w.length && !w[i]!.quoted && (/^(sudo|env|time|nohup|command|call|start)$/i.test(w[i]!.text) || /^[A-Za-z_][A-Za-z0-9_]*=/.test(w[i]!.text))) i++;
  const first = w[i];
  if (!first) return { name: "", args: [] };
  const base = first.text.replace(/^.*[\\/]/, "").replace(/\.(exe|cmd|bat|ps1)$/i, "").toLowerCase();
  return { name: base, args: w.slice(i + 1) };
}
