import { test, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { git, open, worker, deactivate } from "./worker-helpers.mjs";
import { parseLog } from "../src/lib/parse.js";
import { matters } from "../src/worker/watch.js";
import { Texts, PART } from "../src/worker/git.js";

after(() => deactivate());

test("repo.load reads the focused workspace; an unchanged one costs no log", async () => {
  const o = await open(), d = await o.load();
  assert.equal(d.state, "ready"); assert.equal(d.root, o.root); assert.equal(d.head, "main");
  assert.equal(parseLog(await o.read(d.log)).length > 5, true);
  const have = { [d.root]: { graph: d.graphKey, status: d.statusKey } };
  assert.equal((await o.load({ have })).same, true);
  writeFileSync(join(o.root, "new.txt"), "x");
  const s = await o.load({ have });
  assert.equal(s.log, undefined); assert.match(await o.read(s.status), /new\.txt/);
  assert.ok((await o.load({ have, count: 600 })).log, "other options need a new log");
  git(o.root, "branch", "fresh");
  assert.ok((await o.load({ have: { [d.root]: { graph: d.graphKey, status: s.statusKey } } })).log, "a new branch needs a new log");
});

test("which workspace: remote, ambiguous, none, not a repository", async () => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "gg-plain-")));
  const state = async (list, context) => { const w = worker(list); if (context !== undefined) w.state.context = context; return (await w.request("repo.load", { count: 300, branches: null, remotes: true })).state; };
  assert.equal(await state([{ id: "a", path: dir, hostId: "ssh:box" }]), "remote");
  assert.equal(await state([{ id: "a", path: dir, hostId: null }]), "notRepo");
  assert.equal(await state([{ id: "a", path: dir }], null), "none");
  const two = [{ id: "a", path: dir, name: "n" }, { id: "b", path: dir, name: "n" }];
  assert.equal(await state(two, { displayName: "n", branch: "main", terminals: [] }), "ambiguous");
  assert.equal(await state(two, { workspaceId: "b", displayName: "n", branch: "main", terminals: [] }), "notRepo");
});

test("a repository no workspace has open is refused", async () => {
  const a = await open(), b = await open();
  const hash = git(b.root, "rev-parse", "HEAD");
  await assert.rejects(a.request("commit.load", { root: b.root, hash, parent: null }), { code: "invalid_params" });
  await assert.rejects(a.request("commit.load", { root: a.root, hash: "--output=/tmp/x", parent: null }), { code: "invalid_params" });
  assert.ok((await a.request("commit.load", { root: a.root, hash: git(a.root, "rev-parse", "HEAD"), parent: null })).info);
});

test("a linked worktree shows its own HEAD, and a commit there is noticed", async () => {
  const o = await open(), path = join(realpathSync(mkdtempSync(join(tmpdir(), "gg-wt-"))), "linked tree");
  git(o.root, "worktree", "add", "-q", "-b", "linked", path);
  const w = worker([{ id: "main", path: o.root }, { id: "l", path }], { id: "l" });
  const d = await w.request("repo.load", { count: 300, branches: null, remotes: true });
  assert.equal(d.root, path); assert.equal(d.head, "linked");
  await new Promise((r) => setTimeout(r, 400)); // the watcher's own start
  const changed = w.next("repo.changed");
  git(path, "-c", "user.name=T", "-c", "user.email=t@example.com", "commit", "-q", "--allow-empty", "-m", "here");
  assert.equal((await changed).root, path);
});

test("long text comes back whole, in parts", () => {
  const t = new Texts(), text = "가\x1f".repeat(PART);
  const p = t.pack(text);
  assert.equal(p.parts, 2);
  assert.equal(t.read(p.token, 0) + t.read(p.token, 1), text);
  assert.throws(() => t.read(p.token, 0), { code: "invalid_params" });
  assert.ok(JSON.stringify("\x1f".repeat(PART)).length < 1024 * 1024);
});

test("watching ignores objects and node_modules, and takes a lock file for its target", () => {
  for (const f of ["a.txt", ".git/HEAD", ".git/index", ".git/refs/heads/x", ".git/MERGE_HEAD", ".git/refs/heads/x.lock", ".git/worktrees/w/HEAD"]) assert.equal(matters(f), true, f);
  for (const f of [".git/config.lock", ".git/objects/ab/cd", "node_modules/x/y.js", "p/node_modules/z"]) assert.equal(matters(f), false, f);
  assert.equal(matters("worktrees/w/HEAD", true), true); assert.equal(matters("objects/ab/cd", true), false);
});
