// SSH machines and USB boards (SPEC 10.2, 10.3), over the simulated ssh and the board on COM7.
import { expect } from "@playwright/test";
import type { Page } from "@playwright/test";
import { blocks, boxText, newTerminal, openApp, run, terminalIds, terminalText, test, text } from "./support/web";

async function menu(page: Page, row: "new-ssh" | "new-serial"): Promise<void> {
  await page.getByTestId("new-menu").click();
  await page.getByTestId(row).click();
}

async function machine(page: Page, host: string, name = "Mon Pi"): Promise<void> {
  await menu(page, "new-ssh");
  await page.getByTestId("ssh-add").click();
  await page.getByTestId("ssh-name").fill(name);
  await page.getByTestId("ssh-host").fill(host);
  await page.getByTestId("ssh-save").click();
  await expect(page.getByTestId("ssh-item")).toContainText(host);
}

test.describe("SSH", () => {
  test("saved once, connected in one click, a command runs on it", async ({ page }) => {
    await openApp(page);
    await newTerminal(page);
    await menu(page, "new-ssh");
    await expect(page.getByTestId("ssh-dialog")).toContainText("No saved machine");
    await page.keyboard.press("Escape");
    await machine(page, "raspberrypi.local");
    await expect(page.getByTestId("ssh-item")).toContainText("pi@raspberrypi.local");
    await page.getByTestId("ssh-connect").click();
    await expect(page.getByTestId("pane")).toHaveCount(2);
    await run(page, "hostname");
    expect(await text(page)).toContain("raspberrypi");
    await expect(page.getByTestId("connection-help")).toHaveCount(0);
  });

  test("an address that ssh would read as an option cannot be saved", async ({ page }) => {
    await openApp(page);
    await menu(page, "new-ssh");
    await page.getByTestId("ssh-add").click();
    await page.getByTestId("ssh-name").fill("x");
    for (const host of ["-oProxyCommand=calc", "a b", ""]) {
      await page.getByTestId("ssh-host").fill(host);
      await expect(page.getByTestId("ssh-save")).toBeDisabled();
    }
  });

  for (const [host, what, fix] of [
    ["absent.local", /not be found|could not be found|not found/i, /./],
    ["refuse.local", "does not accept SSH connections", "Check that SSH is enabled"],
  ] as const) {
    test(`${host}: the failure is explained`, async ({ page }) => {
      await openApp(page);
      await machine(page, host);
      await page.getByTestId("ssh-connect").click();
      const help = page.getByTestId("connection-help");
      await expect(help).toBeVisible({ timeout: 15_000 });
      await expect(help).toContainText(what);
      await expect(help).toContainText(fix);
    });
  }

  test("changed key: the risk is read before the fix, which is inserted and not run", async ({ page }) => {
    await openApp(page);
    await newTerminal(page);
    await machine(page, "cle.local");
    await page.getByTestId("ssh-connect").click();
    const help = page.getByTestId("connection-help");
    await expect(help).toBeVisible({ timeout: 15_000 });
    const paragraphs = help.locator("p");
    await expect(paragraphs).toHaveCount(3);
    await expect(paragraphs.nth(1)).toContainText(/intercept|impersonat|someone|another machine|reinstall/i);
    await page.getByTestId("pane").first().click();
    await help.getByTestId("insert-fix").click();
    await expect.poll(() => boxText(page)).toBe("ssh-keygen -R cle.local");
    expect(await blocks(page)).toEqual([]);
  });

  test("the key guide shows every command", async ({ page }) => {
    await openApp(page);
    await machine(page, "raspberrypi.local");
    await page.getByTestId("ssh-guide").locator("summary").click();
    for (const command of ["ssh-keygen -t ed25519", "authorized_keys", "ssh pi@raspberrypi.local"]) await expect(page.getByTestId("ssh-guide")).toContainText(command);
  });

  test("deleting a machine asks, and the question can be answered", async ({ page }) => {
    await openApp(page);
    await machine(page, "raspberrypi.local");
    await page.getByRole("button", { name: "Delete Mon Pi" }).click();
    await page.getByTestId("dialog-cancel").click({ timeout: 5000 });
    await expect(page.getByTestId("ssh-item")).toHaveCount(1);
    await page.getByRole("button", { name: "Delete Mon Pi" }).click();
    await page.getByTestId("dialog-confirm").click();
    await expect(page.getByTestId("ssh-item")).toHaveCount(0);
  });
});

test.describe("board on USB", () => {
  async function connect(page: Page): Promise<string> {
    await openApp(page);
    await menu(page, "new-serial");
    await expect(page.getByTestId("serial-port")).toContainText("USB-SERIAL CH340 (COM7)");
    await expect(page.getByTestId("serial-dialog").locator("select")).toHaveValue("115200");
    await page.getByTestId("serial-connect").click();
    await expect(page.getByTestId("serial-bar")).toBeVisible();
    const id = (await terminalIds(page))[0]!;
    await expect.poll(() => terminalText(page, id)).toContain("Garden sensor ready");
    await expect(page.getByTestId("serial-status")).toHaveAttribute("data-state", "connected");
    return id;
  }
  const readings = async (page: Page, id: string) => (await terminalText(page, id)).split("temp=").length - 1;

  test("reads, sends a line, clears and saves", async ({ page }) => {
    const id = await connect(page);
    await expect.poll(() => readings(page, id)).toBeGreaterThan(0);
    await page.getByTestId("serial-line").fill("led on");
    await page.getByTestId("serial-line").press("Enter");
    await expect.poll(() => terminalText(page, id)).toContain("> led on");
    await expect(page.getByTestId("serial-line")).toHaveValue("");
    await page.getByTestId("serial-clear").click();
    await expect.poll(() => terminalText(page, id)).not.toContain("Garden sensor ready");
    const download = page.waitForEvent("download");
    await page.getByTestId("serial-save").click();
    expect((await download).suggestedFilename()).toBe("serial.txt");
  });

  test("time stamps put the time before each line", async ({ page }) => {
    const id = await connect(page);
    await page.getByTestId("serial-stamps").click();
    await expect.poll(() => terminalText(page, id), { timeout: 10_000 }).toMatch(/\d{2}:\d{2}:\d{2}\S*\s+temp=/);
  });

  test("release stops the readings; taking it back reconnects", async ({ page }) => {
    await page.clock.install();
    const id = await connect(page);
    await page.getByTestId("serial-release").click();
    await expect(page.getByTestId("serial-status")).toHaveAttribute("data-state", "released");
    const before = await readings(page, id);
    await page.clock.runFor(5000);
    expect(await readings(page, id)).toBe(before);
    await page.getByTestId("serial-release").click();
    await expect(page.getByTestId("serial-status")).toHaveAttribute("data-state", "reconnecting");
    await expect.poll(async () => { await page.clock.runFor(500); return page.getByTestId("serial-status").getAttribute("data-state"); }).toBe("connected");
    await expect.poll(async () => { await page.clock.runFor(1000); return readings(page, id); }).toBeGreaterThan(before);
  });
});
