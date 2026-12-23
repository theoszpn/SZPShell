import { describe, expect, it } from "vitest";
import { ERROR_RULES, explainError } from "../src/shell/errors";

// One realistic output per rule (several for the common ones). Invented names only.
const SAMPLES: Array<[string, string, string?]> = [
  ["zsh-permission-denied", "zsh: permission denied: ./run.sh"],
  ["mac-python-command", "zsh: command not found: python"],
  ["command-not-found", "zsh: command not found: gti"],
  ["claude-not-found", "zsh: command not found: claude"],
  ["conda-not-activated", "zsh: command not found: conda"],
  ["ps-scripts-disabled", "npm : File C:\\Program Files\\nodejs\\npm.ps1 cannot be loaded because running scripts is disabled on this system."],
  ["ps-scripts-disabled", "npm : Impossible de charger le fichier C:\\Program Files\\nodejs\\npm.ps1, car l’exécution de scripts est désactivée sur ce système."],
  ["ssh-host-key-changed", "@@@@@@@@@@@@@@\n@    WARNING: REMOTE HOST IDENTIFICATION HAS CHANGED!     @\nOffending ECDSA key in C:\\Users\\sam/.ssh/known_hosts:4\nHost key verification failed."],
  ["ssh-refused", "ssh: connect to host raspberrypi.local port 22: Connection refused"],
  ["ssh-host-not-found", "ssh: Could not resolve hostname raspberrypi.local: No such host is known."],
  ["ssh-host-not-found", "ssh: connect to host 192.168.1.50 port 22: Connection timed out"],
  ["ssh-permission-denied", "sam@raspberrypi.local: Permission denied (publickey,password)."],
  ["git-not-a-repository", "fatal: not a git repository (or any of the parent directories): .git"],
  ["git-push-rejected", " ! [rejected]        main -> main (fetch first)\nerror: failed to push some refs to 'example.test:sam/meteo.git'"],
  ["git-no-upstream", "fatal: The current branch releves has no upstream branch."],
  ["git-merge-conflict", "CONFLICT (content): Merge conflict in src/stations.ts\nAutomatic merge failed; fix conflicts and then commit the result."],
  ["git-uncommitted-changes", "error: Your local changes to the following files would be overwritten by checkout:\n\tsrc/app.ts\nPlease commit your changes or stash them before you switch branches."],
  ["git-identity-unknown", "Author identity unknown\n\n*** Please tell me who you are."],
  ["git-auth-failed", "remote: Invalid username or token.\nfatal: Authentication failed for 'https://example.test/sam/meteo.git/'"],
  ["port-in-use", "Error: listen EADDRINUSE: address already in use :::3000"],
  ["port-in-use", "Port 5173 is in use, trying another one..."],
  ["port-in-use", "OSError: [Errno 98] Address already in use"],
  ["npm-missing-package-json", "npm error code ENOENT\nnpm error syscall open\nnpm error path C:\\Projets\\package.json\nnpm error enoent Could not read package.json"],
  ["npm-missing-script", "npm error Missing script: \"dev\""],
  ["node-module-not-found", "Error: Cannot find module 'express'\nRequire stack:\n- C:\\Projets\\meteo\\server.js"],
  ["npm-eresolve", "npm error code ERESOLVE\nnpm error ERESOLVE unable to resolve dependency tree"],
  ["npm-network", "npm error code ENOTFOUND\nnpm error network request to https://registry.npmjs.org/vite failed"],
  ["python-module-not-found", "Traceback (most recent call last):\n  File \"C:\\Projets\\carnet\\app.py\", line 3, in <module>\n    from flask import Flask\nModuleNotFoundError: No module named 'flask'"],
  ["python-not-found", "Python was not found; run without arguments to install from the Microsoft Store, or disable this shortcut from Settings"],
  ["python-syntax-error", "  File \"app.py\", line 12\n    print('x'\n         ^\nSyntaxError: '(' was never closed"],
  ["python-file-not-found", "python: can't open file 'C:\\\\Projets\\\\ap.py': [Errno 2] No such file or directory"],
  ["pip-externally-managed", "error: externally-managed-environment\n\n× This environment is externally managed"],
  ["pip-no-matching-distribution", "ERROR: Could not find a version that satisfies the requirement flaskk (from versions: none)\nERROR: No matching distribution found for flaskk"],
  ["conda-not-activated", "CommandNotFoundError: Your shell has not been properly configured to use 'conda activate'."],
  ["venv-activation-blocked", ".\\.venv\\Scripts\\Activate.ps1 : File C:\\Projets\\carnet\\.venv\\Scripts\\Activate.ps1 cannot be loaded. The file is not digitally signed."],
  ["permission-denied", "Error: EACCES: permission denied, open 'C:\\Program Files\\x\\config.json'"],
  ["permission-denied", "Access is denied."],
  ["file-locked", "Error: EBUSY: resource busy or locked, rmdir 'C:\\Projets\\meteo\\dist'"],
  ["file-locked", "The process cannot access the file because it is being used by another process."],
  ["path-with-spaces", "'C:\\Mes' is not recognized as an internal or external command,\noperable program or batch file.", "C:\\Mes projets\\meteo\\start.bat"],
  ["command-not-found", "'gti' is not recognized as an internal or external command,\noperable program or batch file."],
  ["command-not-found", "gti : The term 'gti' is not recognized as the name of a cmdlet, function, script file, or operable program."],
  ["command-not-found", "gti : Le terme 'gti' n'est pas reconnu comme nom d'applet de commande, fonction, fichier de script ou programme exécutable."],
  ["command-not-found", "bash: gti: command not found"],
  ["folder-not-found", "Set-Location : Cannot find path 'C:\\Projets\\meteoo' because it does not exist."],
  ["folder-not-found", "Get-Item : Impossible de trouver le chemin d'accès « C:\\Projets\\meteoo », car il n'existe pas."],
  ["folder-not-found", "bash: cd: /c/Projets/meteoo: No such file or directory"],
  ["no-such-file", "cat: notes.txt: No such file or directory"],
  ["serial-port-busy", "serial.serialutil.SerialException: could not open port 'COM5': PermissionError(13, 'Access is denied.', None, 5)"],
  ["serial-port-missing", "Error: Please specify `upload_port` for environment or use global `--upload-port` option."],
  ["esp-connect-failed", "A fatal error occurred: Failed to connect to ESP32: Timed out waiting for packet header"],
  ["docker-not-running", "error during connect: Get \"http://%2F%2F.%2Fpipe%2FdockerDesktopLinuxEngine/v1.47/containers/json\": open //./pipe/docker_engine: The system cannot find the file specified. docker"],
  ["typescript-errors", "src/app.ts(12,5): error TS2322: Type 'string' is not assignable to type 'number'.\n\nFound 1 error in src/app.ts:12"],
  ["tests-failed", " Test Files  1 failed | 4 passed (5)\n      Tests  2 failed | 31 passed (33)"],
  ["tests-failed", "========================= 1 failed, 12 passed in 0.42s ========================="],
  ["out-of-memory", "FATAL ERROR: Reached heap limit Allocation failed - JavaScript heap out of memory"],
  ["disk-full", "Error: ENOSPC: no space left on device, write"],
  ["network-unreachable", "curl: (6) Could not resolve host: example.test"],
  ["certificate-problem", "curl: (60) SSL certificate problem: unable to get local issuer certificate"],
  ["wsl-not-installed", "Windows Subsystem for Linux has no installed distributions."],
  ["claude-not-found", "claude : The term 'claude' is not recognized as the name of a cmdlet, function, script file, or operable program."],
  ["ps-parameter-unknown", "Get-ChildItem : A parameter cannot be found that matches parameter name 'Recursive'."],
  ["cmd-syntax", "The syntax of the command is incorrect."],
];

