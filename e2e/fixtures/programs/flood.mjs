// Much output: node flood.mjs <megabytes>. Lines of 100 bytes, numbered, respecting backpressure.
import { once } from "node:events";

const total = Number(process.argv[2] ?? "5") * 1_000_000;
const filler = "x".repeat(80);
let line = 0;
let written = 0;
while (written < total) {
  let chunk = "";
  for (let i = 0; i < 500 && written + chunk.length < total; i++) chunk += `flood ${String(++line).padStart(10, "0")} ${filler}\r\n`;
  written += chunk.length;
  if (!process.stdout.write(chunk)) await once(process.stdout, "drain");
}
process.stdout.write(`FLOOD DONE ${line} lines\r\n`);
