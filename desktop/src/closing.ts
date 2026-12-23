// Closing the window while commands run: the interface asks, and only an answer of the user
// ends anything. No answer, an error or a dead page leave the terminals running.
import { BrowserWindow, Menu, Tray, app, dialog, ipcMain, nativeImage } from "electron";
import { existsSync } from "node:fs";
import { CHANNEL } from "./channels";
import type { HostClient } from "./hostClient";
import { MAC } from "./os";

export class Closing {
  private allowed = false;
  private checking = false;
  private asked = false;
  private listeners = 0;
  private tray: Tray | null = null;

  constructor(
    private readonly host: HostClient,
    private readonly icon: string,
    private readonly show: () => void,
    private readonly claude: { nightSessions(): number; releaseAll(): void } = { nightSessions: () => 0, releaseAll: () => undefined },
  ) {
    ipcMain.on(CHANNEL.closeListener, (_event, count) => {
      this.listeners = typeof count === "number" ? count : 0;
    });
    ipcMain.on(CHANNEL.answerClose, (event, choice) => {
      const window = BrowserWindow.fromWebContents(event.sender);
      if (window && this.asked) this.answer(window, choice);
    });
  }

  watch(window: BrowserWindow): void {
    this.allowed = false;
    this.asked = false;
    window.webContents.on("did-start-loading", () => {
      this.listeners = 0;
      this.asked = false;
    });
    window.on("close", (event) => {
      if (this.allowed) return;
      event.preventDefault();
      void this.ask(window);
    });
  }

  private async ask(window: BrowserWindow): Promise<void> {
    if (this.checking) return;
    this.checking = true;
    try {
      // When the host cannot say, the user is asked: something may be running.
      const running = this.host.running
        ? await Promise.race([this.host.request("busy"), new Promise<number>((r) => setTimeout(() => r(-1), 2000))]).catch(() => -1)
        : 0;
      if (window.isDestroyed()) return;
      if (running === 0) return this.finish(window);
      this.asked = true;
      const terminals = Math.max(running, 1);
      if (this.listeners > 0 && !window.webContents.isCrashed()) {
        this.show();
        window.webContents.send(CHANNEL.closeRequest, { terminals, nightSessions: this.claude.nightSessions() });
      } else {
        const french = app.getLocale().startsWith("fr");
        const result = await dialog.showMessageBox(window, {
          type: "question",
          message: french ? "Des commandes sont encore en cours." : "Commands are still running.",
          buttons: french ? ["Annuler", "Les arrêter et fermer"] : ["Cancel", "Stop them and close"],
          defaultId: 0,
          cancelId: 0,
        });
        this.answer(window, result.response === 1 ? "stop" : "cancel");
      }
    } finally {
      this.checking = false;
    }
  }

  private answer(window: BrowserWindow, choice: unknown): void {
    this.asked = false;
    if (choice === "stop") this.finish(window);
    else if (choice === "keep-in-tray" && this.createTray()) window.hide();
  }

  private finish(window: BrowserWindow): void {
    this.allowed = true;
    // Undecided, before anything is ended.
    this.claude.releaseAll();
    window.close();
  }

  /** False without an icon: the window then simply stays open. */
  private createTray(): boolean {
    if (this.tray) return true;
    if (!existsSync(this.icon)) return false;
    const french = app.getLocale().startsWith("fr");
    // The menu bar draws an image at its own size.
    this.tray = new Tray(MAC ? nativeImage.createFromPath(this.icon).resize({ width: 18, height: 18 }) : this.icon);
    this.tray.setToolTip("SZPShell");
    this.tray.setContextMenu(
      Menu.buildFromTemplate([
        { label: french ? "Ouvrir SZPShell" : "Open SZPShell", click: () => this.show() },
        // Quitting asks again, like the window's close button.
        { label: french ? "Quitter" : "Quit", click: () => { this.show(); app.quit(); } },
      ]),
    );
    this.tray.on("click", () => this.show());
    return true;
  }
}