describe("error rules", () => {
  it("has at least 40 rules, each with both languages and a sample", () => {
    expect(ERROR_RULES.length).toBeGreaterThanOrEqual(40);
    expect(new Set(ERROR_RULES.map((r) => r.id)).size).toBe(ERROR_RULES.length);
    for (const rule of ERROR_RULES) {
      for (const text of [rule.what, rule.fix, ...(rule.risk ? [rule.risk] : [])]) {
        expect(text.en.length, rule.id).toBeGreaterThan(10);
        expect(text.fr.length, rule.id).toBeGreaterThan(10);
        expect(text.en).not.toMatch(/!|—/);
      }
      expect(SAMPLES.some(([id]) => id === rule.id), `sample for ${rule.id}`).toBe(true);
    }
  });

  for (const [id, output, command] of SAMPLES) {
    it(`${id}: ${output.split("\n").pop()!.slice(0, 60)}`, () => {
      const os = id.startsWith("mac-") ? ("macos" as const) : ("windows" as const);
      expect(explainError({ output, command: command ?? "some command", exitCode: 1, shell: "powershell", os })?.rule).toBe(id);
    });
  }

  it("explains the risk before the fix for a changed host key", () => {
    const e = explainError({ output: "WARNING: REMOTE HOST IDENTIFICATION HAS CHANGED!", command: "ssh sam@raspberrypi.local", exitCode: 255, shell: "powershell" })!;
    expect(e.risk?.en).toMatch(/do not continue/);
    expect(e.insert).toBe("ssh-keygen -R <host>");
  });

  it("inserts a fix built only from safe values, and never runs it", () => {
    expect(explainError({ output: "ModuleNotFoundError: No module named 'flask'", command: "python app.py", exitCode: 1, shell: "powershell" })!.insert).toBe("python -m pip install flask");
    expect(explainError({ output: "ModuleNotFoundError: No module named 'yaml.loader'", command: "python app.py", exitCode: 1, shell: "bash" })!.insert).toBe("python -m pip install yaml");
    expect(explainError({ output: "ModuleNotFoundError: No module named 'x;calc'", command: "python app.py", exitCode: 1, shell: "cmd" })).toMatchObject({ rule: "python-module-not-found" });
    expect(explainError({ output: "ImportError: No module named x$(calc)", command: "p", exitCode: 1, shell: "cmd" })?.insert).toBe("python -m pip install x");
    expect(explainError({ output: "Error: EBUSY: resource busy or locked", command: "npm run build\nsecond", exitCode: 1, shell: "cmd" })!.insert).toBe("npm run build");
  });

  it("speaks of macOS on a Mac, and of python3", () => {
    const on = (output: string) => explainError({ output, command: "x", exitCode: 1, shell: "bash", os: "macos" })!;
    expect(on("bash: ./run.sh: Permission denied").what.en).toMatch(/^macOS/);
    expect(on("ModuleNotFoundError: No module named 'flask'").insert).toBe("python3 -m pip install flask");
    expect(on("error: externally-managed-environment").insert).toBe("python3 -m venv .venv");
    expect(on("zsh: command not found: python").insert).toBe("python3");
    expect(on("zsh: command not found: python3x").rule).toBe("command-not-found");
    // Elsewhere nothing changed: the Windows words, and no Mac rule.
    expect(explainError({ output: "Access is denied.", command: "x", exitCode: 1, shell: "cmd" })!.what.en).toMatch(/^Windows/);
    expect(explainError({ output: "bash: python: command not found", command: "python", exitCode: 127, shell: "bash" })!.rule).toBe("command-not-found");
    for (const rule of ERROR_RULES) for (const text of [rule.mac?.what, rule.mac?.fix]) if (text) expect(`${text.en} ${text.fr}`, rule.id).not.toMatch(/Windows|!|—/);
  });

  it("says nothing about a success or an unknown failure", () => {
    expect(explainError({ output: "fatal: not a git repository", command: "git status", exitCode: 0, shell: "bash" })).toBeNull();
    expect(explainError({ output: "something odd happened", command: "x", exitCode: 3, shell: "bash" })).toBeNull();
    expect(explainError({ output: "", command: "", exitCode: null, shell: "cmd" })).toBeNull();
  });

  it("reads through colour codes and stays fast on large or hostile output", () => {
    expect(explainError({ output: "\u001b[31mfatal: not a git repository\u001b[0m", command: "git status", exitCode: 128, shell: "bash" })?.rule).toBe("git-not-a-repository");
    const t0 = Date.now();
    explainError({ output: "a".repeat(500000) + "'".repeat(5000), command: "x", exitCode: 1, shell: "bash" });
    explainError({ output: "File ".repeat(20000), command: "C:\\a b\\c ".repeat(500), exitCode: 1, shell: "cmd" });
    expect(Date.now() - t0).toBeLessThan(2000);
  });
});
