// Which repository the focused workspace shows, and reading it.
import { createHash } from "node:crypto";
import { realpath } from "node:fs/promises";
import { resolve } from "node:path";
import { READ, logArgs, refsArgs, stashArgs, statusArgs, commitInfoArgs, commitFilesArgs, commitStatusArgs } from "../lib/git.js";
import { parseRefs } from "../lib/parse.js";
import { git, fail } from "./git.js";

export const HASH = /^[0-9a-f]{40}([0-9a-f]{24})?$/;
const MAX_COUNT = 100000;
const isLocal = (w) => w.hostId == null || w.hostId === "local";
const sha = (...parts) => createHash("sha256").update(parts.join("\0\0")).digest("hex");

/** Throws `invalid_params` unless `value` is a commit hash. */
export function needHash(value) {
  if (typeof value !== "string" || !HASH.test(value)) throw fail("invalid_params", "Not a commit hash");
  return value;
}

export class Repos {
  /** @param {any} orca */
  constructor(orca) {
    this.orca = orca;
    /** Workspace path → its repository's folders, or null when it isn't in one. */
    this.places = new Map();
    /** Roots a local workspace of this Orca is in: the only ones a panel may name. */
    this.known = new Set();
  }

  async workspaces() {
    return (await this.orca.host.call("workspace.list", {})).workspaces;
  }

  /** @returns {Promise<{root:string, gitDir:string, commonDir:string}|null>} */
  async place(path) {
    const cached = this.places.get(path);
    if (cached) return cached;
    const r = await git(path, [...READ, "rev-parse", "--show-toplevel", "--absolute-git-dir", "--git-common-dir"]).catch(() => null);
    if (!r || r.code !== 0) return null; // not cached: `git init` may come later
    const [root, gitDir, common] = r.stdout.split("\n");
    const place = { root, gitDir, commonDir: resolve(await realpath(path), common) };
    this.places.set(path, place);
    this.known.add(root);
    return place;
  }

  /** The focused workspace, as {state, workspace?, place?}. Never guesses between two. */
  async focused() {
    const context = await this.orca.host.call("workspace.readContext", {});
    if (!context) return { state: "none" };
    const list = await this.workspaces();
    let found = list.filter((w) => w.id === context.workspaceId);
    if (!found.length) found = list.filter((w) => w.name === context.displayName && (w.branch ?? "") === (context.branch ?? ""));
    if (!found.length) return { state: "none" };
    if (found.length > 1) return { state: "ambiguous" };
    const [workspace] = found;
    if (!isLocal(workspace)) return { state: "remote", workspace };
    const place = await this.place(workspace.path);
    return place ? { state: "ready", workspace, place } : { state: "notRepo", workspace };
  }

  /** Throws unless `root` is the repository of one of this computer's workspaces. */
  async allow(root) {
    if (typeof root === "string" && !this.known.has(root)) {
      await Promise.all((await this.workspaces()).filter(isLocal).map((w) => this.place(w.path)));
    }
    if (typeof root !== "string" || !this.known.has(root)) throw fail("invalid_params", "That repository is not open in Orca");
    return root;
  }

  /** The local workspace `id`, checked to be in `root`. */
  async workspaceIn(root, id) {
    const w = (await this.workspaces()).find((x) => x.id === id);
    if (!w || !isLocal(w) || (await this.place(w.path))?.root !== root) throw fail("invalid_params", "That workspace is no longer open");
    return w;
  }

  /**
   * Everything the graph draws, as git printed it. What the panel already has is left out:
   * `have.graph` names the refs, HEAD, stashes and options its commits came from, `have.status`
   * its work tree. An edited file then costs one `git status`, not a new log.
   * @param {string} root
   * @param {{count:number, branches:string[]|null, remotes:boolean, have?:{graph?:string, status?:string}}} o
   */
  async read(root, { count, branches, remotes, have }) {
    const n = Math.min(MAX_COUNT, Math.max(1, Math.trunc(Number(count)) || 300));
    const names = Array.isArray(branches) ? branches.filter((b) => typeof b === "string" && /^refs\/(heads|remotes)\/[^\0]+$/.test(b)) : null;
    const run = (args) => git(root, args);
    const [headRef, refs, stash, status, remote] = await Promise.all([
      run([...READ, "rev-parse", "--verify", "-q", "HEAD"]), run(refsArgs()), run(stashArgs()), run(statusArgs()), run([...READ, "remote"]),
    ]);
    if (headRef.code !== 0) return { state: "empty" };
    for (const [r, what] of [[refs, "for-each-ref"], [status, "status"]]) {
      if (r.code !== 0) throw fail("action_failed", `git ${what}: ${(r.stderr || r.stdout).trim()}`);
    }
    const headHash = headRef.stdout.trim();
    const graphKey = sha(root, headHash, refs.stdout, stash.stdout, remote.stdout, JSON.stringify([n, names, Boolean(remotes)]));
    const statusKey = sha(root, status.stdout);
    const base = { state: "ready", graphKey, statusKey, headHash };
    if (have?.graph === graphKey && have?.status === statusKey) return { ...base, same: true };
    const out = { ...base, status: status.stdout };
    if (have?.graph === graphKey) return out;
    const log = await run(logArgs({ branches: names, remotes: Boolean(remotes), count: n }));
    if (log.code !== 0) throw fail("action_failed", `git log: ${(log.stderr || log.stdout).trim()}`);
    return {
      ...out, count: n,
      head: parseRefs(refs.stdout).find((r) => r.current)?.short ?? null,
      log: log.stdout, refs: refs.stdout,
      stash: stash.code === 0 ? stash.stdout : "",
      remotes: remote.code === 0 ? remote.stdout.split("\n").map((s) => s.trim()).filter(Boolean) : [],
    };
  }

  /** One commit's (or stash's) message and files against `parent` (null: a root commit). */
  async commit(root, hash, parent) {
    needHash(hash);
    if (parent !== null) needHash(parent);
    const all = await Promise.all([commitInfoArgs(hash), commitFilesArgs(hash, parent), commitStatusArgs(hash, parent)].map((a) => git(root, a)));
    for (const r of all) if (r.code !== 0) throw fail("action_failed", (r.stderr || r.stdout).trim() || `git exited ${r.code}`);
    return { info: all[0].stdout, numstat: all[1].stdout, names: all[2].stdout };
  }
}
