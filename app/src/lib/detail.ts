// The arguments of a tool SZPShell does not know arrive as one line of JSON: laid out on several lines so
// they can be read. Only spaces are added, between tokens: parsing and writing it again could change
// numbers or drop a repeated key, and this is what the user approves.
export function prettyDetail(toolName: string, detail: string): string {
  if (toolName === "Bash" || toolName === "PowerShell" || !/^\s*[[{]/.test(detail)) return detail;
  try {
    JSON.parse(detail);
  } catch {
    return detail;
  }
  let out = "";
  let depth = 0;
  const line = () => `\n${"  ".repeat(depth)}`;
  const tokens = detail.match(/"(?:\\.|[^"\\])*"|[{}[\],:]|[^\s"{}[\],:]+/g) ?? [];
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i]!;
    if (token === "{" || token === "[") {
      const close = token === "{" ? "}" : "]";
      if (tokens[i + 1] === close) {
        out += token + close;
        i++;
      } else {
        depth++;
        out += token + line();
      }
    } else if (token === "}" || token === "]") {
      depth--;
      out += line() + token;
    } else if (token === ",") out += token + line();
    else if (token === ":") out += ": ";
    else out += token;
  }
  return out;
}
