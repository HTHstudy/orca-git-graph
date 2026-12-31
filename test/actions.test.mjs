import { H, P1, P2, READ, assert, branch, commit, copiedSubject, copiedText, ctx, curBranch, dialogFor, dropChecks, guardMessage, guardPasses, headGuard, ids, menuFor, mergeC, messageArgs, nameGuard, plan, planFor, remote, rev, rootC, stash, stashGuard, subj, tag, test, tipGuard, unc } from "./actions-helpers.mjs";

test("menuFor commit", () => {
  assert.deepEqual(ids(menuFor(commit, { ...ctx, dropable: true })), ["addTag", "createBranch", "sep", "checkout", "cherryPick", "revert", "drop", "sep",
    "merge", "rebase", "reset", "sep", "copyHash", "copySubject", "copyMessage"]);
  assert.ok(!ids(menuFor(commit, ctx)).includes("drop"), "Drop needs the right-click check (ctx.dropable)");
  assert.ok(!ids(menuFor(commit, { ...ctx, dropable: false })).includes("drop"));
  assert.equal(menuFor(commit, ctx)[0].label, "Add Tag…");
  assert.deepEqual(ids(menuFor(commit, { ...ctx, head: null })), ["addTag", "createBranch", "sep", "checkout", "cherryPick", "revert", "sep", "copyHash", "copySubject", "copyMessage"]);
  assert.ok(!ids(menuFor(mergeC, { ...ctx, dropable: true })).includes("drop"));
  assert.ok(!ids(menuFor(rootC, { ...ctx, dropable: true })).includes("drop"));
});

test("menuFor branch / remote / tag / uncommitted / stash", () => {
  assert.deepEqual(ids(menuFor(branch, ctx)), ["checkoutBranch", "renameBranch", "deleteBranch", "mergeBranch", "rebaseOnBranch", "pushBranch", "sep", "archive", "sep", "copyName"]);
  assert.deepEqual(ids(menuFor(branch, { ...ctx, remotes: [], filtered: ["topic"] })), ["checkoutBranch", "renameBranch", "deleteBranch", "mergeBranch", "rebaseOnBranch", "sep", "archive", "unselect", "sep", "copyName"]);
  assert.deepEqual(ids(menuFor(curBranch, ctx)), ["renameBranch", "pushBranch", "sep", "archive", "sep", "copyName"]);
  assert.deepEqual(ids(menuFor(curBranch, { ...ctx, remotes: [], filtered: ["main"] })), ["renameBranch", "sep", "archive", "unselect", "sep", "copyName"]);
  assert.deepEqual(ids(menuFor(remote, ctx)), ["checkoutRemote", "deleteRemote", "fetchIntoLocal", "mergeBranch", "pullBranch", "sep", "archive", "sep", "copyName"]);
  assert.ok(ids(menuFor(remote, { ...ctx, filtered: ["origin/x"] })).includes("unselect"));
  assert.deepEqual(ids(menuFor(tag, ctx)), ["tagDetails", "deleteTag", "pushTag", "sep", "archive", "sep", "copyTagName"]);
  assert.deepEqual(ids(menuFor({ ...tag, annotated: false }, { ...ctx, remotes: [] })), ["deleteTag", "sep", "archive", "sep", "copyTagName"]);
  assert.deepEqual(ids(menuFor(unc, ctx)), ["stashPush", "resetUncommitted", "clean", "sep", "openChanges"]);
  assert.deepEqual(ids(menuFor(stash, ctx)), ["stashApply", "stashBranch", "stashPop", "stashDrop", "sep", "copyStashName", "copyStashHash", "copyStashMessage"]);
  assert.equal(menuFor(unc, ctx)[4].label, "Open Changes panel");
});

test("detached head omits current-branch-dependent branch/remote items", () => {
  const d = { ...ctx, head: null };
  assert.deepEqual(ids(menuFor(branch, d)), ["checkoutBranch", "renameBranch", "deleteBranch", "pushBranch", "sep", "archive", "sep", "copyName"]);
  assert.deepEqual(ids(menuFor(remote, d)), ["checkoutRemote", "deleteRemote", "fetchIntoLocal", "sep", "archive", "sep", "copyName"]);
});

