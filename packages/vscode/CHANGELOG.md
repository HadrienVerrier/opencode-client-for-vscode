# Changelog

## 0.3.0

- The GUI embedded is OpenCode 2.6.4's Rune web app, which replaces the SolidJS GUI upstream removed in 2.6.
  It draws with WebGPU when the webview offers it, and on the CPU otherwise.
- The extension's GUI integration is a built-in Rune plugin: file links open in VS Code, a pill above the
  composer offers the editor's open files, and selections, attached files and new chats reach the GUI through
  a loopback bridge instead of window messages.
- The extension's loopback server now forwards the OpenCode API (HTTP and WebSocket), so the GUI and the server
  are same-origin and remote servers need no CORS entry.
- The GUI follows VS Code's light or dark theme, until a scheme is picked in its own settings.
- An attached selection is a card naming the file and its lines, and the model reads their text; a whole file
  is an `@file` mention.
- Web links open in the browser through VS Code, and a session that finishes, fails or waits for the user
  raises a VS Code notification while its chat is out of sight.
- Upstream code is no longer patched; `patches/` is gone.

## 0.2.5

- The GUI embedded is OpenCode 2.5.1; the status bar's version check follows it.

## 0.2.4

- The GUI embedded is OpenCode 2.5.0; the status bar's version check follows it.
- A file whose stored path repeats the workspace directory (`workspace//home/...`) sends the file the user
  attached instead of failing with `Unable to read attachment`.

## 0.2.3

- The GUI embedded is OpenCode 2.4.3; the status bar's version check follows it.
- The composer lane accepts plugin rows, including above the prompt of a draft before its session exists, and
  plugins can send one attached part.

## 0.2.2

- A server on a newer minor version (2.3.0 with a GUI built for 2.2.7) no longer shows a warning written
  for whoever builds the extension: the mismatch goes to the output log, and only a different major
  version asks the user to update the extension.

## 0.2.1

- A file or line selection shared with the chat stays visible under the sent message as a card naming its lines
  (`Chart.yaml:18-19`), instead of leaving no trace once the composer clears.

## 0.2.0

- Attached line selections reach the model labelled with their file and lines (`Description: path, lines 18-19`),
  instead of an unlabelled snippet under the file name.
- The extension adopts the password the GUI signed in with, so the status bar checks the same server and shows the
  version instead of a sign-in notice.
- The status bar switches server or configures the connection when clicked.
- The sidebar and editor tab paint the editor background while the GUI boots, so it no longer flashes white.

## 0.1.1

- Repository renamed to `opencode-client-for-vscode`; marketplace links updated.

## 0.1.0

First public release. Unofficial community extension, not published or endorsed by the OpenCode team.

- The full OpenCode GUI in the VS Code sidebar, or in an editor tab.
- Editor context: the selection attaches itself, files open in editor tabs become one-click chips, and
  file links open in VS Code at their line range.
- Workspace-aware chats: a multi-root window runs in the common ancestor of its folders, named after
  the workspace; a window with no folder runs in the active file's folder.
- Server password in VS Code Secret Storage, an `OpenCode` output channel, keybindings for reveal, new
  chat and attach selection, and the editor tab restored after a window reload.
- With no server URL set, the extension starts `opencode serve` in the window's folder with a random
  per-process password and stops it when the window closes.
- `OpenCode: Switch Server` picks between the local server and a remote one; `OpenCode: Sign Out of
Server` forgets the remote server's password. Passwords are stored per server origin.
- When no OpenCode 2 CLI is found, an install prompt runs the official installer in a terminal and
  checks again when that terminal closes.
