// What the actions*.test.mjs files share.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fixture, git, ISOLATED_ENV } from "./helpers.mjs";
import { menuFor, dialogFor, planFor, messageArgs, copiedText, copiedSubject } from "../src/lib/actions.js";
import { spawnSync, execFileSync } from "node:child_process";
import { guardPasses, guardMessage } from "../src/lib/run.js";
import { dropChecks, headGuard, stashGuard, tipGuard, nameGuard } from "../src/lib/actions.js";
import { READ } from "../src/lib/git.js";

const ctx = { head: "main", headHash: "d".repeat(40), remotes: ["origin"], filtered: [], on: null };
const H = "a".repeat(40), P1 = "b".repeat(40), P2 = "c".repeat(40);
const commit = { kind: "commit", hash: H, parents: [P1], subject: "subj" };
const mergeC = { ...commit, parents: [P1, P2] };
const rootC = { ...commit, parents: [] };
const branch = { kind: "branch", name: "topic", current: false, hash: P1 };
const curBranch = { kind: "branch", name: "main", current: true };
const remote = { kind: "remote", name: "origin/x", remote: "origin", branch: "x", hash: P2 };
const tag = { kind: "tag", name: "v1.1", annotated: true, hash: H };
const stash = { kind: "stash", selector: "stash@{0}", hash: H };
const unc = { kind: "uncommitted" };
const ids = (m) => m.map((i) => (i === "sep" ? "sep" : i.id));

const plan = (id, t, v = {}, c = ctx) => planFor(id, t, v, c).steps;

const run = (dir, p) => { for (const s of p.steps) git(dir, ...s); };
const rev = (d, r) => git(d, "rev-parse", r);
const subj = (d, r = "HEAD") => git(d, "log", "-1", "--format=%s", r);
const byMsg = (d, m) => git(d, "log", "--all", "--format=%H", `--grep=^${m}$`, "-n1");
async function fx(clean = true) {
  const d = await fixture();
  if (clean) { git(d, "reset", "--hard"); git(d, "clean", "-fd"); }
  const c = { head: git(d, "branch", "--show-current"), headHash: git(d, "rev-parse", "HEAD"), remotes: ["origin"], filtered: [] };
  const cm = (m) => { const h = byMsg(d, m); return { kind: "commit", hash: h, parents: git(d, "log", "-1", "--format=%P", h).split(" ").filter(Boolean), subject: m }; };
  return { d, c, cm };
}

/** The first failing guard's message (as runPlan would show it), or null. */
function checkGuards(dir, guards) {
  for (const g of (guards ?? []).filter((x) => x.argv)) { // the work tree guard: see worker-guards.test.mjs
    const r = spawnSync("git", g.argv, { cwd: dir, encoding: "utf8" });
    const res = { code: r.status, stdout: r.stdout };
    if (!guardPasses(g, res)) return guardMessage(g, res);
  }
  return null;
}

const passes = (d, g) => { const r = spawnSync("git", g.argv, { cwd: d, env: { ...process.env, ...ISOLATED_ENV }, encoding: "utf8" }); return guardPasses(g, { code: r.status, stdout: r.stdout }); };

export { H, ISOLATED_ENV, P1, P2, READ, assert, branch, byMsg, checkGuards, commit, copiedSubject, copiedText, ctx, curBranch, dialogFor, dropChecks, execFileSync, existsSync, fixture, fx, git, guardMessage, guardPasses, headGuard, ids, join, menuFor, mergeC, messageArgs, mkdtempSync, nameGuard, passes, plan, planFor, remote, rev, rootC, run, spawnSync, stash, stashGuard, subj, tag, test, tipGuard, tmpdir, unc };
