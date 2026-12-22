// The input box (SPEC 6.3 and 6.6) and the keys of an AZERTY keyboard (SPEC 7.5). Expected values
// are what the user typed: a lost or doubled key is a critical bug.
import { expect } from "@playwright/test";
import type { CDPSession, Page } from "@playwright/test";
import { activePane, blocks, box, boxText, focusTerminal, newTerminal, openApp, run, terminalState, test, text } from "./support/web";

const ALTGR = ["@", "#", "{", "}", "[", "]", "|", "\\", "~", "€"];

async function start(page: Page, profile = "powershell"): Promise<void> {
  await openApp(page);
  await newTerminal(page, profile);
}

/** AltGr as Windows reports it: Ctrl+Alt held, with the character the layout gives. */
async function altGr(cdp: CDPSession, character: string): Promise<void> {
  const modifiers = 1 | 2;
  await cdp.send("Input.dispatchKeyEvent", { type: "keyDown", key: character, text: character, modifiers });
  await cdp.send("Input.dispatchKeyEvent", { type: "keyUp", key: character, modifiers });
}

/** A dead key then a letter, as an input method composes them. */
async function compose(cdp: CDPSession, dead: string, composed: string): Promise<void> {
  await cdp.send("Input.dispatchKeyEvent", { type: "keyDown", key: "Dead", windowsVirtualKeyCode: 221 });
  await cdp.send("Input.dispatchKeyEvent", { type: "keyUp", key: "Dead", windowsVirtualKeyCode: 221 });
  await cdp.send("Input.imeSetComposition", { text: dead, selectionStart: 1, selectionEnd: 1 });
  await cdp.send("Input.insertText", { text: composed });
}

/** A dead key then a letter as Windows sends them on an AZERTY keyboard: the letter has its own keydown. */
async function deadKey(cdp: CDPSession, composed: string, letterCode: number): Promise<void> {
  await cdp.send("Input.dispatchKeyEvent", { type: "keyDown", key: "Dead", windowsVirtualKeyCode: 221 });
  await cdp.send("Input.dispatchKeyEvent", { type: "keyUp", key: "Dead", windowsVirtualKeyCode: 221 });
  await cdp.send("Input.dispatchKeyEvent", { type: "keyDown", key: composed, text: composed, windowsVirtualKeyCode: letterCode });
  await cdp.send("Input.dispatchKeyEvent", { type: "keyUp", key: composed, windowsVirtualKeyCode: letterCode });
}

test.describe("when it is shown", () => {
  test("only at the prompt: a running command shows its time and Stop instead", async ({ page }) => {
    await start(page);
    await run(page, "sleep 60", { wait: false });
    await expect(page.getByTestId("running-line")).toBeVisible();
    await expect(box(page)).toHaveCount(0);
    await page.getByTestId("stop").click();
    await expect(box(page)).toBeVisible();
    await expect(page.getByTestId("running-line")).toHaveCount(0);
    expect((await blocks(page)).at(-1)?.state).toBe("stopped");
  });

  test("a program that asks gets the keys directly", async ({ page }) => {
    await start(page);
    await run(page, "ask", { wait: false });
    await expect.poll(() => text(page)).toContain("Continue? [y/N]");
    await expect(box(page)).toHaveCount(0);
    await page.keyboard.press("y");
    await expect(box(page)).toBeVisible();
    await expect(box(page)).toHaveValue("");
    expect((await blocks(page)).at(-1)).toMatchObject({ command: "ask", state: "ok" });
  });

  test("a full-screen program hides the box and the blocks, and returns cleanly", async ({ page }) => {
    await start(page);
    await run(page, "echo avant-plein-ecran");
    await run(page, "full", { wait: false });
    await expect.poll(() => terminalState(page)).toBe("fullscreen");
    await expect(box(page)).toHaveCount(0);
    await expect(page.locator("[data-testid=block-mark]:visible")).toHaveCount(0);
    await expect(page.getByTestId("block-toolbar")).toHaveCount(0);
    await expect.poll(() => text(page)).toContain("simulated full-screen program");
    await page.keyboard.press("q");
    await expect(box(page)).toBeVisible();
    await expect(box(page)).toHaveValue("");
    await expect.poll(() => text(page)).toContain("avant-plein-ecran");
    expect((await blocks(page)).map((b) => b.command)).toEqual(["echo avant-plein-ecran", "full"]);
    await expect(page.getByTestId("block-mark").first()).toBeAttached();
  });
});

