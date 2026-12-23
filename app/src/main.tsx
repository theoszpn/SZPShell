import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./design/tokens.css";
import "./design/base.css";
import { App } from "./shell/App";
import { CrashBoundary } from "./shell/CrashBoundary";
import { connectClaude } from "./state/claude";
import { connectCompanions } from "./state/companion";
import { useSettings } from "./state/settings";
import { connectDesktop, applyQuickTerminal } from "./state/desktop";
import { connectNotificationClicks, connectNotifications } from "./state/notify";
import { useWorkspaces, watchSnapshot } from "./state/workspaces";
import { showTerminal } from "./views/claude/actions";
import { connectTerminals } from "./terminal/registry";
import { exposeTestHelpers } from "./testHelpers";

connectTerminals();
connectClaude();
connectCompanions();
connectNotifications();
connectNotificationClicks(showTerminal);
connectDesktop();

// Settings and the remembered layout are read before the first paint: no flash, no jumping buttons.
void useSettings
  .getState()
  .load()
  .then(() => useWorkspaces.getState().init())
  .then(() => {
    watchSnapshot();
    exposeTestHelpers();
    void applyQuickTerminal();
    createRoot(document.getElementById("root")!).render(
      <StrictMode>
        <CrashBoundary>
          <App />
        </CrashBoundary>
      </StrictMode>,
    );
  });
