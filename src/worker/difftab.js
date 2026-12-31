// The Diff tab. A plugin's editor tab always shows a file of the workspace, so one small file
// per workspace names the diff to draw; opening another diff rewrites it and the tab follows.
import { constants } from "node:fs";
import { appendFile, lstat, mkdir, open, readFile, realpath } from "node:fs/promises";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import { READ } from "../lib/git.js";
import { diffArgs } from "../lib/diff.js";
import { git, fail } from "./git.js";
import { HASH } from "./repo.js";

export const ANCHOR = "Diff.orca-git-graph-diff";

/** A path inside the repository, as git prints it. */
export function validPath(p) {
  return typeof p === "string" && p.length > 0 && !p.includes("\0") && !isAbsolute(p) && !p.split("/").includes("..");
}

/** A clean copy of a diff target. */
export function cleanDiffTarget(root, t) {
  const hashOrNull = (h) => h === null || (typeof h === "string" && HASH.test(h));
  const ok = t && validPath(t.path) && (t.from == null || validPath(t.from)) && hashOrNull(t.commit ?? null) && hashOrNull(t.parent ?? null)
    && (t.commit ? true : ["staged", "unstaged", "untracked"].includes(t.area));
  if (!ok) throw fail("invalid_params", "Not a diff this repository has");
  return { root, on: null, commit: t.commit ?? null, parent: t.parent ?? null, path: t.path, from: t.from ?? null, area: t.commit ? null : t.area };
}

/** Throws when a folder on the way to `path` is a link that leads out of the repository. */
async function staysInside(root, path) {
  const [top, dir] = await Promise.all([realpath(root), realpath(dirname(join(root, path))).catch(() => null)]);
  if (dir !== null && dir !== top && !dir.startsWith(top + "/")) throw fail("invalid_params", "That file is outside the repository");
}

/** Run a target's `git diff`. File names are taken literally, never as patterns. */
export async function loadDiff(target) {
  if (target.area === "untracked") await staysInside(target.root, target.path);
  return git(target.root, diffArgs(target), { env: { GIT_LITERAL_PATHSPECS: "1" } });
}

/** Keep the anchor out of `git status`, in this clone only. Runs before the file is written. */
async function exclude(dir) {
  const ignored = await git(dir, [...READ, "check-ignore", "-q", ANCHOR]);
  if (ignored.code === 0) return;
  const r = await git(dir, [...READ, "rev-parse", "--git-path", "info/exclude"]);
  if (r.code !== 0) throw fail("action_failed", "Couldn't find .git/info/exclude");
  const file = resolve(dir, r.stdout.replace(/\n$/, ""));
  const now = await readFile(file, "utf8").catch(() => "");
  await mkdir(dirname(file), { recursive: true });
  await appendFile(file, `${now && !now.endsWith("\n") ? "\n" : ""}${ANCHOR}\n`);
  if ((await git(dir, [...READ, "check-ignore", "-q", ANCHOR])).code !== 0) throw fail("action_failed", `Git doesn't ignore ${ANCHOR}, so the diff was not opened`);
}

/** Write the anchor for a target. Never touches a file git tracks, or one behind a link. */
export async function writeAnchor(dir, content) {
  const file = join(dir, ANCHOR);
  const st = await lstat(file).catch(() => null);
  if (st && !st.isFile()) throw fail("conflict", `${ANCHOR} is not a plain file, so the diff was not opened`);
  const tracked = await git(dir, [...READ, "ls-files", "--", ANCHOR]);
  if (tracked.code !== 0 || tracked.stdout) throw fail("conflict", `This repository has its own ${ANCHOR}, so the diff was not opened`);
  await exclude(dir);
  const h = await open(file, constants.O_WRONLY | constants.O_CREAT | constants.O_TRUNC | constants.O_NOFOLLOW, 0o600);
  try { await h.writeFile(JSON.stringify(content) + "\n"); } finally { await h.close(); }
}

/** A repository file's path from the workspace's folder, for editor.open. */
export async function inWorkspace(workspace, root, path) {
  if (!validPath(path)) throw fail("invalid_params", "Not a file of this repository");
  await staysInside(root, path);
  const rel = relative(await realpath(workspace.path), join(root, path));
  if (!validPath(rel)) throw fail("invalid_params", "That file is outside this workspace");
  return rel;
}
