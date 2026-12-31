import { test, after } from "node:test";
import assert from "node:assert/strict";
import { appendFileSync, existsSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { git, open, worker, deactivate } from "./worker-helpers.mjs";
import { validName } from "../src/worker/actions.js";

after(() => deactivate());
const U = { kind: "uncommitted" };

test("an action runs, and reports a failure with git's words", async () => {
  const o = await open(), t = o.target("HEAD~1");
  assert.equal((await o.act("createBranch", t, { name: "한글/branch" })).ok, true);
  assert.equal(git(o.root, "rev-parse", "한글/branch"), t.hash);
  const again = await o.act("createBranch", t, { name: "한글/branch" });
  assert.equal(again.ok, false); assert.match(again.notices[0].body, /already exists/);
});

test("Clean and Reset uncommitted stop when a file changed after the menu opened", async () => {
  const o = await open();
  const see = async () => ({ ...o.ctx(), ...(await o.request("menu.prepare", { root: o.root, target: U })) });
  const before = await see();
  appendFileSync(join(o.root, "README"), "an agent wrote this\n"); // README was modified already: status looks the same
  for (const [id, v] of [["resetUncommitted", { mode: "hard" }], ["clean", {}]]) {
    const r = await o.act(id, U, v, before);
    assert.equal(r.ok, false, id); assert.match(r.notices[0].body, /Files changed since/);
  }
  assert.ok(existsSync(join(o.root, "untracked.txt")));
  assert.equal((await o.act("clean", U, {}, { ...o.ctx() })).ok, false, "no fingerprint, no clean");
  assert.equal((await o.act("resetUncommitted", U, { mode: "hard" }, await see())).ok, true);
  assert.equal((await o.act("clean", U, {}, await see())).ok, true);
  assert.equal(git(o.root, "status", "--porcelain"), "");
});

test("Reset stops when HEAD moved after the menu opened", async () => {
  const o = await open(), c = o.ctx(), t = o.target("HEAD~1");
  git(o.root, "-c", "user.name=T", "-c", "user.email=t@example.com", "commit", "-q", "--allow-empty", "-m", "new");
  const head = git(o.root, "rev-parse", "HEAD"), r = await o.act("reset", t, { mode: "hard" }, c);
  assert.equal(r.ok, false); assert.equal(git(o.root, "rev-parse", "HEAD"), head);
});

test("one action at a time; it finishes, and in its own repository, after the workspace changed", async () => {
  const a = await open(), b = await open();
  const w = worker([{ id: "a", path: a.root }, { id: "b", path: b.root }]);
  for (const x of [a, b]) git(x.root, "update-ref", "-d", "refs/remotes/origin/remote-only");
  // A slow server, without writing a script: macOS holds up every program while it checks a new one.
  git(a.root, "config", "remote.origin.uploadpack", "sleep 1; git-upload-pack");
  const create = () => w.request("action.run", { root: a.root, id: "createBranch", target: a.target("HEAD"), values: { name: "two" }, ctx: a.ctx() });
  const done = w.next("action.done");
  assert.deepEqual(await w.request("fetch.run", { root: a.root }), { started: true });
  w.state.context = { ...w.state.context, workspaceId: "b" };
  const second = await create();
  assert.equal(second.started, false); assert.match(second.reason, /Fetch is still running/);
  assert.equal((await done).ok, true);
  assert.ok(git(a.root, "rev-parse", "origin/remote-only")); assert.equal(git(b.root, "branch", "-r", "--list", "origin/remote-only"), "");
  const third = w.next("action.done");
  assert.deepEqual(await create(), { started: true });
  assert.equal((await third).ok, true);
});

test("no request turns into an option, an unknown action or another repository", async () => {
  const o = await open(), t = o.target("HEAD"), run = (x) => o.request("action.run", { root: o.root, id: "createBranch", target: t, values: { name: "ok" }, ctx: o.ctx(), ...x });
  for (const x of [
    { values: { name: "--force" } }, { values: { name: "a..b" } }, { values: { name: "" } }, { values: {} }, { id: "nope" }, { id: "copyHash" }, { id: "deleteBranch" },
    { target: { ...t, hash: "--hard" } }, { target: { kind: "stash", selector: "--all", hash: t.hash } }, { root: "/" },
    { id: "reset", values: { mode: "keep" } }, { id: "addTag", values: { name: "t", push: true, remote: "--mirror" } }, { ctx: { head: "main", headHash: "HEAD" } },
  ]) await assert.rejects(run(x), { code: "invalid_params" }, JSON.stringify(x));
  assert.equal(o.posts.length, 0);
  for (const n of ["-x", "a b", "a~1", "x.lock", ".x", "a/", "@", "a@{1}", "HEAD", "a\nb"]) assert.equal(validName(n), false, n);
  for (const n of ["feat/한글", "v1.0", "a-b_c", "x@y"]) assert.equal(validName(n), true, n);
});

test("Create Archive writes a new file and never replaces one", async () => {
  const o = await open(), folder = mkdtempSync(join(tmpdir(), "gg arch "));
  const t = { kind: "branch", name: "main", current: true, hash: git(o.root, "rev-parse", "main") };
  assert.equal((await o.act("archive", t, { format: "zip", name: "a b.zip", folder })).ok, true);
  assert.ok(existsSync(join(folder, "a b.zip")));
  await assert.rejects(o.act("archive", t, { format: "zip", name: "a b.zip", folder }), { code: "conflict" });
});

test("a conflict is reported; Drop is offered only where it is safe; a message is copied whole", async () => {
  const o = await open();
  git(o.root, "reset", "-q", "--hard"); git(o.root, "clean", "-qfd");
  const commit = (m, text) => { writeFileSync(join(o.root, "README"), text); git(o.root, "-c", "user.name=T", "-c", "user.email=t@example.com", "commit", "-qam", m); };
  git(o.root, "checkout", "-q", "-b", "side"); commit("side\n\nbody 본문", "side\n");
  const t = o.target("side");
  git(o.root, "checkout", "-q", "main"); commit("mine", "mine\n");
  assert.equal((await o.request("menu.prepare", { root: o.root, target: t })).dropable, false);
  assert.equal((await o.request("menu.prepare", { root: o.root, target: o.target("HEAD") })).dropable, true);
  assert.equal(await o.read(await o.request("message.load", { root: o.root, hash: t.hash })), "side\n\nbody 본문");
  const r = await o.act("cherryPick", t);
  assert.deepEqual(r.notices.map((n) => n.title), ["Cherry Pick failed", "Conflicts"]);
});
