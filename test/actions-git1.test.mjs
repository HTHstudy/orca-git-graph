import { H, ISOLATED_ENV, assert, branch, checkGuards, copiedText, execFileSync, fx, git, passes, planFor, remote, rev, run, stash, tag, test } from "./actions-helpers.mjs";

test("int: createBranch", async () => {
  const { d, c, cm } = await fx();
  run(d, planFor("createBranch", cm("add a"), { name: "nb", checkout: false }, c));
  assert.match(git(d, "branch", "--list", "nb"), /nb/);
  assert.equal(rev(d, "nb"), cm("add a").hash);
});

test("int: reset hard c3", async () => {
  const { d, c, cm } = await fx();
  const c3 = cm("main work");
  run(d, planFor("reset", c3, { mode: "hard" }, c));
  assert.equal(rev(d, "HEAD"), c3.hash);
});

test("int: deleteTag v1.0 locally and remotely, pushTag", async () => {
  const { d, c } = await fx();
  const t = { kind: "tag", name: "v1.0", annotated: false, hash: rev(d, "v1.0"), object: rev(d, "v1.0") };
  assert.match(git(d, "ls-remote", "--tags", "origin"), /v1\.0/);
  run(d, planFor("deleteTag", t, { remote: true, remoteName: "origin" }, c));
  assert.equal(git(d, "tag", "--list", "v1.0"), "");
  assert.doesNotMatch(git(d, "ls-remote", "--tags", "origin"), /v1\.0/);
  git(d, "tag", "nt");
  run(d, planFor("pushTag", { ...t, name: "nt" }, { remote: "origin" }, c));
  assert.match(git(d, "ls-remote", "--tags", "origin"), /refs\/tags\/nt/);
});

test("int: stash guard — a newer stash shifts the index: Drop is refused and the target survives", async () => {
  const { d, c } = await fx(false);
  const target = { kind: "stash", selector: "stash@{0}", hash: rev(d, "stash@{0}") };
  const p = planFor("stashDrop", target, {}, c);
  assert.equal(checkGuards(d, p.guards), null, "unchanged list: passes");
  git(d, "stash", "push", "-u", "-m", "newer");
  assert.equal(checkGuards(d, p.guards), "The stash list changed — reopen the menu.");
  assert.ok(git(d, "stash", "list", "--format=%H").split("\n").includes(target.hash), "original stash survives");
  // Reopened on the shifted list: the same stash is now stash@{1}, and dropping it works.
  const again = planFor("stashDrop", { ...target, selector: "stash@{1}" }, {}, c);
  assert.equal(checkGuards(d, again.guards), null);
  run(d, again);
  assert.ok(!git(d, "stash", "list", "--format=%H").split("\n").includes(target.hash));
  assert.match(git(d, "stash", "list"), /newer/);
});

test("int: copyStashMessage argv prints the stash message", async () => {
  const { d, c } = await fx(false);
  git(d, "stash", "push", "-u", "-m", "my stash note");
  const h = rev(d, "stash@{0}");
  const p = planFor("copyStashMessage", { kind: "stash", selector: "stash@{0}", hash: h }, {}, c);
  assert.match(copiedText(execFileSync("git", p.copyFrom, { cwd: d, env: { ...process.env, ...ISOLATED_ENV }, encoding: "utf8" })), /my stash note$/);
});
