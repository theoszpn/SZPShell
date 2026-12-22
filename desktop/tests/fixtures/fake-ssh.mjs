// A stand-in for ssh.exe in tests: the host name chooses what happens. It connects to nothing and
// runs nothing; it only echoes lines. Messages follow OpenSSH's wording.
const args = process.argv.slice(2);
const at = args.findIndex((a) => a.includes("@"));
const [user = "", host = ""] = (args[at] ?? "").split("@");
const remote = args[at + 1];

const fail = (line) => {
  process.stdout.write(`${line}\r\n`);
  process.exit(255);
};
if (host === "absent.local") fail(`ssh: Could not resolve hostname ${host}: No such host is known.`);
if (host === "refused.local") fail(`ssh: connect to host ${host} port 22: Connection refused`);
if (host === "wronguser.local") fail(`${user}@${host}: Permission denied (publickey,password).`);
if (host === "changed.local") {
  fail("@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@\r\n@    WARNING: REMOTE HOST IDENTIFICATION HAS CHANGED!     @\r\n@@@@@@@@@@@@@@@@@@@@@@@@@@@@@@\r\nHost key verification failed.");
}

// "pi.wsl" runs the command that was sent, in the local WSL's bash, as a real machine would: only
// the check of the integration script does this, with history turned off.
if (host === "pi.wsl") {
  const { spawn } = await import("node:child_process");
  const child = spawn("wsl.exe", ["--", "sh", "-c", remote ?? "exec bash -i"], {
    stdio: "inherit",
    env: { ...process.env, SZP_NO_HISTORY: "1", WSLENV: "SZP_NO_HISTORY/u" },
  });
  child.on("exit", (code) => process.exit(code ?? 0));
  await new Promise(() => undefined);
}

process.stdout.write(`FAKE-SSH args=${JSON.stringify(args.slice(0, at + 1))}\r\n`);
process.stdout.write(`FAKE-SSH remote=${remote ? remote.slice(0, 40) : "none"}\r\n`);
process.stdout.write(`Linux ${host} fake\r\n${user}@${host}:~ $ `);
process.stdin.setRawMode?.(true);
let line = "";
process.stdin.on("data", (data) => {
  for (const c of data.toString("utf8")) {
    if (c === "\r") {
      process.stdout.write("\r\n");
      if (line === "exit") process.exit(0);
      process.stdout.write(`ran:${line}\r\n${user}@${host}:~ $ `);
      line = "";
    } else {
      line += c;
      process.stdout.write(c);
    }
  }
});
