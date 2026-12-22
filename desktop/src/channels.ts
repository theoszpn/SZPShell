// IPC channel names shared by the preload script and the main process.
export const CHANNEL = {
  info: "szp:system.info",
  /** The window asks for its data port; the answer carries it. */
  portRequest: "szp:port-request",
  port: "szp:port",
  hostGone: "szp:host-gone",
  closeListener: "szp:close-listener",
  closeRequest: "szp:close-request",
  answerClose: "szp:answer-close",
  notificationClick: "szp:notification-click",
  claudeSession: "szp:claude-session",
  claudeEvent: "szp:claude-event",
  claudeLimits: "szp:claude-limits",
  quickTerminal: "szp:quick-terminal",
} as const;
