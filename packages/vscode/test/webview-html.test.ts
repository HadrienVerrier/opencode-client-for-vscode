import { expect, test } from "bun:test"
import { webviewHtml } from "../src/shared/webview-html"

test("locks the page down to one frame origin", () => {
  const html = webviewHtml("http://127.0.0.1:47801", "sidebar")
  expect(html).toContain("default-src 'none'")
  expect(html).toContain("frame-src http: https:")
  expect(html).toContain('frame.src = "http://127.0.0.1:47801"')
})
test("uses a fresh nonce per page", () => {
  const nonce = (html: string) => html.match(/script-src 'nonce-([^']+)'/)![1]
  expect(nonce(webviewHtml("http://a", "sidebar"))).not.toBe(nonce(webviewHtml("http://a", "sidebar")))
})
test("paints the container background behind the frame while the GUI boots", () => {
  expect(webviewHtml("http://a", "sidebar")).toContain("var(--vscode-sideBar-background")
  expect(webviewHtml("http://a", "panel")).toContain("background: var(--vscode-editor-background, var(--vscode-editor-background))")
  expect(webviewHtml("http://a", "sidebar")).toContain('frame.style.opacity = "1"')
})
test("asks the extension whether to show the server form", () => {
  expect(webviewHtml("http://127.0.0.1:47801", "sidebar")).toContain('vscode.postMessage({ type: "opencode/ready" })')
})
test("shows the server form until the extension sends a config", () => {
  const html = webviewHtml("http://127.0.0.1:47801", "sidebar")
  expect(html).toContain('id="setup" hidden')
  expect(html).toContain('type: "opencode/saveServer"')
  expect(html).toContain('data.type === "opencode/setup"')
})
test("escapes the frame url", () => {
  expect(webviewHtml('http://a/"><script>', "sidebar")).not.toContain("<script>")
})
