// S0 only: the packaged app runs the proof host in a utility process and quits.
// Replaced by the real main process in S1.
import { app, utilityProcess } from "electron";
import path from "node:path";

const resources = app.isPackaged ? process.resourcesPath : path.join(__dirname, "..");

app.whenReady().then(() => {
  const child = utilityProcess.fork(path.join(__dirname, "proof-host.cjs"), [], {
    serviceName: "szpshell-proof",
    stdio: "inherit",
    env: {
      ...process.env,
      SZP_NATIVE_DIR: app.isPackaged ? path.join(resources, "app.asar.unpacked") : path.join(__dirname, "..", ".."),
      SZP_INTEGRATION_DIR: path.join(resources, "integration"),
    },
  });
  child.on("exit", (code) => app.exit(code ?? 0));
});