test.describe("what runs is what was typed", () => {
  const COMMANDS: Record<string, string> = {
    accents: "echo été à côté, Noël, où ça ? çÀÉÈÙ âêîôû ëïü œ €",
    quotes: `echo "il dit 'oui'" 'puis "non"' \`guillemets\``,
    symbols: "echo @ # { } [ ] | \\ ~ € $HOME %PATH% & ; < > ^ ¨",
    long: `echo ${"abcdefghi ".repeat(180)}fin`,
  };
  for (const [name, command] of Object.entries(COMMANDS)) {
    test(name, async ({ page }) => {
      await start(page);
      await box(page).click();
      await page.keyboard.insertText(command);
      await expect(box(page)).toHaveValue(command);
      await page.keyboard.press("Enter");
      await expect.poll(async () => (await blocks(page)).at(-1)?.state).toBe("ok");
      expect((await blocks(page)).at(-1)!.command).toBe(command);
      expect(await text(page)).toContain(command);
    });
  }

  test("Shift+Enter adds a line, Enter runs all of them", async ({ page }) => {
    await start(page);
    await box(page).click();
    await page.keyboard.type("echo premier");
    await page.keyboard.press("Shift+Enter");
    await page.keyboard.type("echo second");
    await expect(box(page)).toHaveValue("echo premier\necho second");
    expect(await blocks(page)).toEqual([]);
    await page.keyboard.press("Enter");
    await expect.poll(async () => (await blocks(page)).at(-1)?.state).not.toBe(undefined);
    expect((await blocks(page)).map((b) => b.command)).toEqual(["echo premier\necho second"]);
  });
});

test.describe("history, parts and completion", () => {
  test("ArrowUp walks back, ArrowDown returns to what was being typed", async ({ page }) => {
    await start(page);
    await run(page, "echo un");
    await run(page, "echo deux");
    await box(page).click();
    await page.keyboard.type("ech");
    await page.keyboard.press("ArrowUp");
    await expect(box(page)).toHaveValue("echo deux");
    await page.keyboard.press("ArrowUp");
    await expect(box(page)).toHaveValue("echo un");
    await page.keyboard.press("ArrowDown");
    await expect(box(page)).toHaveValue("echo deux");
    await page.keyboard.press("ArrowDown");
    await expect(box(page)).toHaveValue("ech");
  });

  test("Ctrl+R filters the history; Enter puts the command in the box without running it", async ({ page }) => {
    await start(page);
    await run(page, "echo pommes");
    await run(page, "echo poires");
    await box(page).click();
    await page.keyboard.press("Control+r");
    await expect(page.getByTestId("history-search")).toBeVisible();
    await page.keyboard.type("pomm");
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("history-search")).toHaveCount(0);
    await expect(box(page)).toHaveValue("echo pommes");
    await expect(box(page)).toBeFocused();
    expect((await blocks(page)).length).toBe(2);
    await page.keyboard.press("Control+r");
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("history-search")).toHaveCount(0);
    await expect(box(page)).toBeFocused();
  });

  test("Tab goes from one <part> to the next, and typing replaces it", async ({ page }) => {
    await start(page);
    await box(page).fill("git commit -m <message> <fichier>");
    await box(page).press("Home");
    const selected = () => box(page).evaluate((e: HTMLTextAreaElement) => e.value.slice(e.selectionStart, e.selectionEnd));
    await page.keyboard.press("Tab");
    expect(await selected()).toBe("<message>");
    await page.keyboard.press("Tab");
    expect(await selected()).toBe("<fichier>");
    await page.keyboard.type("notes.txt");
    await expect(box(page)).toHaveValue("git commit -m <message> notes.txt");
    await expect(box(page)).toBeFocused();
  });

  test("grey completion: Esc dismisses it, Tab and ArrowRight accept it", async ({ page }) => {
    await start(page);
    await run(page, "echo completion-attendue");
    const layer = page.getByTestId("box-colours");
    await box(page).click();
    await page.keyboard.type("echo comp");
    await expect(layer).toContainText("echo completion-attendue");
    await expect(box(page)).toHaveValue("echo comp");
    await page.keyboard.press("Escape");
    await expect(layer).not.toContainText("completion-attendue");
    await expect(box(page)).toHaveValue("echo comp");
    await page.keyboard.type("l");
    await expect(layer).toContainText("echo completion-attendue");
    await page.keyboard.press("Tab");
    await expect(box(page)).toHaveValue("echo completion-attendue");
    await box(page).fill("");
    await page.keyboard.type("echo c");
    await page.keyboard.press("ArrowRight");
    await expect(box(page)).toHaveValue("echo completion-attendue");
    expect((await blocks(page)).length).toBe(1);
  });
});

