import { assert, branch, checkGuards, existsSync, fx, git, join, mkdtempSync, passes, planFor, remote, rev, run, subj, tag, test, tmpdir } from "./actions-helpers.mjs";

test("int: revert", async () => {
  const { d, c, cm } = await fx();
  run(d, planFor("revert", cm("rename"), {}, c));
  assert.match(subj(d), /^Revert/);
});

test("int: pushBranch, deleteRemote, fetchIntoLocal, checkoutRemote", async () => {
  const { d, c } = await fx();
  run(d, planFor("pushBranch", { kind: "branch", name: "topic", current: false }, { remote: "origin", setUpstream: true }, c));
  assert.match(git(d, "ls-remote", "origin", "refs/heads/topic"), /refs\/heads\/topic/);
  const ro = { kind: "remote", name: "origin/remote-only", remote: "origin", branch: "remote-only", hash: rev(d, "origin/remote-only") };
  run(d, planFor("fetchIntoLocal", ro, { local: "ro", force: false }, c));
  assert.match(git(d, "branch", "--list", "ro"), /ro/);
  run(d, planFor("checkoutRemote", ro, { local: "ro2" }, c));
  assert.equal(git(d, "branch", "--show-current"), "ro2");
  git(d, "checkout", "main");
  run(d, planFor("deleteRemote", ro, {}, c));
  assert.equal(git(d, "ls-remote", "origin", "refs/heads/remote-only"), "");
});

test("int: archive zip", async () => {
  const { d, c } = await fx();
  const folder = mkdtempSync(join(tmpdir(), "gg arch-"));
  run(d, planFor("archive", { kind: "branch", name: "main", current: true }, { format: "zip", name: "", folder }, c));
  assert.ok(existsSync(join(folder, "main.zip")));
  run(d, planFor("archive", { kind: "tag", name: "v1.1", annotated: true, hash: "" }, { format: "tar", name: "t.tar", folder }, c));
  assert.ok(existsSync(join(folder, "t.tar")));
});

test("int: head guard — a branch switch after the dialog opened blocks reset", async () => {
  const { d, c, cm } = await fx();
  const p = planFor("reset", cm("add a"), { mode: "hard" }, c);
  assert.equal(checkGuards(d, p.guards), null);
  git(d, "checkout", "-q", "topic");
  const topicBefore = rev(d, "topic");
  assert.equal(checkGuards(d, p.guards), "Current branch changed to topic — reopen the menu.");
  assert.equal(rev(d, "topic"), topicBefore, "nothing ran");
  git(d, "checkout", "-q", "--detach", "main");
  assert.match(checkGuards(d, p.guards), /detached HEAD/);
});

test("int: forced Fetch into local is refused when the local branch moved or appeared", async () => {
  const { d, c } = await fx();
  const ro = { kind: "remote", name: "origin/topic", remote: "origin", branch: "topic", hash: rev(d, "origin/topic") };
  const guard = (localHash) => planFor("fetchIntoLocal", ro, { local: "l", force: true, localHash }, c).guards[0];
  assert.equal(planFor("fetchIntoLocal", ro, { local: "l" }, c).guards, undefined);
  assert.equal(passes(d, guard("")), true);
  git(d, "branch", "l");
  assert.equal(passes(d, guard("")), false);
  assert.equal(passes(d, guard(rev(d, "l"))), true);
});
