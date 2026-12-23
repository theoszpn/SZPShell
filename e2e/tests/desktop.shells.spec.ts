// SPEC 14.3 on the PACKAGED app, for every shell of this computer. Every command is harmless and
// runs in an invented folder under .tmp/e2e.
import { expect } from "@playwright/test";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { blocks, box, cwd, finished, focusTerminal, longestStall, openShell, run, submit, terminalScreen, terminalState, test, text, watchStalls } from "./support/drive";
import { projectRoot } from "./support/desktop";
import { AZERTY, SHELLS } from "./support/shells";

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const line = (s: string) => new RegExp(`^${escape(s)}\\s*$`, "m");

for (const shell of SHELLS) {
  test.describe(shell.name, () => {
    test("starts, finds its prompt and runs a command from the box", async ({ szp: { page } }) => {
      const id = await openShell(page, shell.id);
      const block = await run(page, shell.print("bonjour depuis la boite"));
      expect(block.command).toBe(shell.print("bonjour depuis la boite"));
      const printed = shell.family === "cmd" ? '"bonjour depuis la boite"' : "bonjour depuis la boite";
      await expect.poll(() => text(page)).toMatch(line(printed));
      expect(id).not.toBe("");
    });

    test("exit codes: success, failure with its number, grey where unknown", async ({ szp: { page } }) => {
      await openShell(page, shell.id);
      const good = await run(page, shell.ok);
      const bad = await run(page, shell.exit7);
      if (shell.family === "cmd") {
        expect([good.state, good.exitCode]).toEqual(["unknown", null]);
        expect([bad.state, bad.exitCode]).toEqual(["unknown", null]);
      } else {
        expect([good.state, good.exitCode]).toEqual(["ok", 0]);
        expect([bad.state, bad.exitCode]).toEqual(["failed", 7]);
        await expect(page.getByText("exit 7")).toBeVisible();
      }
      if (shell.family === "powershell") {
        const missing = await run(page, "Get-Item .\\fichier-absent");
        expect([missing.state, missing.exitCode]).toEqual(["failed", 1]);
        const after = await run(page, "Write-Output again");
        expect([after.state, after.exitCode]).toEqual(["ok", 0]);
      }
    });

    test("accents and AZERTY characters are exact in the command, its echo and its output", async ({ szp: { page } }) => {
      await openShell(page, shell.id);
      const command = shell.print(AZERTY);
      const block = await run(page, command);
      const printed = shell.family === "cmd" ? `"${AZERTY}"` : AZERTY;
      await expect.poll(() => text(page)).toMatch(line(printed));
      expect(block.command, "the block's command").toBe(command);
      expect(await text(page), "the echoed command line").toContain(command);
    });

    test("a folder change through the box shows in the header, and the header path goes back", async ({ szp: { page, startFolder } }) => {
      const child = path.join(startFolder, "sous dossier é");
      mkdirSync(child, { recursive: true });
      await openShell(page, shell.id);
      await run(page, shell.cd("sous dossier é"));
      await expect.poll(async () => (await cwd(page)).toLowerCase()).toBe(child.toLowerCase());
      const header = page.getByTestId("pane-path");
      await expect(header).toContainText("sous dossier é");
      const previous = (await blocks(page)).at(-1)?.id;
      await header.getByRole("button", { name: `Go to ${startFolder}`, exact: true }).click();
      await finished(page, previous);
      await expect.poll(async () => (await cwd(page)).toLowerCase()).toBe(startFolder.toLowerCase());
      await expect(header).not.toContainText("sous dossier é");
      // Written in the terminal like any command (SPEC 7.4).
      expect((await blocks(page)).at(-1)!.command).toMatch(/cd|Set-Location/i);
    });

    if (shell.multi !== null) {
      test("several lines run as written", async ({ szp: { page } }) => {
        await openShell(page, shell.id);
        await box(page).click();
        const lines = shell.multi!.split("\n");
        for (const [i, part] of lines.entries()) {
          if (i > 0) await page.keyboard.press("Shift+Enter");
          await page.keyboard.insertText(part);
        }
        await expect(box(page)).toHaveValue(shell.multi!);
        await page.keyboard.press("Enter");
        await expect.poll(() => text(page), { timeout: 30_000 }).toMatch(line("sum=42"));
        await expect.poll(() => terminalState(page)).toBe("prompt");
        expect((await blocks(page)).map((b) => b.command)).toEqual([shell.multi]);
      });
    }

    test("a line of 1,800 characters runs whole", async ({ szp: { page } }) => {
      await openShell(page, shell.id);
      const command = shell.longLine(1800);
      const block = await run(page, command);
      await expect.poll(() => text(page)).toMatch(shell.longOutput(1800));
      expect(block.command).toBe(command);
    });

    test("Ctrl+C stops a running command and the prompt returns", async ({ szp: { page } }) => {
      await openShell(page, shell.id);
      const previous = await submit(page, shell.wait);
      await expect(page.getByTestId("running-line")).toBeVisible();
      await expect.poll(() => text(page), { timeout: 20_000 }).toMatch(shell.waiting);
      await page.keyboard.press("Control+c");
      const block = await finished(page, previous, 10_000);
      // cmd gives no exit code: its blocks stay grey (SPEC 6.2).
      expect(block.state).toBe(shell.family === "cmd" ? "unknown" : "stopped");
      await expect(box(page)).toBeVisible();
      await run(page, shell.print("encore vivant"));
    });

    test("Ctrl+C pressed the moment the command starts is not lost", async ({ szp: { page } }) => {
      await openShell(page, shell.id);
      const previous = await submit(page, shell.wait);
      // As fast as a person who sees at once that it was the wrong command.
      await page.getByTestId("running-line").waitFor();
      await page.keyboard.press("Control+c");
      await finished(page, previous, 10_000);
    });

    test("a program that asks a question is answered with direct keys", async ({ szp: { page } }) => {
      await openShell(page, shell.id);
      await submit(page, shell.ask[0]!);
      await expect.poll(() => text(page)).toMatch(/name\?:? *$/m);
      await expect(page.getByTestId("running-line")).toBeVisible();
      await expect(box(page)).toHaveCount(0);
      await page.keyboard.type("Zoé");
      await page.keyboard.press("Enter");
      await expect(box(page)).toBeVisible({ timeout: 20_000 });
      await expect(box(page)).toHaveValue("");
      for (const next of shell.ask.slice(1)) await run(page, next);
      await expect.poll(() => text(page)).toMatch(line("got=Zoé"));
    });

    test("after a one-key answer the input box comes back", async ({ szp: { page } }) => {
      await openShell(page, shell.id);
      const previous = await submit(page, shell.oneKey);
      await expect.poll(() => text(page), { timeout: 20_000 }).toMatch(/^ready-for-key/m);
      await page.keyboard.press("y");
      await expect.poll(() => terminalState(page), { timeout: 20_000 }).toBe("prompt");
      await finished(page, previous);
      await expect(box(page)).toBeVisible();
    });

    test("a full-screen program takes the pane, without box or blocks, and returns cleanly", async ({ szp: { page, startFolder } }) => {
      writeFileSync(path.join(startFolder, "lecture.txt"), "PAGE DE LECTURE\n".repeat(5));
      await openShell(page, shell.id);
      await run(page, shell.print("avant le plein ecran"));
      const previous = await submit(page, shell.fullScreen("lecture.txt"));
      await expect.poll(() => terminalState(page), { timeout: 20_000 }).toBe("fullscreen");
      await expect.poll(() => text(page)).toMatch(/PAGE DE LECTURE|ALT SCREEN READY/);
      await expect(box(page)).toHaveCount(0);
      await expect(page.locator("[data-testid=block-mark]:visible")).toHaveCount(0);
      await focusTerminal(page);
      await page.keyboard.press("q");
      await finished(page, previous);
      await expect(box(page)).toBeVisible();
      await expect(box(page)).toHaveValue("");
      expect(await text(page)).toContain("avant le plein ecran");
      expect(await text(page)).not.toContain("ALT SCREEN READY");
      await run(page, shell.print("apres"));
    });

    test("resizing the window during output loses and doubles nothing", async ({ szp: { app, page } }) => {
      await openShell(page, shell.id);
      const previous = await submit(page, shell.ticks(40, 100));
      await expect.poll(() => text(page), { timeout: 20_000 }).toContain("tick-3-of-40");
      const size = (width: number, height: number) => app.evaluate(({ BrowserWindow }, s) => BrowserWindow.getAllWindows()[0]!.setSize(s[0]!, s[1]!), [width, height]);
      for (const [n, width] of [1000, 1300, 1050, 1440].entries()) {
        await size(width, width === 1000 ? 600 : 850);
        await expect.poll(() => text(page), { timeout: 20_000 }).toContain(`tick-${8 + n * 7}-of-40`);
      }
      await finished(page, previous);
      const seen = (await text(page)).split("\n").filter((l) => /^tick-\d+-of-40\s*$/.test(l)).map((l) => l.trim());
      expect(seen).toEqual(Array.from({ length: 40 }, (_, i) => `tick-${i + 1}-of-40`));
    });

    test(`${shell.clear} clears the terminal and leaves a working prompt`, async ({ szp: { page } }) => {
      await openShell(page, shell.id);
      await run(page, shell.print("a effacer"));
      await submit(page, shell.clear);
      await expect.poll(() => text(page)).not.toContain("a effacer");
      await expect(box(page)).toBeVisible();
      await run(page, shell.print("apres effacement"));
      await expect.poll(() => text(page)).toContain("apres effacement");
    });

    test("5 MB of output arrives without freezing the window", async ({ szp: { page } }) => {
      test.setTimeout(300_000);
      await openShell(page, shell.id);
      await watchStalls(page);
      const started = Date.now();
      const previous = await submit(page, shell.flood(5));
      await finished(page, previous, 240_000);
      const stall = await longestStall(page);
      console.log(`${shell.name}: 5 MB in ${((Date.now() - started) / 1000).toFixed(1)} s, longest stall ${stall} ms`);
      await expect.poll(() => text(page)).toContain("FLOOD DONE");
      expect(stall).toBeLessThan(1000);
    });

    test("the first key typed after switching to plain mode is not lost", async ({ szp: { page } }) => {
      test.setTimeout(180_000);
      await openShell(page, shell.id);
      // Switching removes the box, which resizes the terminal. Several tries: a loss is intermittent.
      for (let i = 0; i < 8; i++) {
        await page.keyboard.press("Control+Shift+M");
        await expect(box(page)).toHaveCount(0);
        await focusTerminal(page);
        await page.keyboard.type(`echo cle-${i}`);
        await page.keyboard.press("Enter");
        await expect.poll(() => text(page), { message: `try ${i + 1}: "echo cle-${i}" typed whole`, timeout: 8000 }).toMatch(new RegExp(`^cle-${i}\\s*$`, "m"));
        await page.keyboard.press("Control+Shift+M");
        await expect(box(page)).toBeVisible();
      }
    });

    test("exit ends the terminal, and the pane shows it", async ({ szp: { page } }) => {
      await openShell(page, shell.id);
      await submit(page, "exit");
      await expect.poll(() => terminalState(page), { timeout: 20_000 }).toBe("exited");
      await expect(page.getByTestId("pane-state")).toHaveAttribute("data-state", "exited");
      await expect(page.getByText("The program has ended.")).toBeVisible();
      await expect(box(page)).toHaveCount(0);
      await expect(terminalScreen(page)).toBeVisible();
    });
  });
}

