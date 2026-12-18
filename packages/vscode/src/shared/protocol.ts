export type HostTheme = "light" | "dark"

/** What the setup form shows: current server, whether a password is stored, and why it failed. */
export type SetupState = {
  serverUrl: string
  hasPassword: boolean
  error?: string
  /** Set when no OpenCode 2 binary is available: the command to install it, and why it is needed. */
  install?: { command: string; reason: "missing" | "outdated"; version?: string }
  /** The server this window started itself, when it is the one in use. */
  localServer?: string
}

/** Messages the webview page sends to the extension. */
export type HostMessage =
  | { type: "opencode/ready" }
  | { type: "opencode/saveServer"; serverUrl: string; password?: string }
  | { type: "opencode/install" }
  | { type: "opencode/retry" }

/** A file the extension adds to the chat composer, optionally a line range. */
export type ContextAttachment = {
  /** Absolute path on the editor's machine. */
  path: string
  /** 1-based first line, when only part of the file is attached. */
  startLine?: number
  /** 1-based last line. Defaults to `startLine`. */
  endLine?: number
  /** The lines' text, which the chat hands the model: the server may not see this machine's files. */
  text?: string
}

/** Messages the extension sends to the webview page. */
export type PageMessage = { type: "opencode/setup" } & SetupState

/** What the GUI's VS Code plugin reads from the bridge (`rune-plugin/init.js` handles each). */
export type BridgeEvent =
  /** The editor's workspace: the folders links may open in, and where a new chat runs. */
  | { type: "state"; folders: string[]; directory?: string }
  | { type: "editors"; paths: string[]; active?: string }
  | { type: "attach"; attachments: ContextAttachment[]; auto?: boolean }
  | { type: "newSession"; directory?: string }
  | { type: "theme"; theme: HostTheme }

/** What the plugin posts to `/__vscode/notify`: a session that finished, failed or waits for the user. */
export type NotifyRequest = {
  kind: "done" | "error" | "permission" | "question"
  sessionId: string
  title?: string
}

/** What the plugin posts to `/__vscode/open`: a file link the user clicked in the chat. */
export type OpenRequest = {
  path: string
  /** The session's directory on the server, which a relative path is under. */
  root?: string
  /** The workspace-relative folder the link was written in. */
  base?: string
  selection?: { start: number; end: number }
}
