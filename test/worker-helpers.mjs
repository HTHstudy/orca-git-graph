// The worker over a stand-in for Orca: real git, real files, a scripted workspace list.
import { realpathSync } from "node:fs";
import { dirname } from "node:path";
import { fixture, git, ISOLATED_ENV } from "./helpers.mjs";
import { strict } from "./strict.mjs";
import activate, { deactivate } from "../src/worker/main.js";

Object.assign(process.env, ISOLATED_ENV);
export { fixture, git, deactivate };

/** @param {{id:string, path:string, name?:string, branch?:string, hostId?:string|null}[]} workspaces */
export function worker(workspaces, focus = workspaces[0]) {
  const handlers = new Map(), posts = [], calls = [], waiting = [];
  const list = workspaces.map((w) => ({ kind: "worktree", name: w.id, branch: "main", hostId: "local", ...w }));
  const state = { context: focus && { workspaceId: focus.id, displayName: focus.name ?? focus.id, branch: focus.branch ?? "main", terminals: [] } };
  const orca = {
    log() {},
    commands: { register() {} },
    host: { async call(method, params) {
      strict(params, "params");
      calls.push({ method, params });
      if (method === "workspace.list") return { workspaces: list, truncated: false };
      if (method === "workspace.readContext") return state.context;
      return { opened: true, ran: true };
    } },
    panels: {
      handle(name, fn) { handlers.set(name, fn); return { dispose() {} }; },
      post(event, payload) {
        strict(payload, "payload");
        posts.push({ event, payload });
        for (const w of [...waiting]) if (w.event === event) { waiting.splice(waiting.indexOf(w), 1); w.done(payload); }
      },
    },
  };
  activate(orca);
  const request = async (name, input) => {
    const out = await handlers.get(name)(strict(input ?? null), { signal: new AbortController().signal });
    return JSON.parse(JSON.stringify(strict(out ?? null, "output")));
  };
  const next = (event, ms = 20000) => new Promise((done, reject) => {
    const t = setTimeout(() => reject(new Error(`no ${event}`)), ms);
    t.unref();
    waiting.push({ event, done: (p) => { clearTimeout(t); done(p); } });
  });
  const read = async (t) => {
    if ("text" in t) return t.text;
    let s = "";
    for (let i = 0; i < t.parts; i++) s += await request("text.read", { token: t.token, index: i });
    return s;
  };
  return { request, next, read, posts, calls, state, list };
}

/** A fixture repository open as workspace "w". */
export async function open() {
  const root = realpathSync(await fixture());
  const w = worker([{ id: "w", path: root }]);
  const load = (o = {}) => w.request("repo.load", { count: 300, branches: null, remotes: true, ...o });
  const target = (rev) => ({ kind: "commit", hash: git(root, "rev-parse", rev), parents: git(root, "log", "-1", "--format=%P", rev).split(" ").filter(Boolean), subject: "s" });
  const ctx = () => ({ head: git(root, "branch", "--show-current") || null, headHash: git(root, "rev-parse", "HEAD") });
  /** Run an action to its end: {started, reason} or the action.done event. */
  const act = async (id, t, values = {}, c = ctx()) => {
    const done = w.next("action.done");
    done.catch(() => {});
    const r = await w.request("action.run", { root, id, target: t, values, ctx: c });
    return r.started ? done : r;
  };
  return { ...w, root, dir: dirname(root), load, target, ctx, act };
}
