import { assert, branch, checkGuards, commit, fx, git, passes, planFor, rev, run, stash, subj, tag, test, unc } from "./actions-helpers.mjs";

test("int: addTag annotated is a tag object", async () => {
  const { d, c, cm } = await fx();
  run(d, planFor("addTag", cm("add a"), { name: "at", annotated: true, message: "msg" }, c));
  assert.equal(git(d, "cat-file", "-t", "at"), "tag");
});

test("int: checkout, merge, rebase", async () => {
  const { d, c, cm } = await fx();
  run(d, planFor("checkout", cm("add a"), {}, c));
  assert.equal(git(d, "branch", "--show-current"), "");
  git(d, "checkout", "main");
  run(d, planFor("mergeBranch", { kind: "branch", name: "topic", current: false }, { noFF: true }, c));
  assert.match(subj(d), /^Merge branch 'topic'/);
  const e = await fx();
  git(e.d, "checkout", "topic");
  run(e.d, planFor("rebaseOnBranch", { kind: "branch", name: "main", current: false }, {}, { ...e.c, head: "topic" }));
  assert.equal(git(e.d, "merge-base", "topic", "main"), rev(e.d, "main"));
});

test("int: stash push/apply/pop/branch/drop", async () => {
  const { d, c } = await fx(false);
  const n = () => git(d, "stash", "list").split("\n").filter(Boolean).length;
  assert.equal(n(), 1);
  run(d, planFor("stashPush", unc, { includeUntracked: true, message: "m2" }, c));
  assert.equal(n(), 2);
  assert.equal(git(d, "status", "--porcelain"), "");
  const st = (sel) => ({ kind: "stash", selector: sel, hash: rev(d, sel) });
  run(d, planFor("stashApply", st("stash@{0}"), { index: true }, c));
  assert.equal(n(), 2); assert.notEqual(git(d, "status", "--porcelain"), "");
  git(d, "reset", "--hard"); git(d, "clean", "-fd");
  run(d, planFor("stashPop", st("stash@{0}"), {}, c));
  assert.equal(n(), 1);
  git(d, "reset", "--hard"); git(d, "clean", "-fd");
  run(d, planFor("stashBranch", st("stash@{0}"), { name: "from-stash" }, c));
  assert.equal(git(d, "branch", "--show-current"), "from-stash"); assert.equal(n(), 0);
  git(d, "stash", "push", "-u", "-m", "x");
  run(d, planFor("stashDrop", st("stash@{0}"), {}, c));
});

test("int: tip guards — a commit after the right-click blocks Reset and Delete Branch -D", async () => {
  const { d, c, cm } = await fx();
  const c2 = { ...c, headHash: rev(d, "HEAD") };
  const reset = planFor("reset", cm("add a"), { mode: "hard" }, c2);
  const tb = { kind: "branch", name: "topic", current: false, hash: rev(d, "topic") };
  const del = planFor("deleteBranch", tb, { force: true }, c2);
  assert.equal(checkGuards(d, reset.guards), null);
  assert.equal(checkGuards(d, del.guards), null);
  git(d, "commit", "-q", "--allow-empty", "-m", "late on main");
  const mainNow = rev(d, "HEAD");
  assert.equal(checkGuards(d, reset.guards), "The branch moved since you opened the menu — reopen it.");
  assert.equal(rev(d, "HEAD"), mainNow);
  git(d, "checkout", "-q", "topic"); git(d, "commit", "-q", "--allow-empty", "-m", "late on topic"); git(d, "checkout", "-q", "main");
  assert.equal(checkGuards(d, del.guards), "The branch moved since you opened the menu — reopen it.");
  assert.match(git(d, "branch", "--list", "topic"), /topic/, "topic not deleted");
});

test("int: Delete Tag is refused once the (annotated) tag was moved", async () => {
  const { d, c } = await fx();
  const t = { kind: "tag", name: "v1.1", annotated: true, hash: rev(d, "v1.1^{commit}"), object: rev(d, "refs/tags/v1.1") };
  const [g] = planFor("deleteTag", t, {}, c).guards;
  assert.equal(passes(d, g), true);
  git(d, "tag", "-f", "v1.1", "HEAD~1");
  assert.equal(passes(d, g), false);
});
