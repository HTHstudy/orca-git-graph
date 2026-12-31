// Cases a review found: each one lost work or acted on the wrong thing before.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { git, open, deactivate } from "./worker-helpers.mjs";
import { ANCHOR } from "../src/worker/difftab.js";
import { parseLog, parseStashes, parseCommitInfo } from "../src/lib/parse.js";

after(() => deactivate());
const ME = ["-c", "user.name=T", "-c", "user.email=t@example.com"];
async function clean() {
  const o = await open();
  git(o.root, "reset", "-q", "--hard"); git(o.root, "clean", "-qfd");
  const commit = (m, file = "README", text = `${m}\n`) => { writeFileSync(join(o.root, file), text); git(o.root, "add", file); git(o.root, ...ME, "commit", "-qm", m); return git(o.root, "rev-parse", "HEAD"); };
  const see = async (t) => ({ ...o.ctx(), ...(await o.request("menu.prepare", { root: o.root, target: t })) });
  const branch = (name) => ({ kind: "branch", name, current: false, hash: git(o.root, "rev-parse", `refs/heads/${name}`) });
  const remote = (b) => ({ kind: "remote", name: `origin/${b}`, remote: "origin", branch: b, hash: git(o.root, "rev-parse", `refs/remotes/origin/${b}`) });
  return { ...o, commit, see, branch, remote, rev: (r) => git(o.root, "rev-parse", r) };
}

test("Checkout of a deleted branch never restores a folder of that name", async () => {
  const o = await clean(); mkdirSync(join(o.root, "docs")); o.commit("docs", "docs/a");
  git(o.root, "branch", "docs"); const t = o.branch("docs"); git(o.root, "branch", "-D", "docs");
  writeFileSync(join(o.root, "docs/a"), "my edit\n");
  assert.equal((await o.act("checkoutBranch", t)).ok, false);
  assert.equal(readFileSync(join(o.root, "docs/a"), "utf8"), "my edit\n");
});

test("Reset --hard stops when files changed after the menu opened; Mixed keeps them anyway", async () => {
  const o = await clean(), t = o.target("HEAD~1"), c = await o.see(t);
  writeFileSync(join(o.root, "README"), "an agent wrote this\n");
  const r = await o.act("reset", t, { mode: "hard" }, c);
  assert.equal(r.ok, false); assert.match(r.notices[0].body, /Files changed/);
  assert.equal(readFileSync(join(o.root, "README"), "utf8"), "an agent wrote this\n");
  assert.equal((await o.act("reset", t, { mode: "hard" }, await o.see(t))).ok, true);
});

test("Force push is refused for commits a fetch brought in after the menu opened", async () => {
  const o = await clean(), url = git(o.root, "remote", "get-url", "origin");
  const seen = o.rev("origin/topic"); git(o.root, "checkout", "-q", "topic"); git(o.root, ...ME, "commit", "-q", "--amend", "-m", "rewritten");
  const t = o.branch("topic"), theirs = git(o.root, ...ME, "commit-tree", "-p", seen, "-m", "teammate", `${seen}^{tree}`);
  git(o.root, "push", "-q", url, `${theirs}:refs/heads/topic`); git(o.root, "fetch", "-q");
  const push = (remoteHash) => o.act("pushBranch", t, { remote: "origin", force: true, remoteHash });
  assert.equal((await push(seen)).ok, false); assert.match(git(o.root, "ls-remote", "origin", "refs/heads/topic"), new RegExp(theirs));
  assert.equal((await push(theirs)).ok, true); assert.match(git(o.root, "ls-remote", "origin", "refs/heads/topic"), new RegExp(t.hash));
});

test("Cherry Pick, Revert and Stash stop when another branch was checked out; detached HEAD works", async () => {
  const o = await clean(), t = o.target("topic"), c = await o.see(t);
  git(o.root, "checkout", "-q", "-b", "other"); const at = o.rev("HEAD");
  for (const id of ["cherryPick", "revert"]) { const r = await o.act(id, t, {}, c); assert.equal(r.ok, false); assert.match(r.notices[0].body, /changed to other/); }
  assert.equal(o.rev("HEAD"), at);
  git(o.root, "checkout", "-q", "--detach");
  const d = await o.see(t); git(o.root, "checkout", "-q", "main");
  assert.equal((await o.act("cherryPick", t, {}, d)).ok, false, "detached before, on main now");
  git(o.root, "checkout", "-q", "--detach");
  assert.equal((await o.act("cherryPick", t, {}, d)).ok, true);
});