test("deleteTag without remotes: no remote fields and no push step", () => {
  const nr = { ...ctx, remotes: [] };
  assert.deepEqual(dialogFor("deleteTag", tag, nr).fields, []);
  assert.deepEqual(plan("deleteTag", tag, { remote: true }, nr), [["tag", "-d", "v1.1"]]);
  assert.deepEqual(dialogFor("deleteTag", tag, ctx).fields.map((f) => f.key), ["remote", "remoteName"]);
});

test("Create Archive is not offered on a remote space", () => {
  const r = { ...ctx, on: "server" };
  for (const t of [branch, curBranch, remote, tag]) {
    assert.ok(ids(menuFor(t, ctx)).includes("archive"));
    const m = ids(menuFor(t, r));
    assert.ok(!m.includes("archive"), t.kind);
    assert.ok(m.at(-1) !== "sep" && !m.some((x, i) => x === "sep" && m[i + 1] === "sep"), t.kind);
  }
  assert.deepEqual(ids(menuFor(tag, r)), ["tagDetails", "deleteTag", "pushTag", "sep", "copyTagName"]);
});

test("addTag without remotes has no push field and no push step", () => {
  const nr = { ...ctx, remotes: [] };
  const keys = dialogFor("addTag", commit, nr).fields.map((f) => f.key);
  assert.ok(!keys.includes("push") && !keys.includes("remote"));
  assert.deepEqual(plan("addTag", commit, { name: "t", annotated: false, push: true }, nr), [["tag", "t", H]]);
});

test("menus never have leading/trailing/double sep", () => {
  const targets = [commit, mergeC, rootC, branch, curBranch, remote, tag, stash, unc];
  for (const t of targets) for (const c of [ctx, { ...ctx, head: null, remotes: [] }]) {
    const m = menuFor(t, c);
    assert.notEqual(m[0], "sep"); assert.notEqual(m.at(-1), "sep");
    m.forEach((x, i) => assert.ok(!(x === "sep" && m[i - 1] === "sep")));
  }
});

test("dialogFor defaults", () => {
  const f = (id, t, k) => dialogFor(id, t, ctx).fields.find((x) => x.key === k);
  const r = f("reset", commit, "mode");
  assert.equal(r.type, "radio"); assert.deepEqual(r.options.map((o) => o.value), ["soft", "mixed", "hard"]); assert.equal(r.value, "mixed");
  assert.equal(f("createBranch", commit, "checkout").value, false);
  assert.deepEqual(["noFF", "squash", "noCommit"].map((k) => f("merge", commit, k).value), [true, false, false]);
  assert.equal(f("cherryPick", commit, "parent"), undefined);
  assert.equal(f("cherryPick", mergeC, "parent").value, 1);
  assert.equal(f("cherryPick", mergeC, "parent").options.length, 2);
  assert.ok(f("revert", mergeC, "parent")); assert.equal(f("revert", commit, "parent"), undefined);
  assert.equal(f("deleteBranch", branch, "force").value, false);
  assert.deepEqual(["remote", "setUpstream", "force"].map((k) => f("pushBranch", branch, k).value), ["origin", true, false]);
  assert.deepEqual(["annotated", "push"].map((k) => f("addTag", commit, k).value), [true, false]);
  assert.equal(f("deleteTag", tag, "remote").value, false);
  assert.equal(f("stashPush", unc, "includeUntracked").value, true);
  assert.equal(f("stashApply", stash, "index").value, false);
  assert.equal(f("clean", unc, "dirs").value, false);
  assert.equal(f("checkoutRemote", { ...remote, name: "origin/feat/y", branch: "feat/y" }, "local").value, "feat/y");
  // A remote named "a/b": the local name is the branch part, not everything after the first "/".
  assert.equal(f("checkoutRemote", { kind: "remote", name: "a/b/feat", remote: "a/b", branch: "feat" }, "local").value, "feat");
  assert.deepEqual(plan("checkoutRemote", { kind: "remote", name: "a/b/feat", remote: "a/b", branch: "feat" }, {}),
    [["checkout", "-b", "feat", "--track", "a/b/feat"]]);
  assert.equal(f("archive", branch, "format").value, "zip");
});

test("null dialogs", () => {
  for (const id of ["checkoutBranch", "copyHash", "copySubject", "copyName", "copyTagName", "copyStashName", "copyStashHash", "copyMessage", "copyStashMessage", "unselect", "openChanges", "tagDetails"])
    assert.equal(dialogFor(id, commit, ctx), null, id);
});

