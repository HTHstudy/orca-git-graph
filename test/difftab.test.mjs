import { test, after } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { git, open, worker, deactivate } from "./worker-helpers.mjs";
import { ANCHOR } from "../src/worker/difftab.js";
import { diffOutcome } from "../src/lib/diffview.js";

after(() => deactivate());
const file = (path, area = "untracked") => ({ commit: null, parent: null, from: null, path, area });
const opened = (w) => w.calls.filter((c) => c.method === "editor.open").map((c) => c.params);

test("one file per workspace, rewritten for each diff, and git never sees it", async () => {
  const o = await open(), before = git(o.root, "status", "--porcelain");
  const show = (t) => o.request("diff.open", { root: o.root, workspaceId: "w", target: t });
  await show(file("untracked.txt")); await show(file("README", "unstaged"));
  assert.equal(git(o.root, "status", "--porcelain"), before);
  assert.equal(readFileSync(join(o.root, ".git", "info", "exclude"), "utf8").split("\n").filter((l) => l === ANCHOR).length, 1);
  assert.equal(JSON.parse(readFileSync(join(o.root, ANCHOR), "utf8")).target.path, "README");
  assert.deepEqual(opened(o), [{ workspaceId: "w", path: ANCHOR }, { workspaceId: "w", path: ANCHOR }]);
});

test("a tracked file or a link with that name is left alone", async () => {
  const a = await open();
  writeFileSync(join(a.root, ANCHOR), "mine"); git(a.root, "add", "-f", ANCHOR);
  await assert.rejects(a.request("diff.open", { root: a.root, workspaceId: "w", target: file("README", "unstaged") }), { code: "conflict" });
  assert.equal(readFileSync(join(a.root, ANCHOR), "utf8"), "mine");
  const b = await open(), other = join(b.dir, "other"); writeFileSync(other, "keep"); symlinkSync(other, join(b.root, ANCHOR));
  await assert.rejects(b.request("diff.open", { root: b.root, workspaceId: "w", target: file("README", "unstaged") }), { code: "conflict" });
  assert.equal(readFileSync(other, "utf8"), "keep");
});

test("a linked worktree, and a workspace that is a folder inside the repository", async () => {
  const o = await open(), path = join(realpathSync(mkdtempSync(join(tmpdir(), "gg-wt-"))), "l"), sub = join(o.root, "sub dir");
  git(o.root, "worktree", "add", "-q", "-b", "l", path); mkdirSync(sub); writeFileSync(join(sub, "한글 파일.txt"), "x\n");
  const w = worker([{ id: "l", path }, { id: "s", path: sub }]);
  await w.request("diff.open", { root: path, workspaceId: "l", target: file("README", "unstaged") });
  assert.equal(git(path, "status", "--porcelain"), "");
  await w.request("diff.open", { root: o.root, workspaceId: "s", target: file("sub dir/한글 파일.txt") });
  assert.doesNotMatch(git(o.root, "status", "--porcelain", "-uall"), /orca-git-graph/);
  await w.request("file.open", { root: o.root, workspaceId: "s", path: "sub dir/한글 파일.txt" });
  assert.equal(opened(w).at(-1).path, "한글 파일.txt");
  await assert.rejects(w.request("file.open", { root: o.root, workspaceId: "s", path: "README" }), { code: "invalid_params" });
  await assert.rejects(w.request("diff.open", { root: path, workspaceId: "s", target: file("README", "unstaged") }), { code: "invalid_params" });
});

test("diff.load takes names literally and stays inside the repository", async () => {
  const o = await open();
  for (const name of ["<img src=x onerror=1>.txt", "[a]*.txt", ":(top)x.txt", "이름 공백.txt"]) {
    writeFileSync(join(o.root, name), "hello\n");
    const t = { root: o.root, ...file(name) }, r = await o.request("diff.load", { target: t });
    const d = diffOutcome(t, { ...r, stdout: await o.read(r.stdout) });
    assert.equal(d.state, "ready", name); assert.equal(d.diff.hunks[0].lines[0].text, "hello");
  }
  for (const p of ["../x", "/etc/hosts", "", "a/../../b"]) await assert.rejects(o.request("diff.load", { target: { root: o.root, ...file(p) } }), { code: "invalid_params" }, p);
});
