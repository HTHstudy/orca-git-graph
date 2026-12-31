// The "Open Git Graph" command. Orca has no call that shows a plugin's own panel; its command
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
