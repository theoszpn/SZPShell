// Hand-made streams in the shape of real output (docs/PROOFS.md (b)), with invented names.
export const NONCE = "0123456789abcdef01234567";

const ESC = "\x1b";
const BEL = "\x07";
const b64 = (text: string) => `b64:${Buffer.from(text, "utf8").toString("base64")}`;
const a = (letter: string) => `${ESC}]133;${letter};szp=${NONCE}${BEL}`;
const own = (rest: string) => `${ESC}]7717;${NONCE};${rest}${BEL}`;

export const powershellStream = [
  `${ESC}[c${ESC}[?2004h`,
  own("F;box"),
  own(`W;${b64("C:\\Users\\ada\\projects\\café démo")}`),
  a("A"),
  "PS C:\\Users\\ada> ",
  a("B"),
  own(`E;${b64("Write-Output 'éàç €'\n\"two ; lines\"")}`),
  a("C"),
  "éàç € — 漢字 😀\r\n",
  `${ESC}]133;D;0${BEL}${ESC}]133;D;0;szp=0000${BEL}${ESC}]7717;0000;W;C:\\forged${BEL}`,
  `${ESC}]0;a title${BEL}${ESC}[31mred${ESC}[0m\r\n`,
  `${ESC}]133;D;3;szp=${NONCE}${ESC}\\`,
  a("A"),
  "PS> ",
  a("B"),
].join("");

export const bashStream = [
  own("W;/c/Users/ada/notes; with semicolon"),
  a("A"),
  `${ESC}[32mada@box${ESC}[0m\r\n$ `,
  a("B"),
  `${ESC}[?2004l\r\n`,
  own("E;esc:less notes.txt\\necho a\\\\b"),
  a("C"),
  `${ESC}[?1049h${ESC}[H${ESC}[2Jpage 1\r\n:${ESC}[?1049l`,
  `${ESC}]133;D;130;szp=${NONCE}${BEL}`,
  own("W;/tmp"),
  `${ESC}[?2004h`,
  a("A"),
  "$ ",
  a("B"),
].join("");
