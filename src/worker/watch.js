// Tells the panel when a repository changed, from any program. Only while a panel keeps asking.
import { watch } from "node:fs";

/** Files inside a git folder whose change can change the graph. */
const GIT_FILE = /(^|\/)(HEAD|index|packed-refs|[A-Z]+_HEAD|refs\/.+)$/;

/** Whether a changed path matters. `inGit`: it is relative to a git folder. */
export function matters(file, inGit = false) {
  // git writes "x.lock" and renames it to "x"; macOS may tell only of the first name.
  const f = String(file ?? "").replaceAll("\\", "/").replace(/\.lock$/, "");
  if (!f) return true;
  if (inGit) return GIT_FILE.test(f);
  const m = /^\.git\/(.*)$/.exec(f);
  if (m) return GIT_FILE.test(m[1]);
  return !/(^|\/)node_modules\//.test(f);
}

const DELAY = 250;
/** Watching stops this long after the panel's last load (it loads at least every 10 s). */
export const LEASE = 35000;

export class Watcher {
  /** @param {(root:string) => void} onChange */
  constructor(onChange) { this.onChange = onChange; this.root = null; this.list = []; this.timer = null; this.lease = null; }

  /** Watch this repository, for another LEASE. */
  keep({ root, gitDir, commonDir }) {
    clearTimeout(this.lease);
    this.lease = setTimeout(() => this.stop(), LEASE);
    this.lease.unref?.();
    if (this.root === root) return;
    this.close();
    this.root = root;
    const add = (dir, inGit) => {
      try {
        const w = watch(dir, { recursive: true, persistent: false }, (_e, file) => { if (matters(file, inGit)) this.changed(); });
        w.on("error", () => {}); // the panel's own 10 s check still sees changes
        this.list.push(w);
      } catch { /* as above */ }
    };
    add(root, false);
    // A linked worktree's git folders are outside it.
    for (const dir of new Set([gitDir, commonDir])) if (!dir.startsWith(root + "/")) add(dir, true);
  }

  /** At most one event per DELAY, also under a constant stream of edits. */
  changed() {
    if (this.timer) return;
    const root = this.root;
    this.timer = setTimeout(() => { this.timer = null; if (this.root === root && root) this.onChange(root); }, DELAY);
  }

  close() {
    for (const w of this.list) w.close();
    this.list = []; this.root = null;
    clearTimeout(this.timer); this.timer = null;
  }

  stop() { clearTimeout(this.lease); this.close(); }
}
