// The host's headless terminal answers terminal queries; the window's xterm must stay silent, or every
// answer would be typed twice into the shell (docs/DECISIONS.md). Handlers registered here run before
// xterm's own and returning true stops it.

interface FunctionId {
  prefix?: string;
  intermediates?: string;
  final: string;
}

export interface QueryParser {
  registerCsiHandler(id: FunctionId, callback: (params: (number | number[])[]) => boolean): { dispose(): void };
  registerOscHandler(ident: number, callback: (data: string) => boolean): { dispose(): void };
  registerDcsHandler(id: FunctionId, callback: (data: string, params: (number | number[])[]) => boolean): { dispose(): void };
}

/** `CSI t` forms that report something back to the program; the others only move or resize. */
const WINDOW_REPORTS = new Set([11, 13, 14, 15, 16, 18, 19, 20, 21]);

export function swallowQueries(parser: QueryParser): void {
  const always = () => true;
  const csi: FunctionId[] = [
    { final: "c" }, // DA1
    { prefix: ">", final: "c" }, // DA2
    { prefix: "=", final: "c" }, // DA3
    { final: "n" }, // DSR
    { prefix: "?", final: "n" },
    { intermediates: "$", final: "p" }, // DECRQM
    { prefix: "?", intermediates: "$", final: "p" },
    { prefix: ">", final: "q" }, // XTVERSION
    { prefix: "?", final: "u" }, // keyboard protocol query
  ];
  for (const id of csi) parser.registerCsiHandler(id, always);
  parser.registerCsiHandler({ final: "t" }, (params) => WINDOW_REPORTS.has(Number(params[0])));
  for (const ident of [4, 10, 11, 12]) parser.registerOscHandler(ident, (data) => data.split(";").includes("?"));
  parser.registerDcsHandler({ intermediates: "$", final: "q" }, always); // DECRQSS
  parser.registerDcsHandler({ intermediates: "+", final: "q" }, always); // XTGETTCAP
}
