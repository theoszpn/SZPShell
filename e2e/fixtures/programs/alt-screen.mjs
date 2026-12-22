// A full-screen program, as harmless as they come: it takes the alternate screen, waits for "q",
// and gives the screen back.
process.stdin.setRawMode(true);
process.stdin.setEncoding("utf8");
process.stdout.write("\x1b[?1049h\x1b[2J\x1b[HALT SCREEN READY - press q\r\n");
process.stdin.on("data", (keys) => {
  if (!keys.includes("q")) return;
  process.stdout.write("\x1b[?1049l", () => process.exit(0));
});
