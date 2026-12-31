// The plugin's Node side: what the Graph panel and the Diff tab ask for (`orca.plugin.request`).
import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { tagDetailsArgs } from "../lib/targets.js";
import { git, fail, Texts } from "./git.js";
import { Repos } from "./repo.js";
import { Watcher } from "./watch.js";
import { Actions, validName } from "./actions.js";
import { PanelToggle } from "./openpanel.js";
import { ANCHOR, cleanDiffTarget, inWorkspace, loadDiff, writeAnchor } from "./difftab.js";

/** A panel answers a result at once. Without an answer in this time it is closed, and Orca tells. */
const ANSWER = 1500;

let stop = () => {};

export default function activate(orca) {
  const repos = new Repos(orca), texts = new Texts();
  const untold = new Map();
  const watcher = new Watcher((root) => orca.panels.post("repo.changed", { root }));
  const actions = new Actions({
    started: (e) => orca.panels.post("action.started", e),
    done: (e) => {
      const id = randomUUID();
      untold.set(id, setTimeout(() => {
        untold.delete(id);
        for (const n of e.notices) {
          orca.host.call("notifications.show", { title: n.title, body: n.body }).catch((err) => orca.log(`notification: ${err?.message ?? err}`));
        }
      }, ANSWER));
      orca.panels.post("action.done", { ...e, id });
    },
  });
  stop = () => watcher.stop();
  const on = (name, handler) => orca.panels.handle(name, (input) => handler(input ?? {}));

  const toggle = new PanelToggle(orca);
  orca.commands.register("open", () => toggle.press());
  on("panel.here", () => { toggle.here(); return {}; });

  on("text.read", ({ token, index }) => texts.read(token, index));

  on("repo.load", async ({ count, branches, remotes, have }) => {
    const f = await repos.focused();
    const id = f.workspace?.id ?? null, name = f.workspace?.name ?? null;
    if (f.state !== "ready") return { state: f.state, workspaceId: id, name };
    const { root } = f.place;
    watcher.keep(f.place);
    const data = await repos.read(root, { count, branches, remotes, have: have?.[root] });
    for (const k of ["log", "refs", "stash", "status"]) if (typeof data[k] === "string") data[k] = texts.pack(data[k]);
    return { ...data, root, workspaceId: id, name, busy: actions.busy.get(root) ?? null };
  });

  on("commit.load", async ({ root, hash, parent }) => {
    const c = await repos.commit(await repos.allow(root), hash, parent ?? null);
    return { info: texts.pack(c.info), numstat: texts.pack(c.numstat), names: texts.pack(c.names) };
  });

  on("diff.load", async ({ target }) => {
    const r = await loadDiff(cleanDiffTarget(await repos.allow(target?.root), target));
    return { code: r.code, stdout: texts.pack(r.stdout), stderr: r.stderr.slice(-4000) };
  });

  on("diff.open", async ({ root, workspaceId, target }) => {
    const w = await repos.workspaceIn(await repos.allow(root), workspaceId);
    await writeAnchor(w.path, { version: 1, workspaceId: w.id, target: cleanDiffTarget(root, target) });
    await orca.host.call("editor.open", { workspaceId: w.id, path: ANCHOR });
    return { opened: true };
  });

  on("file.open", async ({ root, workspaceId, path }) => {
    const w = await repos.workspaceIn(await repos.allow(root), workspaceId);
    await orca.host.call("editor.open", { workspaceId: w.id, path: await inWorkspace(w, root, path) });
    return { opened: true };
  });

  on("tag.load", async ({ root, name }) => {
    if (!validName(name)) throw fail("invalid_params", "Not a tag name");
    const r = await git(await repos.allow(root), tagDetailsArgs(name));
    if (r.code !== 0) throw fail("action_failed", r.stderr.trim() || "Tag not found");
    return texts.pack(r.stdout);
  });

  on("menu.prepare", async ({ root, target }) => actions.prepare(await repos.allow(root), target));
  on("message.load", async ({ root, hash }) => texts.pack(await actions.message(await repos.allow(root), hash)));
  on("action.run", async (input) => actions.run(await repos.allow(input.root), input));
  on("action.seen", ({ id }) => { clearTimeout(untold.get(id)); return { seen: untold.delete(id) }; });
  on("fetch.run", async ({ root }) => actions.fetch(await repos.allow(root)));

  on("changes.open", async () => orca.host.call("commands.run", { action: "sidebar.sourceControl.toggle" }));

  // macOS's own folder dialog; null when it was cancelled.
  on("folder.pick", () => new Promise((resolve, reject) => {
    execFile("osascript", ["-e", 'POSIX path of (choose folder with prompt "Create the archive in")'], { timeout: 110000 }, (e, out, err) => {
      if (!e) resolve({ folder: out.trim().replace(/(.)\/$/, "$1") });
      else if (/-128/.test(err)) resolve({ folder: null });
      else reject(fail("action_failed", "Couldn't show the folder dialog; type the folder's path instead"));
    });
  }));
}

export function deactivate() { stop(); }