test.describe("PowerShell with other settings", () => {
  test.describe("under the default Restricted policy", () => {
    // Simulated for this app's process only: the machine's policy is never touched.
    test.use({ launch: { env: { PSExecutionPolicyPreference: "Restricted" } } });

    test("markers, exit codes and the box still work", async ({ szp: { page } }) => {
      await openShell(page, "powershell");
      await run(page, "Get-ExecutionPolicy");
      await expect.poll(() => text(page)).toMatch(/^Restricted\s*$/m);
      const bad = await run(page, "cmd /c exit 7");
      expect([bad.state, bad.exitCode]).toEqual(["failed", 7]);
      await run(page, "$a = 1\n$a + 41");
      await expect.poll(() => text(page)).toMatch(/^42\s*$/m);
    });
  });

  test.describe("SZPShell started with PowerShell 7's module folders", () => {
    // What a start from PowerShell 7 hands down: its own PSReadLine comes first, and the Restricted
    // policy refuses that one. Invented here, so that no PowerShell 7 is needed.
    const modules = path.join(projectRoot, ".tmp", "e2e", "ps7", "PowerShell", "7", "Modules");
    test.beforeAll(() => {
      const module = path.join(modules, "PSReadLine", "99.0.0");
      mkdirSync(module, { recursive: true });
      writeFileSync(path.join(module, "PSReadLine.psd1"), "@{ RootModule = 'PSReadLine.psm1'; ModuleVersion = '99.0.0'; FunctionsToExport = @('PSConsoleHostReadLine') }\n");
      writeFileSync(path.join(module, "PSReadLine.psm1"), "function PSConsoleHostReadLine { }\n");
    });
    test.use({ launch: { env: { PSExecutionPolicyPreference: "Restricted", PSModulePath: `${modules};${process.env["PSModulePath"] ?? ""}` } } });

    test("Windows PowerShell does not get them: PSReadLine loads and the box is there", async ({ szp: { page } }) => {
      await openShell(page, "powershell");
      // PowerShell says so at its start when its line editor does not load.
      expect(await text(page)).not.toMatch(/PSReadline/i);
      await run(page, "$env:PSModulePath -split ';'");
      await expect.poll(() => text(page)).toMatch(/WindowsPowerShell\\Modules\s*$/m);
      expect(await text(page)).not.toContain(modules);
    });
  });

  for (const [name, define] of [
    // What conda and venv do: keep the earlier prompt and call it.
    ["a prompt wrapped as conda does", "$function:old = $function:prompt; function global:prompt { \"(base) \" + (& $function:old) }"],
    // A prompt that replaces everything, SZPShell's wrapper included.
    ["a prompt replaced outright", 'function prompt { "CUSTOM> " }'],
  ] as const) {
    test(`${name}: blocks, exit codes and the box keep working`, async ({ szp: { page } }) => {
      await openShell(page, "powershell");
      await submit(page, define);
      await expect.poll(() => text(page), { timeout: 20_000 }).toMatch(name.includes("conda") ? /\(base\) PS / : /CUSTOM> /);
      await expect(box(page)).toBeVisible({ timeout: 15_000 });
      const bad = await run(page, "cmd /c exit 7", 15_000);
      expect([bad.state, bad.exitCode]).toEqual(["failed", 7]);
      const good = await run(page, "Write-Output still-here", 15_000);
      expect([good.state, good.command]).toEqual(["ok", "Write-Output still-here"]);
    });
  }
});

test("Git Bash with a customised prompt keeps blocks, exit codes and the box", async ({ szp: { page } }) => {
  await openShell(page, "gitbash");
  await run(page, "PS1='CUSTOM> '");
  await expect.poll(() => text(page)).toContain("CUSTOM> ");
  const bad = await run(page, "(exit 7)");
  expect([bad.state, bad.exitCode]).toEqual(["failed", 7]);
});

test("a destructive command typed in the box asks first; Cancel runs nothing", async ({ szp: { page, startFolder } }) => {
  await openShell(page, "powershell");
  // The target does not exist, inside the test's own folder, and the question is only ever cancelled.
  const command = "Remove-Item -Recurse -Force .\\dossier-introuvable";
  expect(startFolder).toContain(".tmp");
  await submit(page, command);
  await expect(page.getByTestId("danger-dialog")).toContainText("does not exist");
  await page.getByTestId("dialog-cancel").click();
  await expect(box(page)).toHaveValue(command);
  expect(await blocks(page)).toEqual([]);
});
