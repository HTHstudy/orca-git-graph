// Every request goes through request(): what reaches Orca must be plain JSON.
import { test } from "node:test";
import assert from "node:assert/strict";
import { strict } from "./strict.mjs";
import { request } from "../src/ui/rpc.js";

test("a request with undefined properties is one Orca accepts", async () => {
  let sent;
  globalThis.orca = { plugin: { request: async (_n, input) => { sent = strict(input); } } };
  assert.throws(() => strict({ ctx: { fingerprint: undefined } }), /input: Invalid input/);
  await request("action.run", { id: "deleteBranch", target: { kind: "branch", name: "x" }, values: { a: undefined }, ctx: { head: null, fingerprint: undefined } });
  assert.deepEqual(sent, { id: "deleteBranch", target: { kind: "branch", name: "x" }, values: {}, ctx: { head: null } });
  await request("changes.open"); assert.deepEqual(sent, {});
});
