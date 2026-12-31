// Running an action. The panel names it (id, target, values and what it saw when the menu
// opened); the git argv is built here, so a panel can never ask for a command of its own.
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { lstat } from "node:fs/promises";
import { isAbsolute, join } from "node:path";
import { READ, statusArgs } from "../lib/git.js";
import { parseStatus } from "../lib/parse.js";
import { menuFor, dialogFor, planFor, dropChecks, archivePath, messageArgs, copiedText } from "../lib/actions.js";
import { actionLabel, stepTimeout, guardPasses, guardMessage, hasConflicts, outcome } from "../lib/run.js";
import { missingFields } from "../lib/targets.js";
import { git, fail } from "./git.js";
import { HASH } from "./repo.js";

const bad = (message) => fail("invalid_params", message);

/** git's rules for a branch or tag name (check-ref-format), and never something like an option. */
export function validName(s) {
  return typeof s === "string" && s.length > 0 && s.length < 1000 && s !== "@" && s !== "HEAD" && !/^[-/]|\/$|\/\/|\.\.|@\{|\.$|[\x00-\x20\x7f~^:?*[\\]/.test(s)
    && s.split("/").every((p) => !p.startsWith(".") && !p.endsWith(".lock"));
}

const need = (ok, what) => { if (!ok) throw bad(what); };
const hash = (v, what = "Not a commit hash") => { need(typeof v === "string" && HASH.test(v), what); return v; };
const name = (v) => { need(validName(v), `Not a valid name: ${String(v ?? "").slice(0, 80)}`); return v; };
const text = (v) => { const s = String(v ?? ""); need(s.length <= 100000 && !s.includes("\0"), "That text can't be used"); return s; };
const oneOf = (v, list, fallback) => { const x = v ?? fallback; need(list.includes(x), `Unknown choice: ${String(x).slice(0, 40)}`); return x; };

/** A clean copy of a Target: only the fields its kind has, each checked. */
export function cleanTarget(t, remotes) {
  switch (t?.kind) {
    case "commit": need(Array.isArray(t.parents) && t.parents.length < 100, "Not a commit");
      return { kind: "commit", hash: hash(t.hash), parents: t.parents.map((p) => hash(p)), subject: text(t.subject) };
    case "branch": return { kind: "branch", name: name(t.name), current: Boolean(t.current), hash: hash(t.hash) };
    case "remote": need(remotes.includes(t.remote), "Unknown remote"); need(t.name === `${t.remote}/${t.branch}`, "Not a remote branch");
      return { kind: "remote", name: name(t.name), remote: t.remote, branch: name(t.branch), hash: hash(t.hash) };
    case "tag": return { kind: "tag", name: name(t.name), annotated: Boolean(t.annotated), hash: hash(t.hash), object: hash(t.object) };
    case "stash": need(/^stash@\{\d{1,6}\}$/.test(t.selector), "Not a stash");
      return { kind: "stash", selector: t.selector, hash: hash(t.hash) };
    case "uncommitted": return { kind: "uncommitted" };
    default: throw bad("Unknown target");
  }
}

/** A clean copy of the values a dialog sends. */
export function cleanInput(id, t, v, remotes) {
  const out = {};
  for (const k of ["annotated", "push", "checkout", "noCommit", "noFF", "squash", "force", "setUpstream", "includeUntracked", "dirs", "index"]) if (k in v) out[k] = v[k] === true;
  if ("message" in v) out.message = text(v.message);
  if (v.local !== undefined) out.local = name(v.local);
  for (const k of ["localHash", "remoteHash"]) if (v[k]) out[k] = hash(v[k]);
  if (v.parent !== undefined) { need(Number.isInteger(v.parent) && v.parent >= 1 && v.parent <= (t.parents?.length ?? 0), "No such parent"); out.parent = v.parent; }
  if (v.remoteName !== undefined) out.remoteName = oneOf(v.remoteName, remotes);
  if (v.remote !== undefined) out.remote = id === "deleteTag" ? v.remote === true : oneOf(v.remote, remotes);
  if (id === "reset") out.mode = oneOf(v.mode, ["soft", "mixed", "hard"], "mixed");
  if (id === "resetUncommitted") out.mode = oneOf(v.mode, ["mixed", "hard"], "mixed");
  if (id === "archive") {
    out.format = oneOf(v.format, ["zip", "tar"], "zip");
    need(typeof v.folder === "string" && isAbsolute(v.folder) && !v.folder.includes("\0"), "Choose a folder by its full path");
    out.folder = v.folder.replace(/(.)\/+$/, "$1");
    out.name = text(v.name).trim();
    need(!out.name.includes("/"), "The file name can't contain /");
  } else if (v.name !== undefined) out.name = name(v.name);
  return out;
}

/** The work tree right now: git's status, and each changed file's size and time. */
export async function fingerprint(root) {
  const st = await git(root, statusArgs());
  if (st.code !== 0) throw fail("action_failed", st.stderr.trim() || "git status failed");
  const h = createHash("sha256").update(st.stdout);
  for (const e of parseStatus(st.stdout)) {
    const s = await lstat(join(root, e.path)).catch(() => null);
    h.update(`\0${e.path}\0${s ? `${s.size}:${s.mtimeMs}:${s.mode}` : "gone"}`);
  }
  return h.digest("hex");
}

export class Actions {
  /**
   * @param {{done: (e: {root:string, label:string, ok:boolean, notices:any[]}) => void, started: (e: {root:string, label:string}) => void}} on
   */
  constructor(on) { this.on = on; /** root → running label */ this.busy = new Map(); this.running = new Set(); }

  async remotes(root) {
    const r = await git(root, [...READ, "remote"]);
    return r.code === 0 ? r.stdout.split("\n").map((s) => s.trim()).filter(Boolean) : [];
  }

  /** What a menu needs to know at the moment it opens. */
  async prepare(root, target) {
    if (target?.kind === "uncommitted") return { fingerprint: await fingerprint(root) };
    if (target?.kind !== "commit") return {};
    const [blocked, print] = await Promise.all([this.failedGuard(root, dropChecks(hash(target.hash))), fingerprint(root)]);
    return { dropable: blocked === null, fingerprint: print };
  }

  /** The first failed guard's message, or null. */
  async failedGuard(root, guards) {
    for (const g of guards ?? []) {
      if ("fingerprint" in g) {
        if (!g.fingerprint || (await fingerprint(root).catch(() => null)) !== g.fingerprint) return g.message;
        continue;
      }
      const r = await git(root, g.argv).catch(() => null);
      if (!r || !guardPasses(g, r)) return guardMessage(g, r);
    }
    return null;
  }

  /** Checks a request and builds its plan. */
  async plan(root, { id, target, values, ctx }) {
    const remotes = await this.remotes(root);
    const t = cleanTarget(target, remotes);
    const c = {
      head: ctx?.head == null ? null : name(ctx.head), headHash: hash(ctx?.headHash), remotes, on: null, dropable: true,
      fingerprint: typeof ctx?.fingerprint === "string" ? ctx.fingerprint : "", filtered: [],
    };
    const item = menuFor(t, c).find((i) => i !== "sep" && i.id === id);
    if (!item) throw bad("That action isn't available here");
    const v = cleanInput(id, t, values ?? {}, remotes);
    const dialog = dialogFor(id, t, c);
    if (dialog && missingFields(id, dialog, v).length) throw bad("A required field is empty");
    if (id === "archive" && existsSync(archivePath(t, v))) throw fail("conflict", `File exists: ${archivePath(t, v)}`);
    const plan = planFor(id, t, v, c);
    if (!plan.steps) throw bad("That action doesn't run git");
    return { label: actionLabel(item.label), plan };
  }

  /** Start an action. It then runs to its end whatever happens to the panel that asked. */
  async run(root, request) {
    const { label, plan } = await this.plan(root, request);
    return this.start(root, label, plan);
  }

  fetch(root) { return this.start(root, "Fetch", { steps: [["fetch", "--all", "--prune"]] }); }

  start(root, label, plan) {
    const other = this.busy.get(root);
    if (other) return { started: false, reason: `${other} is still running; ${label} was not started.` };
    this.busy.set(root, label);
    this.on.started({ root, label });
    const task = this.execute(root, label, plan)
      .catch((e) => ({ ok: false, notices: [{ title: `${label} failed`, body: String(e?.message ?? e).slice(-400), level: "error" }] }))
      .then((r) => { this.busy.delete(root); this.running.delete(task); this.on.done({ root, label, ...r }); });
    this.running.add(task);
    return { started: true };
  }

  async conflicted(root) {
    const st = await git(root, statusArgs()).catch(() => null);
    return st?.code === 0 && hasConflicts(parseStatus(st.stdout));
  }

  async execute(root, label, plan) {
    const conflictsBefore = await this.conflicted(root);
    // Guards last: nothing may come between them and the first step.
    const blocked = await this.failedGuard(root, plan.guards);
    if (blocked) return { ok: false, notices: [{ title: `${label} not run`, body: blocked, level: "error" }] };
    let failed = null;
    for (const step of plan.steps) {
      const r = await git(root, step, { timeout: stepTimeout(step) }).catch((e) => (e instanceof Error ? e : new Error(String(e))));
      if (r instanceof Error || r.code !== 0) { failed = r; break; }
    }
    return { ok: !failed, notices: outcome(label, { failed, conflicts: await this.conflicted(root), conflictsBefore }) };
  }

  /** A commit's or stash's full message, to copy. */
  async message(root, h) {
    const r = await git(root, messageArgs(hash(h)), { timeout: 10000 });
    if (r.code !== 0) throw fail("action_failed", (r.stderr || r.stdout).trim() || `git exited ${r.code}`);
    return copiedText(r.stdout);
  }
}
