import { expect, test } from "bun:test"
// @ts-expect-error plain CommonJS for the Rune plugin runtime: no declarations.
import links from "../rune-plugin/links.js"

test("compares folders by segment, not by prefix text", () => {
  expect(links.inside("/srv/app/src/a.ts", "/srv/app")).toBe(true)
  expect(links.inside("/srv/apple/a.ts", "/srv/app")).toBe(false)
  expect(links.inside("/srv/app", "/srv/app/")).toBe(true)
  expect(links.inside("C:\\work\\app\\a.ts", "c:/work/app")).toBe(true)
})

test("claims paths but not URLs, anchors or bare words", () => {
  const folders = ["/opt/project"]

  expect(links.isEditorLink("src/a.ts:12", folders)).toBe(true)
  expect(links.isEditorLink("../a.md#L3-L9", folders)).toBe(true)
  expect(links.isEditorLink("/opt/project/src/a.ts", folders)).toBe(true)
  expect(links.isEditorLink("C:\\work\\a.ts", ["C:/work"])).toBe(true)
  // A file at the root with a line range looks like `scheme:`; the digit after the colon says otherwise.
  expect(links.isEditorLink("words.txt:2-3", folders)).toBe(true)
  expect(links.isEditorLink("README.md:7", folders)).toBe(true)

  expect(links.isEditorLink("https://example.com/a.ts", folders)).toBe(false)
  expect(links.isEditorLink("file:///opt/project/a.ts", folders)).toBe(false)
  expect(links.isEditorLink("skill://review/a.md", folders)).toBe(false)
  expect(links.isEditorLink("#section", folders)).toBe(false)
  expect(links.isEditorLink("test", folders)).toBe(false)
  expect(links.isEditorLink("/etc/hosts", folders)).toBe(false)
})

test("splits the line range off a link", () => {
  expect(links.parse("src/a.ts#L12-L20")).toEqual({ path: "src/a.ts", selection: { start: 12, end: 20 } })
  expect(links.parse("src/a.ts:12-20")).toEqual({ path: "src/a.ts", selection: { start: 12, end: 20 } })
  expect(links.parse("src/a.ts:7")).toEqual({ path: "src/a.ts", selection: { start: 7, end: 7 } })
  expect(links.parse("src/a.ts")).toEqual({ path: "src/a.ts", selection: undefined })
})

test("offers the active file first", () => {
  expect(links.offered(["/a", "/b", "/c"], "/c")).toEqual(["/c", "/a", "/b"])
  expect(links.offered(["/a", "/b"], "/gone")).toEqual(["/a", "/b"])
  expect(links.dirname("/opt/project/src/a.ts", ["/opt/project"])).toBe("src")
  expect(links.basename("C:\\w\\a.ts")).toBe("a.ts")
})

test("web links go to VS Code, files and custom schemes do not", () => {
  expect(links.isWebLink("https://opencode.ai/docs")).toBe(true)
  expect(links.isWebLink("mailto:a@b.c")).toBe(true)
  expect(links.isWebLink("file:///tmp/a.ts")).toBe(false)
  expect(links.isWebLink("src/a.ts:3")).toBe(false)
})

test("a file is named relative to the composer's folder when inside it", () => {
  expect(links.relative("/work/app/src/a.ts", "/work/app")).toBe("src/a.ts")
  expect(links.relative("C:\\work\\app\\a.ts", "C:/work/app/")).toBe("a.ts")
  expect(links.relative("/elsewhere/a.ts", "/work/app")).toBe("/elsewhere/a.ts")
  expect(links.relative("/work/app", "/work/app")).toBe("/work/app")
})

test("a selection's card carries its lines, fenced longer than any backtick run inside", () => {
  expect(links.selectionComment("  a\nb")).toBe("Selected in the editor:\n```\n  a\nb\n```")
  expect(links.selectionComment("x ```` y")).toBe("Selected in the editor:\n`````\nx ```` y\n`````")
  expect(links.preview("\n  a\n\nb\nc")).toBe("  a\nb")
})

test("only news about a session already seen becomes a notification", () => {
  expect(links.notification(undefined, "waiting-permission")).toBe(null)
  expect(links.notification("busy", "idle")).toBe("done")
  expect(links.notification("waiting-question", "idle")).toBe(null)
  expect(links.notification("busy", "waiting-permission")).toBe("permission")
  expect(links.notification("busy", "waiting-question")).toBe("question")
  expect(links.notification("busy", "error")).toBe("error")
  expect(links.notification("error", "error")).toBe(null)
})

test("a file the prompt already mentions is no longer offered", () => {
  const paths = ["/work/app/src/a.ts", "/work/app/b.md", "/other/c.ts"]
  expect(links.unmentioned(paths, "look at @src/a.ts and @/other/c.ts", "/work/app")).toEqual(["/work/app/b.md"])
  expect(links.unmentioned(paths, "@src/a.tsx", "/work/app")).toEqual(paths)
})
