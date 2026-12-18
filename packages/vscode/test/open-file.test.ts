import { expect, test } from "bun:test"
import { openCandidates, suffixPattern } from "../src/shared/open-file"

test("tries a relative path in every workspace folder", () => {
  const folders = ["/srv/app", "/srv/other"]

  expect(openCandidates({ root: "/srv/app", path: "src/a.ts" }, folders)).toEqual([
    { folder: 0, relative: "src/a.ts" },
    { folder: 1, relative: "src/a.ts" },
  ])
})

test("maps a session inside a subdirectory of the open folder", () => {
  // The reported bug: the server session sits in `pilot`, the editor has the repository root open.
  expect(
    openCandidates(
      { root: "/home/me/work/studio/charts/pilot", path: "/home/me/work/studio/charts/pilot/mdb/mdb.yaml" },
      ["/home/me/work/studio"],
    ),
  ).toEqual([
    { folder: 0, relative: "charts/pilot/mdb/mdb.yaml" },
    { folder: 0, relative: "mdb/mdb.yaml" },
    { absolute: "/home/me/work/studio/charts/pilot/mdb/mdb.yaml" },
  ])
})

test("keeps an absolute path the session root does not contain", () => {
  expect(openCandidates({ root: "/srv/app", path: "/etc/hosts" }, ["/srv"])).toEqual([{ absolute: "/etc/hosts" }])
})

test("normalizes backslashes and a trailing separator", () => {
  expect(openCandidates({ root: "C:\\work\\app\\", path: "C:\\work\\app\\src\\a.ts" }, ["C:\\work"])).toEqual([
    { folder: 0, relative: "app/src/a.ts" },
    { folder: 0, relative: "src/a.ts" },
    { absolute: "C:/work/app/src/a.ts" },
  ])
})

test("searches by suffix when a link names only the tail of a file", () => {
  // `config/application.php` written from `core/`: exact paths miss, the editor's index finds it.
  expect(suffixPattern({ root: "/srv/app", path: "config/application.php" })).toBe("**/config/application.php")
  expect(suffixPattern({ root: "/srv/app", path: "/srv/app/core/config/application.php" })).toBe(
    "**/core/config/application.php",
  )
  expect(suffixPattern({ root: "/srv/app", path: "/etc/hosts" })).toBeUndefined()
  expect(suffixPattern({ root: "/srv/app", path: "a[1]*.ts" })).toBe("**/a\\[1\\]\\*.ts")
})
