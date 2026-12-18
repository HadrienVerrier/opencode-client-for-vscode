// Pure helpers, kept apart from `init.js` so `bun test` can check them outside the GUI.

/** Files offered above the composer, the caret's file first. */
const MAX_OFFERED = 12;
/** Files with a pill of their own; the rest share one `+N` pill. */
const MAX_PILLS = 3;

/**
 * Links VS Code opens instead of the GUI's file tab: a path, never a URL or a custom scheme (`skill://`,
 * `lnx:`), and an absolute one only inside a folder the editor has open.
 */
function isEditorLink(href, folders) {
    // `https:`, `file:` and `skill://` stay with the GUI's own handlers, which resolve them themselves.
    // A colon before a digit is a line number (`words.txt:2-3`), not a scheme.
    if (/^[a-z][a-z0-9+.-]+:(?!\d)/i.test(String(href || "").trim())) return false;
    const path = parse(href).path;
    if (!path) return false;
    if (!/[\\/]/.test(path) && !/\.[a-z0-9]{1,8}$/i.test(path)) return false;
    const absolute = path.startsWith("/") || /^[a-z]:[\\/]/i.test(path);
    return !absolute || folders.some((folder) => inside(path, folder));
}

/** Splits `src/a.ts#L12-L20`, `src/a.ts:12-20` or `src/a.ts:12` into the path and its 1-based lines. */
function parse(href) {
    let path = String(href || "").trim();
    let selection;
    const fragment = /#L(\d+)(?:-L?(\d+))?$/.exec(path);
    const suffix = fragment ? null : /:(\d+)(?:-(\d+))?$/.exec(path);
    const lines = fragment || suffix;
    if (lines) {
        path = path.slice(0, lines.index);
        const start = Number(lines[1]);
        selection = { start, end: lines[2] ? Number(lines[2]) : start };
    } else {
        path = path.replace(/#.*$/, "");
    }
    return { path, selection };
}

/** The editor's files, the active one first, at most `MAX_OFFERED`. */
function offered(paths, active) {
    const rest = paths.filter((path) => path !== active);
    return (active && paths.includes(active) ? [active, ...rest] : rest).slice(0, MAX_OFFERED);
}

function basename(path) {
    return path.replace(/\\/g, "/").replace(/\/+$/, "").split("/").pop() || path;
}

/** The file's folder inside the workspace folder holding it, else its absolute folder. */
function dirname(path, folders) {
    const normal = path.replace(/\\/g, "/");
    const folder = folders.map((item) => item.replace(/\\/g, "/").replace(/\/+$/, "")).find((item) => inside(normal, item));
    const relative = folder ? normal.slice(folder.length + 1) : normal;
    const cut = relative.lastIndexOf("/");
    return cut > 0 ? relative.slice(0, cut) : "";
}

/** Whether `path` sits inside `folder`, on either separator; Windows drives compare case-insensitively. */
function inside(path, folder) {
    const fold = (value) => (/^[a-z]:\//i.test(value) ? value.toLowerCase() : value);
    const subject = fold(path.replace(/\\/g, "/"));
    const parent = fold(folder.replace(/\\/g, "/").replace(/\/+$/, ""));
    return !!parent && (subject === parent || subject.startsWith(`${parent}/`));
}

/** `http(s):` and `mailto:` links: VS Code opens them, a webview frame cannot. */
function isWebLink(href) {
    return /^(https?:\/\/|mailto:)/i.test(String(href || "").trim());
}

/** `path` relative to `directory` when inside it, as the composer names files; else as given. */
function relative(path, directory) {
    const normal = String(path).replace(/\\/g, "/");
    const folder = String(directory || "").replace(/\\/g, "/").replace(/\/+$/, "");
    return folder && inside(normal, folder) && normal.length > folder.length ? normal.slice(folder.length + 1) : path;
}

/** What the model reads on a selection's card: its lines, fenced so their indentation survives. */
function selectionComment(text) {
    const fence = "`".repeat(Math.max(3, ...(String(text).match(/`+/g) || []).map((run) => run.length + 1)));
    return `Selected in the editor:\n${fence}\n${text}\n${fence}`;
}

/** The card's snippet: the first two non-blank lines. */
function preview(text) {
    return String(text).split("\n").filter((line) => line.trim()).slice(0, 2).join("\n");
}

/** Which notification a session's status change deserves, if any. A session seen for the first time gives none. */
function notification(before, now) {
    if (before === undefined || before === now) return null;
    if (now === "waiting-permission") return "permission";
    if (now === "waiting-question") return "question";
    if (now === "error") return "error";
    if (now === "idle" && before === "busy") return "done";
    return null;
}

/** `paths` the composer's `text` does not mention yet (`@src/a.ts`, as `relative` names them). */
function unmentioned(paths, text, directory) {
    const words = new Set(String(text || "").split(/\s+/));
    return paths.filter((path) => !words.has(`@${relative(path, directory)}`));
}

module.exports = { MAX_PILLS, unmentioned, isEditorLink, isWebLink, parse, offered, basename, dirname, inside, relative, selectionComment, preview, notification };
