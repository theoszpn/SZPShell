import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./design/tokens.css";
import "./design/base.css";
import { platform } from "./platform";
import { App } from "./shell/App";
import { CrashBoundary } from "./shell/CrashBoundary";
import { connectClaude } from "./state/claude";
import { useSettings } from "./state/settings";
import { useUi } from "./state/ui";
import { useWorkspaces, watchSnapshot, workspaceOfPane } from "./state/workspaces";
import { connectTerminals } from "./terminal/registry";
import { exposeTestHelpers } from "./testHelpers";

connectTerminals();
connectClaude();

platform.system.onNotificationClick(({ terminalId }) => {
  const { terminalOf, workspaces, select, activate } = useWorkspaces.getState();
  const paneId = Object.keys(terminalOf).find((pane) => terminalOf[pane] === terminalId);
  const workspace = paneId ? workspaceOfPane(workspaces, paneId) : null;
  if (!workspace || !paneId) return;
  useUi.getState().show("terminals");
  select(workspace.id);
  activate(paneId);
});

// Settings and the remembered layout are read before the first paint: no flash, no jumping buttons.
void useSettings
  .getState()
  .load()
  .then(() => useWorkspaces.getState().init())
  .then(() => {
    watchSnapshot();
    exposeTestHelpers();
    createRoot(document.getElementById("root")!).render(
      <StrictMode>
        <CrashBoundary>
          <App />
        </CrashBoundary>
      </StrictMode>,
    );
  });
