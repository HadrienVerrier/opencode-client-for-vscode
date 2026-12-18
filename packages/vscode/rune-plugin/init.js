// The VS Code extension serves this GUI and proxies the OpenCode API from one loopback origin, which also
// answers `/__vscode/*`. The plugin cannot reach the webview (no `window`), so it long-polls that origin
// for what the editor shares and posts back the links it should open.
const plugin = require("@opencode/plugin");
const links = require("./links");

module.exports = plugin.defineWindow((ctx) => {
    const App = ctx.GetService("App");
    const Http = ctx.GetService("Http");
    const Composer = ctx.GetService("Composer");
    const Layout = ctx.GetService("Layout");
    const Theme = ctx.GetService("Theme");
    const Sessions = ctx.GetService("Sessions");
    const Store = ctx.GetService("Store");

    const base = (App.Arg("server") || "").replace(/\/+$/, "");
    if (!base) return;

    const changed = ctx.CreateSignal();
    const state = { live: false, folders: [], editors: [], active: null, directory: null };
    // The card mirroring the editor's selection, replaced by the next selection rather than stacked.
    let selectionCard = null;

    function post(path, json) {
        return Http.FetchAsync({ url: `${base}/__vscode/${path}`, method: "POST", json, timeout: 10 });
    }

    // A whole file is a native `@file` mention: the model reads the file itself. Lines are a file card whose
    // comment carries their text: a mention cannot name lines, and a card without a comment sends the model
    // an empty one.
    function attach(item) {
        if (!Composer.Active()) return null;
        const path = links.relative(item.path, Composer.Directory());
        if (!item.startLine || typeof item.text !== "string") {
            Composer.InsertPill(`file:${path}`, `@${path}`);
            return null;
        }
        return Composer.AttachFile({
            path,
            startLine: item.startLine,
            stopLine: item.endLine || item.startLine,
            comment: links.selectionComment(item.text),
            preview: links.preview(item.text),
            origin: "file",
        });
    }

    // The editor's selection is one card while it lasts: a new selection replaces it, none removes it.
    function follow(item) {
        if (selectionCard) Composer.DetachAttachment(selectionCard);
        selectionCard = item ? attach(item) || null : null;
    }

    function handle(event) {
        if (event.type === "state") {
            state.folders = event.folders || [];
            state.directory = event.directory || null;
        } else if (event.type === "editors") {
            state.editors = event.paths || [];
            state.active = event.active || null;
            changed.Fire();
        } else if (event.type === "attach") {
            const items = event.attachments || [];
            if (event.auto) follow(items[0]);
            else for (const item of items) attach(item);
        } else if (event.type === "newSession") {
            const directory = event.directory || state.directory || Composer.Directory();
            if (directory) Layout.OpenDraft({ directory });
        } else if (event.type === "theme" && event.theme) {
            followTheme(event.theme);
        }
    }

    // The GUI follows the editor's light or dark theme while its scheme is `system` or the one this plugin last
    // set: a scheme the user picked in the GUI's settings wins, as it did before Rune.
    const applied = Store.Value("appliedScheme", "");
    function followTheme(theme) {
        const scheme = Theme.Scheme();
        if (scheme !== "system" && scheme !== applied.Get()) return;
        applied.Set(theme);
        if (scheme !== theme) Theme.SetScheme(theme);
    }

    // The web GUI's own notifications need the browser's permission, which a webview never grants: the
    // editor shows them instead. A session already in a state when first seen is not news.
    const statuses = new Map();
    Sessions.Changed.Connect((session) => {
        if (!state.live || !session || !session.id) return;
        const before = statuses.get(session.id);
        const now = session.status || (session.busy ? "busy" : "idle");
        statuses.set(session.id, now);
        const kind = links.notification(before, now);
        if (kind) task.spawn(() => post("notify", { kind, sessionId: session.id, title: session.title || "" }));
    });

    task.spawn(async () => {
        let seq = 0;
        for (;;) {
            const res = await Http.FetchAsync({ url: `${base}/__vscode/poll?after=${seq}`, timeout: 60 });
            // A plain browser tab has no extension behind it: the GUI keeps every link.
            if (res.status === 404) return;
            if (!res.ok) {
                await task.wait(2);
                continue;
            }
            const body = res.json !== undefined && res.json !== null ? res.json : JSON.parse(res.text);
            seq = body.seq;
            state.live = true;
            for (const event of body.events) handle(event);
        }
    });

    // A webview frame cannot open a browser window: VS Code opens web links.
    ctx.AddLinkHandler({
        id: "web",
        priority: 100,
        match: (link) => state.live && links.isWebLink(link.href),
        open(link) {
            task.spawn(() => post("external", { url: link.href }));
        },
    });

    ctx.AddLinkHandler({
        id: "editor",
        priority: 100,
        match: (link) => state.live && links.isEditorLink(link.href, state.folders),
        open(link) {
            const parsed = links.parse(link.href);
            task.spawn(() =>
                post("open", {
                    path: parsed.path,
                    base: link.base,
                    root: Composer.Active() ? Composer.Directory() : state.directory,
                    selection: parsed.selection,
                }),
            );
        },
    });

    // One click on a file's pill mentions it, as the chips did before Rune; a file the prompt already mentions
    // is not offered. Past `MAX_PILLS`, one `+N` pill lists the rest in a menu.
    Composer.TextChanged.Connect(() => changed.Fire());
    function offered(props) {
        changed.Version();
        const text = Composer.Active() ? Composer.Text() : "";
        return links.unmentioned(links.offered(state.editors, state.active), text, props.directory);
    }
    for (let index = 0; index < links.MAX_PILLS; index++) {
        ctx.AddComposerPill({
            id: `editor-${index}`,
            order: -100 + index,
            show(props) {
                const path = offered(props)[index];
                if (!path) return null;
                const name = links.basename(path);
                return { label: name, icon: `file:${name}`, title: `Add ${links.relative(path, props.directory)} to the prompt` };
            },
            run(props) {
                const path = offered(props)[index];
                if (path) attach({ path });
            },
        });
    }
    ctx.AddComposerPill({
        id: "editor-more",
        order: -100 + links.MAX_PILLS,
        show(props) {
            const rest = offered(props).slice(links.MAX_PILLS);
            if (!rest.length) return null;
            return {
                label: `+${rest.length}`,
                title: "More files open in the editor",
                rows: rest.map((path) => ({
                    id: path,
                    label: links.basename(path),
                    icon: `file:${links.basename(path)}`,
                    detail: links.dirname(path, state.folders),
                    run: () => attach({ path }),
                })),
            };
        },
    });
});