test("copy message: read argv, label and trimmed output", () => {
  assert.deepEqual(planFor("copyMessage", commit, {}, ctx), { copyFrom: messageArgs(H) });
  assert.deepEqual(planFor("copyStashMessage", stash, {}, ctx), { copyFrom: messageArgs(H) });
  assert.deepEqual(messageArgs(H).slice(0, 3), ["--no-optional-locks", "-c", "core.fsmonitor=false"]);
  assert.deepEqual(messageArgs(H).slice(3), ["log", "-1", "--no-show-signature", "--format=%B", H, "--"]);
  assert.equal(menuFor(commit, ctx).find((i) => i.id === "copyMessage").label, "Copy Commit Message to Clipboard");
  assert.equal(menuFor(stash, ctx).find((i) => i.id === "copyStashMessage").label, "Copy Stash Message to Clipboard");
  assert.equal(copiedText("subj\n\nbody 1\n  body 2\n\n"), "subj\n\nbody 1\n  body 2");
  assert.equal(copiedText(""), "");
  assert.equal(copiedSubject("subj\n\nbody 1\n  body 2"), "subj");
  assert.equal(copiedSubject("only"), "only");
  assert.equal(copiedSubject(""), "");
});

test("danger dialogs", () => {
  const cases = { drop: commit, reset: commit, deleteBranch: branch, deleteRemote: remote, deleteTag: tag, resetUncommitted: unc, clean: unc, stashDrop: stash };
  for (const [id, t] of Object.entries(cases)) assert.equal(dialogFor(id, t, ctx).danger, true, id);
  assert.equal(dialogFor("pushBranch", branch, ctx).danger, false);
  assert.equal(dialogFor("fetchIntoLocal", remote, ctx).danger, false);
});

