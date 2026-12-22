// The folder walk in its own thread: the window and the terminals never wait for it.
import { parentPort, workerData } from "node:worker_threads";
import { scanFolders, type ScanRequest } from "./scan";

void scanFolders(workerData as ScanRequest).then(
  (folders) => parentPort?.postMessage(folders),
  () => parentPort?.postMessage([]),
);
