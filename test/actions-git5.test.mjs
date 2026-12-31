import { ISOLATED_ENV, assert, branch, checkGuards, commit, copiedText, execFileSync, fx, git, planFor, remote, rev, run, stash, test } from "./actions-helpers.mjs";

test("int: drop c4", async () => {
  const { d, c, cm } = await fx(false);
  git(d, "stash", "-u");
  run(d, planFor("drop", cm("rename"), {}, c));
  assert.ok(!git(d, "log", "--format=%s").split("\n").includes("rename"));
});

test("int: pullBranch", async () => {
  const { d, c } = await fx();
  git(d, "push", "origin", "main:refs/heads/side");
  git(d, "fetch", "origin");
  run(d, planFor("pullBranch", { kind: "remote", name: "origin/side", remote: "origin", branch: "side" }, {}, c));
  assert.equal(rev(d, "HEAD"), rev(d, "origin/side"));
});

test("int: drop checks — off-branch commit and commit before a merge are refused, main untouched", async () => {
  const { d, c, cm } = await fx();
  const before = rev(d, "main");
  // topic 1 is not on main: the reviewer's repro (main would have been rebuilt on top of it).
  assert.match(checkGuards(d, planFor("drop", cm("topic 1"), {}, c).guards), /not on the current branch/);
  // main work lies before the merge of feature/x: a plain rebase would flatten it.
  assert.match(checkGuards(d, planFor("drop", cm("main work"), {}, c).guards), /merge commit follows/);
  assert.equal(rev(d, "main"), before);
  // the newest commit on main, with nothing merged after it: allowed, and the drop works.
  const p = planFor("drop", cm("rename"), {}, c);
  assert.equal(checkGuards(d, p.guards), null);
  run(d, p);
  assert.ok(!git(d, "log", "--format=%s").split("\n").includes("rename"));
});

test("int: copyMessage argv prints the full multi-line message", async () => {
  const { d, c } = await fx();
  const msg = "multi subject\n\nfirst body line\n  indented line\n\nlast paragraph";
  git(d, "commit", "--allow-empty", "-m", msg);
  const h = rev(d, "HEAD");
  const p = planFor("copyMessage", { kind: "commit", hash: h, parents: [], subject: "multi subject" }, {}, c);
  assert.equal(copiedText(execFileSync("git", p.copyFrom, { cwd: d, env: { ...process.env, ...ISOLATED_ENV }, encoding: "utf8" })), msg);
});
