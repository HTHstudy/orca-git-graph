// What the panel knows about a repository, from the worker's answers. Pure.
import { parseLog, parseRefs, parseStashes, parseStatus } from "../lib/parse.js";
import { layoutGraph } from "../lib/lanes.js";
import { showUncommitted } from "../lib/filter.js";
import { graphWidth } from "../lib/format.js";

/** Commits in the first load. Each further one doubles the count, so reaching commit n costs about 2n. */
export const PAGE = 300;

/**
 * The next data from an answer (texts already read) and what was there. Parts git didn't change
 * keep their identity: an edited file re-lays nothing out unless the tree became dirty or clean.
 * @param {any} prev
 * @param {any} r a "ready" repo.load answer
 * @param {{branches: string[]|null, remotes: boolean}} opts what was asked for
 */
export function applyLoad(prev, r, opts) {
  if (r.same) return prev;
  const status = parseStatus(r.status);
  const fresh = typeof r.log === "string";
  const base = fresh ? {
    root: r.root, head: r.head, headHash: r.headHash, remotes: r.remotes, shownRemotes: opts.remotes,
    commits: parseLog(r.log), refs: parseRefs(r.refs), stashes: parseStashes(r.stash), count: r.count,
  } : prev;
  const dirty = showUncommitted(status.length > 0, opts.branches, base.commits, base.headHash);
  const keep = !fresh && prev.dirty === dirty;
  const rows = keep ? prev.rows : layoutGraph(base.commits, base.stashes, base.headHash, dirty);
  return {
    ...base, graphKey: r.graphKey, statusKey: r.statusKey, status, dirty, rows,
    index: keep ? prev.index : new Map(rows.map((row, i) => [row.hash, i])),
    graphW: keep ? prev.graphW : graphWidth(rows),
    more: base.commits.length === base.count,
  };
}