test.describe("keys are neither lost nor doubled", () => {
  test("typing while the terminal has the focus goes to the box, once", async ({ page }) => {
    await start(page);
    await focusTerminal(page);
    await page.keyboard.type("echo sans rien perdre ni doubler 0123456789");
    await expect(box(page)).toHaveValue("echo sans rien perdre ni doubler 0123456789");
    await expect(box(page)).toBeFocused();
    expect(await boxText(page)).toBe("echo sans rien perdre ni doubler 0123456789");
  });

  for (const where of ["box", "terminal"] as const) {
    test(`AltGr characters typed in the ${where}`, async ({ page }) => {
      await start(page);
      const cdp = await page.context().newCDPSession(page);
      for (const character of ALTGR) {
        if (where === "terminal") await focusTerminal(page);
        await altGr(cdp, character);
      }
      await expect(box(page)).toHaveValue(ALTGR.join(""));
    });

    test(`composed dead keys typed in the ${where}`, async ({ page }) => {
      await start(page);
      const cdp = await page.context().newCDPSession(page);
      for (const [dead, composed] of [["^", "ê"], ["¨", "ö"]] as const) {
        if (where === "terminal") await focusTerminal(page);
        await compose(cdp, dead, composed);
      }
      await expect(box(page)).toHaveValue("êö");
    });
  }

  for (const where of ["box", "terminal"] as const) {
    test(`Windows dead keys typed in the ${where}, then Enter`, async ({ page }) => {
      await start(page);
      const cdp = await page.context().newCDPSession(page);
      await page.keyboard.type("echo ");
      for (const [composed, code] of [["ê", 69], ["ö", 79]] as const) {
        if (where === "terminal") await focusTerminal(page);
        await deadKey(cdp, composed, code);
      }
      await expect(box(page)).toHaveValue("echo êö");
      await page.keyboard.press("Enter");
      await expect.poll(() => text(page)).toMatch(/^êö$/m);
    });
  }

  test("AltGr and dead keys reach the program in plain mode", async ({ page }) => {
    await start(page);
    await page.keyboard.press("Control+Shift+M");
    await expect(box(page)).toHaveCount(0);
    await focusTerminal(page);
    const cdp = await page.context().newCDPSession(page);
    await page.keyboard.type("echo ");
    for (const character of ALTGR) await altGr(cdp, character);
    await deadKey(cdp, "ê", 69);
    await deadKey(cdp, "ö", 79);
    await page.keyboard.press("Enter");
    await expect.poll(() => text(page)).toContain(`\n${ALTGR.join("")}êö\n`);
  });

  test("AltGr reaches a full-screen program without triggering an app shortcut", async ({ page }) => {
    await start(page);
    await run(page, "full", { wait: false });
    await expect.poll(() => terminalState(page)).toBe("fullscreen");
    const cdp = await page.context().newCDPSession(page);
    for (const character of ALTGR) await altGr(cdp, character);
    await expect(page.getByTestId("pane")).toHaveCount(1);
    await page.keyboard.press("q");
    await expect(box(page)).toBeVisible();
  });

  test("no app shortcut uses Ctrl+Alt", async ({ page }) => {
    await start(page);
    await page.getByTestId("rail-help").click();
    const help = await page.getByTestId("view-help").innerText();
    expect(help).toContain("Ctrl+Shift+T");
    expect(help).not.toMatch(/Ctrl\+(Shift\+)?Alt|Alt\+Ctrl/);
    await page.getByTestId("rail-terminals").click();
    for (const chord of ["t", "n", "w", "d", "e", "m", "b", "k", "o"]) await page.keyboard.press(`Control+Alt+${chord}`);
    await expect(page.getByTestId("pane")).toHaveCount(1);
    await expect(page.getByTestId("rail")).toBeVisible();
    await expect(page.getByTestId("panel-commands")).toHaveCount(0);
    await expect(box(page)).toBeVisible();
  });
});

