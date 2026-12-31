import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { keys, openPanel, orcaCli } from "../src/worker/openpanel.js";

const manifest = JSON.parse(readFileSync(new URL("../orca-plugin.json", import.meta.url), "utf8"));

test("the CLI is the one of the running app; never a bare orca on Linux", () => {
  const helper = "/Apps/Orca.app/Contents/Frameworks/Orca Helper.app/Contents/MacOS/Orca Helper";
  assert.equal(orcaCli({ env: {}, execPath: helper, exists: () => true }), "/Apps/Orca.app/Contents/Resources/bin/orca");
  assert.equal(orcaCli({ env: { ORCA_CLI_COMMAND: "/x/orca" }, execPath: helper }), "/x/orca");
  assert.equal(orcaCli({ env: {}, execPath: "/usr/bin/node", platform: "linux", exists: () => false }), "orca-ide");
});

test("opens this plugin's panel, under the name it is loaded with", async () => {
  const { id, contributes: c } = manifest;
  assert.ok([...keys(true), ...keys(false)].every((k) => k.endsWith(`.${id}`)));
  assert.equal(c.panels[0].id, "graph");
  assert.deepEqual(c.keybindings.map((k) => k.command), c.commands.map((x) => x.id));
  const ran = [];
  await openPanel({ cli: "orca", order: keys(true), run: async (_c, a) => { ran.push(a[2]); return ran.length === 1 ? "unknown plugin" : null; } });
  assert.deepEqual(ran, ["local.git-graph", "hthstudy.git-graph"]);
  await assert.rejects(openPanel({ cli: "orca", run: async () => "Orca is not running" }), /Couldn't open Graph: Orca is not running/);
});