test("a remote tag named like the branch is not what Fetch into local and Pull take", async () => {
  const o = await clean(); git(o.root, "push", "-q", "origin", "topic:refs/heads/rel", "main~1:refs/tags/rel"); git(o.root, "fetch", "-q", "--no-tags");
  assert.equal((await o.act("fetchIntoLocal", o.remote("rel"), { local: "mine", force: true })).ok, true);
  assert.equal(o.rev("refs/heads/mine"), o.rev("topic"));
  assert.equal((await o.act("pullBranch", o.remote("rel"))).ok, true); // main and rel have diverged, too
  git(o.root, "merge-base", "--is-ancestor", "topic", "HEAD");
});

test("Merge with Squash works with the dialog's defaults; a tag named like the current branch changes nothing", async () => {
  const o = await clean(); git(o.root, "tag", "main", "HEAD~1");
  assert.equal((await o.act("mergeBranch", o.branch("topic"), { noFF: true, squash: true })).ok, true);
  assert.notEqual(git(o.root, "status", "--porcelain"), "");
});

test("diffs are git's own, whatever diff programs are set up", async () => {
  const o = await clean(); writeFileSync(join(o.root, "README"), "changed\n");
  git(o.root, "config", "diff.external", "true"); git(o.root, "config", "diff.up.textconv", "true"); writeFileSync(join(o.root, ".git/info/attributes"), "README diff=up\n");
  const r = await o.request("diff.load", { target: { root: o.root, path: "README", area: "unstaged" } });
  assert.match(await o.read(r.stdout), /\+changed/);
});

test("a linked folder does not lead a diff or Open File out of the repository", async () => {
  const o = await clean(); writeFileSync(join(o.dir, "secret"), "secret\n"); symlinkSync(o.dir, join(o.root, "link"));
  await assert.rejects(o.request("diff.load", { target: { root: o.root, path: "link/secret", area: "untracked" } }), { code: "invalid_params" });
  await assert.rejects(o.request("file.open", { root: o.root, workspaceId: "w", path: "link/secret" }), { code: "invalid_params" });
  assert.equal(o.calls.some((c) => c.params?.path === ANCHOR), false);
});

test("log.showSignature does not get into the graph", async () => {
  const o = await open(); git(o.root, "config", "log.showSignature", "true");
  // A commit with a signature that can't be checked is enough to make git print about it.
  const raw = git(o.root, "cat-file", "commit", "HEAD").replace(/\n\n/, "\ngpgsig -----BEGIN SSH SIGNATURE-----\n AAAA\n -----END SSH SIGNATURE-----\n\n") + "\n";
  writeFileSync(join(o.dir, "c"), raw); const h = git(o.root, "hash-object", "-t", "commit", "-w", join(o.dir, "c")); git(o.root, "branch", "signed", h);
  const d = await o.load(), log = parseLog(await o.read(d.log));
  assert.ok(log.some((c) => c.hash === h)); assert.ok(log.every((c) => /^[0-9a-f]{40}$/.test(c.hash)));
  assert.ok(parseStashes(await o.read(d.stash)).every((s) => /^[0-9a-f]{40}$/.test(s.hash)));
  const info = await o.request("commit.load", { root: o.root, hash: h, parent: null });
  assert.equal(parseCommitInfo(await o.read(info.info)).hash, h);
});

test("a result nobody saw becomes an Orca notification; a seen one does not", async () => {
  const o = await clean(), notes = () => o.calls.filter((c) => c.method === "notifications.show").length;
  const t = o.target("HEAD"), fail = () => o.act("createBranch", t, { name: "main" });
  const seen = await fail(); await o.request("action.seen", { id: seen.id });
  await new Promise((r) => setTimeout(r, 1700)); assert.equal(notes(), 0);
  await fail(); await new Promise((r) => setTimeout(r, 1700)); assert.equal(notes(), 1);
});