test.describe("copy, interrupt and paste", () => {
  test.use({ permissions: ["clipboard-read", "clipboard-write"] });
  const clipboard = (page: Page) => page.evaluate(() => navigator.clipboard.readText());
  const setClipboard = (page: Page, value: string) => page.evaluate((v) => navigator.clipboard.writeText(v), value);

  test("Ctrl+C copies what is selected in the terminal", async ({ page }) => {
    await start(page);
    await run(page, "echo texte-a-copier");
    await setClipboard(page, "rien");
    const area = (await activePane(page).locator(".xterm-screen").boundingBox())!;
    await page.mouse.move(area.x + 1, area.y + 4);
    await page.mouse.down();
    await page.mouse.move(area.x + area.width - 30, area.y + 80, { steps: 5 });
    await page.mouse.up();
    await page.keyboard.press("Control+c");
    await expect.poll(() => clipboard(page)).toContain("texte-a-copier");
  });

  test("Ctrl+C without a selection interrupts the running command", async ({ page }) => {
    await start(page);
    await run(page, "sleep 60", { wait: false });
    await expect(page.getByTestId("running-line")).toBeVisible();
    await page.keyboard.press("Control+c");
    await expect(box(page)).toBeVisible();
    expect((await blocks(page)).at(-1)?.state).toBe("stopped");
  });

  test("pasting removes control characters and runs nothing", async ({ page }) => {
    await start(page);
    await box(page).click();
    await setClipboard(page, "echo a\u001b[31mb\u0007c\u0003d");
    await page.keyboard.press("Control+v");
    await expect(box(page)).toHaveValue("echo a[31mbcd");
    expect(await blocks(page)).toEqual([]);
  });

  test("several pasted lines stay in the box until Enter", async ({ page }) => {
    await start(page);
    await box(page).click();
    await setClipboard(page, "echo un\necho deux\n");
    await page.keyboard.press("Control+v");
    await expect(box(page)).toHaveValue("echo un\necho deux");
    expect(await blocks(page)).toEqual([]);
  });

  test("several lines pasted in plain mode ask first", async ({ page }) => {
    await start(page);
    await page.keyboard.press("Control+Shift+M");
    await expect(box(page)).toHaveCount(0);
    await focusTerminal(page);
    await setClipboard(page, "echo un\necho deux");
    await page.keyboard.press("Control+v");
    await expect(page.getByRole("alertdialog")).toContainText("2");
    await page.getByTestId("dialog-cancel").click();
    await expect(page.getByRole("alertdialog")).toHaveCount(0);
    expect(await text(page)).not.toContain("echo un");
    await focusTerminal(page);
    await page.keyboard.press("Control+v");
    await page.getByTestId("dialog-confirm").click();
    await expect.poll(() => text(page)).toContain("echo un");
  });

  test("cmd has one line: pasted lines ask, and are joined", async ({ page }) => {
    await start(page, "cmd");
    await box(page).click();
    await page.keyboard.press("Shift+Enter");
    await expect(box(page)).toHaveValue("");
    await setClipboard(page, "echo 1\necho 2");
    await page.keyboard.press("Control+v");
    await page.getByTestId("dialog-confirm").click();
    await expect(box(page)).toHaveValue("echo 1 & echo 2");
    expect(await blocks(page)).toEqual([]);
  });
});
