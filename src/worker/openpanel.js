// The "Open Git Graph" command: shows the panel, or closes the sidebar when it shows already. Orca has no call that shows a plugin's own panel; its command
// line does, so the command runs `orca plugin open`.
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { fail } from "./git.js";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));

/** The `orca` of the app this worker runs in. Never a bare `orca` on Linux: that is a screen reader. */
export function orcaCli({ env = process.env, execPath = process.execPath, platform = process.platform, exists = existsSync } = {}) {
  if (env.ORCA_CLI_COMMAND) return env.ORCA_CLI_COMMAND;
  const app = /^(.*?\.app)\/Contents\//.exec(execPath)?.[1];
  for (const a of [app, "/Applications/Orca.app"]) {
    const cli = a && join(a, "Contents/Resources/bin/orca");
    if (cli && exists(cli)) return cli;
  }
  return platform === "linux" ? "orca-ide" : "orca";
}

/** What Orca may call this plugin: `local` when loaded from a folder, its GitHub owner when installed. */
export function keys(isClone = existsSync(join(ROOT, ".git"))) {
  const both = ["local.git-graph", "hthstudy.git-graph"];
  return isClone ? both : both.reverse();
}

const start = (cli, args) => new Promise((done) => {
  execFile(cli, args, { timeout: 10000 }, (e, _out, err) => done(e ? err.trim() || e.message : null));
});

export async function openPanel({ cli = orcaCli(), order = keys(), run = start } = {}) {
  let problem;
  for (const key of order) {
    const p = await run(cli, ["plugin", "open", key, "--panel", "graph", "--json"]);
    if (p === null) return;
    problem ??= p;
  }
  throw fail("action_failed", `Couldn't open Graph: ${problem}`);
}

/** How long an open panel may take to answer. Most of it is only waited out when it is closed. */
const ANSWER = 200;

/**
 * Orca doesn't tell whether a panel shows, but it closes the page of a hidden one: a page that
 * answers is on screen.
 */
export class PanelToggle {
  constructor(orca, open = openPanel) { this.orca = orca; this.open = open; this.heard = null; this.running = null; }

  /** The panel's answer. */
  here() { this.heard?.(true); }

  shows() {
    return new Promise((done) => {
      const timer = setTimeout(() => done(false), ANSWER);
      this.heard = () => { clearTimeout(timer); done(true); };
      this.orca.panels.post("panel.ask", {}); // to every open page; only the graph's answers
    }).finally(() => { this.heard = null; });
  }

  /** A second press while one is under way joins it. */
  press() {
    this.running ??= (async () => {
      if (await this.shows()) await this.orca.host.call("commands.run", { action: "sidebar.right.toggle" });
      else await this.open();
    })().finally(() => { this.running = null; });
    return this.running;
  }
}
