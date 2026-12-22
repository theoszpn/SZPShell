/** Writes the time at the start of every line. `atStart` carries over from one piece to the next. */
export function stampLines(data: string, atStart: boolean, time: string): { text: string; atStart: boolean } {
  if (!data) return { text: data, atStart };
  const ends = data.endsWith("\n");
  const body = ends ? data.slice(0, -1) : data;
  const mark = `[${time}] `;
  const text = `${atStart ? mark : ""}${body.replace(/\n/g, `\n${mark}`)}${ends ? "\n" : ""}`;
  return { text, atStart: ends };
}

export function timeOfDay(at: Date): string {
  const two = (n: number, size = 2) => String(n).padStart(size, "0");
  return `${two(at.getHours())}:${two(at.getMinutes())}:${two(at.getSeconds())}.${two(at.getMilliseconds(), 3)}`;
}
