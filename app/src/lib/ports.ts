// The same command on another port, for the tools whose port flag is certain.
const FLAGS: Array<{ tool: RegExp; flag: string }> = [
  { tool: /\bvite\b|\b(npm|pnpm|yarn|bun)(\.cmd)? (run )?(dev|preview)\b/, flag: "--port" },
  { tool: /\bnext (dev|start)\b/, flag: "--port" },
  { tool: /\buvicorn\b/, flag: "--port" },
  { tool: /\bflask\b.*\brun\b/, flag: "--port" },
  { tool: /\bmanage\.py runserver\b/, flag: "" },
  { tool: /\bstreamlit run\b/, flag: "--server.port" },
];

/** Null when the tool is not one whose way of choosing a port is known. */
export function withPort(command: string, types: string[], port: number): string | null {
  const found = FLAGS.find((f) => f.tool.test(command));
  if (!found) return null;
  const script = /^(npm|pnpm|yarn|bun)(?:\.cmd)? (run )?(\S+)/.exec(command);
  // A package script takes the flag of the tool behind it: only Vite and Next are known.
  if (script && !types.includes("vite") && !types.includes("next")) return null;
  const clean = command.replace(/\s--(?:server\.)?port[= ]\d+/, "").replace(/(manage\.py runserver)(\s+\d+)?/, "$1");
  if (found.flag === "") return `${clean} ${port}`;
  // npm needs "--" before a script's own options.
  const separator = script?.[1] === "npm" && !/\s--(\s|$)/.test(clean) ? " --" : "";
  return `${clean}${separator} ${found.flag} ${port}`;
}