test("planFor argv", () => {
  assert.deepEqual(plan("addTag", commit, { name: "t", annotated: true, message: "m", push: true, remote: "origin" }),
    [["tag", "-a", "t", "-m", "m", H], ["push", "origin", "refs/tags/t"]]);
  assert.deepEqual(plan("addTag", commit, { name: "t", annotated: false }), [["tag", "t", H]]);
  assert.deepEqual(plan("createBranch", commit, { name: "n", checkout: true }), [["checkout", "-b", "n", H]]);
  assert.deepEqual(plan("createBranch", commit, { name: "n", checkout: false }), [["branch", "n", H]]);
  assert.deepEqual(plan("checkout", commit), [["checkout", H]]);
  assert.deepEqual(plan("cherryPick", commit, { noCommit: false }), [["cherry-pick", H]]);
  assert.deepEqual(plan("cherryPick", mergeC, { parent: 2, noCommit: true }), [["cherry-pick", "-m", "2", "--no-commit", H]]);
  assert.deepEqual(plan("revert", commit), [["revert", "--no-edit", H]]);
  assert.deepEqual(plan("revert", mergeC, { parent: 1 }), [["revert", "--no-edit", "-m", "1", H]]);
  assert.deepEqual(plan("drop", commit), [["rebase", "--onto", `${H}^`, H]]);
  assert.deepEqual(plan("merge", commit, { noFF: true, squash: false, noCommit: true }), [["merge", "--no-ff", "--no-commit", H]]);
  assert.deepEqual(plan("mergeBranch", branch, { squash: true }), [["merge", "--squash", "topic"]]);
  assert.deepEqual(planFor("mergeBranch", branch, {}, ctx).guards[0], nameGuard(branch));
  assert.deepEqual(planFor("mergeBranch", remote, {}, ctx).guards[0], nameGuard(remote));
  assert.deepEqual(planFor("merge", commit, {}, ctx).guards, [headGuard("main")]);
  assert.deepEqual(plan("rebase", commit), [["rebase", H]]);
  assert.deepEqual(plan("rebaseOnBranch", branch), [["rebase", "refs/heads/topic"]]);
  for (const m of ["soft", "mixed", "hard"]) assert.deepEqual(plan("reset", commit, { mode: m }), [["reset", `--${m}`, H]]);
  assert.deepEqual(plan("checkoutBranch", branch), [["checkout", "topic", "--"]]);
  assert.deepEqual(plan("renameBranch", branch, { name: "new" }), [["branch", "-m", "topic", "new"]]);
  assert.deepEqual(plan("deleteBranch", branch, { force: false }), [["branch", "-d", "topic"]]);
  assert.deepEqual(plan("deleteBranch", branch, { force: true }), [["branch", "-D", "topic"]]);
  assert.deepEqual(plan("pushBranch", branch, { remote: "origin", setUpstream: true, force: true, remoteHash: P2 }), [["push", "--set-upstream", `--force-with-lease=refs/heads/topic:${P2}`, "origin", "refs/heads/topic:refs/heads/topic"]]);
  assert.deepEqual(plan("pushBranch", branch, { remote: "origin" }), [["push", "origin", "refs/heads/topic:refs/heads/topic"]]);
  assert.deepEqual(plan("archive", branch, { format: "tar", name: "a.tar", folder: "/x" }), [["archive", "--format=tar", "-o", "/x/a.tar", "refs/heads/topic"]]);
  assert.deepEqual(plan("archive", branch, { format: "zip", name: "", folder: "/x" }), [["archive", "--format=zip", "-o", "/x/topic.zip", "refs/heads/topic"]]);
  assert.deepEqual(plan("archive", remote, { format: "zip", name: "", folder: "/x" }), [["archive", "--format=zip", "-o", "/x/origin-x.zip", "refs/remotes/origin/x"]]);
  assert.deepEqual(plan("archive", tag, { format: "zip", name: "", folder: "/x" }), [["archive", "--format=zip", "-o", "/x/v1.1.zip", "refs/tags/v1.1"]]);
  assert.deepEqual(plan("checkoutRemote", remote, { local: "x" }), [["checkout", "-b", "x", "--track", "origin/x"]]);
  assert.deepEqual(plan("deleteRemote", remote), [["push", `--force-with-lease=refs/heads/x:${P2}`, "origin", "--delete", "refs/heads/x"]]);
  assert.deepEqual(plan("fetchIntoLocal", remote, { local: "l", force: true }), [["fetch", "origin", "+refs/heads/x:refs/heads/l"]]);
  assert.deepEqual(plan("fetchIntoLocal", remote, { local: "l", force: false }), [["fetch", "origin", "refs/heads/x:refs/heads/l"]]);
  assert.deepEqual(plan("pullBranch", remote, { noFF: true, squash: true }), [["pull", "--no-rebase", "--squash", "origin", "refs/heads/x"]]);
  assert.deepEqual(plan("deleteTag", tag, { remote: true, remoteName: "origin" }), [["tag", "-d", "v1.1"], ["push", `--force-with-lease=refs/tags/v1.1:${tag.object ?? tag.hash}`, "origin", "--delete", "refs/tags/v1.1"]]);
  assert.deepEqual(plan("deleteTag", tag, { remote: false }), [["tag", "-d", "v1.1"]]);
  assert.deepEqual(plan("pushTag", tag, { remote: "origin" }), [["push", "origin", "refs/tags/v1.1"]]);
  assert.deepEqual(plan("stashPush", unc, { includeUntracked: true, message: "m" }), [["stash", "push", "--include-untracked", "-m", "m"]]);
  assert.deepEqual(plan("stashPush", unc, { includeUntracked: false, message: "" }), [["stash", "push"]]);
  assert.deepEqual(plan("resetUncommitted", unc, { mode: "hard" }), [["reset", "--hard", "HEAD"]]);
  assert.deepEqual(plan("clean", unc, { dirs: true }), [["clean", "-f", "-d"]]);
  assert.deepEqual(plan("clean", unc, { dirs: false }), [["clean", "-f"]]);
  assert.deepEqual(plan("stashApply", stash, { index: true }), [["stash", "apply", "--index", "stash@{0}"]]);
  assert.deepEqual(plan("stashPop", stash, { index: false }), [["stash", "pop", "stash@{0}"]]);
  assert.deepEqual(plan("stashBranch", stash, { name: "sb" }), [["stash", "branch", "sb", "stash@{0}"]]);
  assert.deepEqual(plan("stashDrop", stash), [["stash", "drop", "stash@{0}"]]);
  assert.deepEqual(planFor("copyHash", commit, {}, ctx), { copy: H });
  assert.deepEqual(planFor("copySubject", commit, {}, ctx), { copy: "subj" });
  assert.deepEqual(planFor("copyName", branch, {}, ctx), { copy: "topic" });
  assert.deepEqual(planFor("copyTagName", tag, {}, ctx), { copy: "v1.1" });
  assert.deepEqual(planFor("copyStashName", stash, {}, ctx), { copy: "stash@{0}" });
  assert.deepEqual(planFor("copyStashHash", stash, {}, ctx), { copy: H });
  assert.deepEqual(planFor("unselect", branch, {}, ctx), { ui: "unselect", arg: "topic" });
  assert.deepEqual(planFor("openChanges", unc, {}, ctx), { ui: "openChanges" });
  assert.deepEqual(planFor("tagDetails", tag, {}, ctx), { ui: "tagDetails", arg: "v1.1" });
});

