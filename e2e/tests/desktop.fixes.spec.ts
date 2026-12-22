// Faults found in review, each on the packaged app with the real shells. What must happen comes from
// SPEC 6.3 and 7.4: what runs is exactly what was displayed, and no key or output is lost.
import { expect } from "@playwright/test";
import { mkdirSync } from "node:fs";
import path from "node:path";
import { programs } from "./support/shells";
import { blocks, box, cwd, finished, openShell, run, submit, test, text } from "./support/drive";

const WAIT: Record<string, string> = { powershell: "ping -n 4 127.0.0.1", cmd: "ping -n 4 127.0.0.1", gitbash: "sleep 3" };

for (const profile of ["powershell", "cmd", "gitbash"]) {
  test(`${profile}: Up pressed while a command runs does not end up in the next one`, async ({ szp: { page } }) => {
    await openShell(page, profile);
    await run(page, "echo premier");
    const previous = await submit(page, WAIT[profile]!);
    await expect(page.getByTestId("running-line")).toBeVisible();
    // The shell's own history would put the earlier line in front of what the box sends.
    await page.keyboard.press("ArrowUp");
    await finished(page, previous, 30_000);
    const next = await run(page, "echo second");
    expect(next.command).toBe("echo second");
    await expect.poll(() => text(page)).toMatch(/^second\s*$/m);
  });
}

test("cmd: cd /d, pushd and popd move the header", async ({ szp: { page, startFolder } }) => {
  const spaced = path.join(startFolder, "sous dossier é");
  mkdirSync(spaced, { recursive: true });
  const windows = process.env["SystemRoot"] ?? "C:\\Windows";
  await openShell(page, "cmd");
  for (const [command, expected] of [
    ['cd "sous dossier é"', spaced],
    [`cd /d ${windows}`, windows],
    [`pushd "${spaced}"`, spaced],
    ["popd", windows],
  ] as const) {
    await run(page, command);
    await expect.poll(async () => (await cwd(page)).toLowerCase()).toBe(expected.toLowerCase());
    await expect(page.getByTestId("pane-path")).toContainText(path.basename(expected), { ignoreCase: true });
  }
});

test("Git Bash: output goes on after bursts of resizes, with no key pressed", async ({ szp: { app, page } }) => {
  test.setTimeout(240_000);
  await openShell(page, "gitbash");
  const size = (width: number, height: number) => app.evaluate(({ BrowserWindow }, s) => BrowserWindow.getAllWindows()[0]!.setSize(s[0]!, s[1]!), [width, height]);
  for (let turn = 0; turn < 3; turn++) {
    const previous = await submit(page, `node ${programs}/tick.mjs 40 100`);
    await expect.poll(() => text(page), { timeout: 20_000 }).toContain("tick-3-of-40");
    // As a window being dragged does.
    for (let burst = 0; burst < 4; burst++) for (let step = 0; step < 6; step++) await size(1000 + ((burst * 6 + step) % 12) * 36, 600 + step * 40);
    await finished(page, previous, 20_000);
  }
  expect((await blocks(page)).filter((b) => b.state === "ok")).toHaveLength(3);
  await expect(box(page)).toBeVisible();
});
