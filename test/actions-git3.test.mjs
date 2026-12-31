import { assert, branch, checkGuards, commit, execFileSync, fx, git, join, mkdtempSync, planFor, remote, rev, run, stash, subj, tag, test, tmpdir, unc } from "./actions-helpers.mjs";

test("int: cherryPick topic 1 onto main", async () => {
  const { d, c, cm } = await fx();
  run(d, planFor("cherryPick", cm("topic 1"), {}, c));
  assert.equal(subj(d), "topic 1");
});

test("int: renameBranch, deleteBranch -D", async () => {
  const { d, c } = await fx();
  run(d, planFor("renameBranch", { kind: "branch", name: "topic", current: false }, { name: "topic2" }, c));
  assert.match(git(d, "branch", "--list", "topic2"), /topic2/);
  run(d, planFor("deleteBranch", { kind: "branch", name: "topic2", current: false }, { force: true }, c));
  assert.equal(git(d, "branch", "--list", "topic2"), "");
});

test("int: resetUncommitted hard + clean -d", async () => {
  const { d, c } = await fx(false);
  git(d, "stash", "-u", "-q"); git(d, "stash", "pop", "-q");
  assert.notEqual(git(d, "status", "--porcelain"), "");
  run(d, planFor("resetUncommitted", unc, { mode: "hard" }, c));
  run(d, planFor("clean", unc, { dirs: true }, c));
  assert.equal(git(d, "status", "--porcelain"), "");
});

test("int: a tag named like a branch never wins (rebase / archive use full refs; merge is guarded)", async () => {
  const { d, c, cm } = await fx();
  const tb = { kind: "branch", name: "topic", current: false, hash: rev(d, "refs/heads/topic") };
  const merge = planFor("mergeBranch", tb, { noFF: true }, c);
  assert.equal(checkGuards(d, merge.guards), null, "unambiguous: merge allowed");
  git(d, "tag", "topic", cm("add a").hash); // ambiguous: git would resolve "topic" to the tag
  assert.equal(rev(d, "topic"), cm("add a").hash);
  assert.match(checkGuards(d, merge.guards), /^topic no longer names the commit shown/);
  // Archive: the branch's tree, not the tag's (the tag's commit lacks files added later).
  const folder = mkdtempSync(join(tmpdir(), "gg arch-"));
  run(d, planFor("archive", tb, { format: "tar", name: "", folder }, c));
  const tarList = (f) => execFileSync("tar", ["-tf", f], { encoding: "utf8" }).split("\n").filter(Boolean).sort();
  const branchFiles = git(d, "ls-tree", "-r", "--name-only", "refs/heads/topic").split("\n").sort();
  assert.deepEqual(tarList(join(folder, "topic.tar")), branchFiles);
  // Rebase on the branch (from main): topic's tip becomes an ancestor of HEAD, not the tag's.
  const p = planFor("rebaseOnBranch", tb, {}, c);
  assert.equal(p.steps[0].at(-1), "refs/heads/topic");
  git(d, "-c", "core.editor=true", ...p.steps[0]);
  git(d, "merge-base", "--is-ancestor", "refs/heads/topic", "HEAD");
});

test("int: Delete Remote Branch is refused by the lease when the server's branch moved", async () => {
  const { d, c } = await fx();
  const ro = { kind: "remote", name: "origin/remote-only", remote: "origin", branch: "remote-only", hash: rev(d, "origin/remote-only") };
  const url = git(d, "remote", "get-url", "origin");
  git(d, "push", "-f", url, "main:refs/heads/remote-only"); // by URL: the tracking ref keeps the old commit
  assert.throws(() => run(d, planFor("deleteRemote", ro, {}, c)), /stale info/);
  assert.notEqual(git(d, "ls-remote", "origin", "refs/heads/remote-only"), "");
});