test("unicode branch name and spaced path are single argv elements", () => {
  const b = { kind: "branch", name: "feature/ünï code", current: false };
  assert.deepEqual(plan("checkoutBranch", b), [["checkout", "feature/ünï code", "--"]]);
  assert.deepEqual(plan("archive", b, { format: "zip", name: "my file.zip", folder: "/a b/c" })[0].slice(2, 4), ["-o", "/a b/c/my file.zip"]);
  assert.equal(plan("archive", b, { format: "zip", name: "", folder: "/a b" })[0][3], "/a b/feature-ünï code.zip");
});

test("guards: which plans carry them", () => {
  const head = headGuard("main");
  for (const [id, t] of [["merge", commit], ["mergeBranch", branch], ["rebase", commit],
    ["rebaseOnBranch", branch], ["pullBranch", remote], ["drop", commit]]) {
    const g = planFor(id, t, { mode: "hard" }, ctx).guards;
    assert.deepEqual(g.at(-1), head, id);
  }
  assert.deepEqual(planFor("drop", commit, {}, ctx).guards.slice(0, 2), dropChecks(H));
  assert.equal(planFor("checkout", commit, {}, ctx).guards, undefined);
  for (const id of ["cherryPick", "revert"]) assert.deepEqual(planFor(id, commit, {}, ctx).guards, [head], id);
  for (const id of ["stashApply", "stashPop"]) assert.deepEqual(planFor(id, stash, {}, ctx).guards, [stashGuard(stash), head], id);
  for (const id of ["stashBranch", "stashDrop"])
    assert.deepEqual(planFor(id, stash, { name: "x" }, ctx).guards, [stashGuard(stash)], id);
  assert.deepEqual(stashGuard(stash), { argv: [...READ, "rev-parse", "--verify", "-q", "stash@{0}"], expect: { equals: H },
    message: "The stash list changed — reopen the menu." });
  for (const force of [false, true])
    assert.deepEqual(planFor("deleteBranch", branch, { force }, ctx).guards, [tipGuard("refs/heads/topic", P1)]);
  assert.deepEqual(planFor("reset", commit, { mode: "mixed" }, ctx).guards, [head, tipGuard("HEAD", ctx.headHash)]);
  assert.equal(planFor("reset", commit, { mode: "hard" }, { ...ctx, fingerprint: "fp" }).guards.at(-1).fingerprint, "fp");
  assert.deepEqual(head.argv.slice(-3), ["symbolic-ref", "-q", "HEAD"]);
});

test("guardPasses / guardMessage", () => {
  assert.equal(guardPasses({ expect: "ok" }, { code: 0, stdout: "" }), true);
  assert.equal(guardPasses({ expect: "ok" }, { code: 1, stdout: "" }), false);
  assert.equal(guardPasses({ expect: "empty" }, { code: 0, stdout: "\n" }), true);
  assert.equal(guardPasses({ expect: "empty" }, { code: 0, stdout: "abc\n" }), false);
  assert.equal(guardPasses({ expect: { equals: "main" } }, { code: 0, stdout: "main\n" }), true);
  assert.equal(guardPasses({ expect: { equals: "main" } }, { code: 0, stdout: "topic\n" }), false);
  assert.equal(guardMessage(headGuard("main"), { stdout: "refs/heads/topic\n" }), "Current branch changed to topic — reopen the menu.");
  assert.equal(guardMessage(headGuard("main"), { stdout: "" }), "Current branch changed to detached HEAD — reopen the menu.");
});

test("clean and Reset uncommitted carry the work tree's fingerprint; Reset also HEAD", () => {
  const c = { ...ctx, fingerprint: "fp" };
  assert.deepEqual(planFor("clean", unc, {}, c).guards.map((g) => g.fingerprint), ["fp"]);
  const g = planFor("resetUncommitted", unc, { mode: "hard" }, c).guards;
  assert.deepEqual(g[0], tipGuard("HEAD", ctx.headHash));
  assert.equal(g[1].fingerprint, "fp");
});
