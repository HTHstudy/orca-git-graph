// Running git, and handing its output to a panel in parts Orca's message limit allows.
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";

/** Nothing git starts may wait for a person: no credential prompt, no editor. */
const ENV = { GIT_TERMINAL_PROMPT: "0", GIT_EDITOR: "true", GIT_MERGE_AUTOEDIT: "no" };
const MAX_OUTPUT = 64 * 1024 * 1024;

/** An error whose `code` Orca passes on to the panel. */
export function fail(code, message) {
  return Object.assign(new Error(message), { code });
}

/**
 * Run git without a shell. Resolves with its exit code; rejects only when it can't start.
 * @param {string} cwd
 * @param {string[]} args
 * @param {{timeout?: number, env?: Record<string,string>}} [o]
 * @returns {Promise<{code:number, stdout:string, stderr:string}>}
 */
export function git(cwd, args, { timeout = 30000, env = {} } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn("git", args, { cwd, env: { ...process.env, ...ENV, ...env }, stdio: ["ignore", "pipe", "pipe"] });
    const out = [], err = [];
    let size = 0, stopped = "";
    const stop = (why) => { if (!stopped) { stopped = why; child.kill(); } };
    const timer = setTimeout(() => stop(`git ${args[0]} timed out after ${Math.round(timeout / 1000)} s`), timeout);
    const keep = (list) => (chunk) => {
      size += chunk.length;
      if (size > MAX_OUTPUT) stop("The output is too large to show"); else list.push(chunk);
    };
    child.stdout.on("data", keep(out));
    child.stderr.on("data", keep(err));
    child.on("error", (e) => { clearTimeout(timer); reject(e); });
    child.on("close", (code) => {
      clearTimeout(timer);
      const stderr = Buffer.concat(err).toString("utf8");
      resolve({ code: stopped ? 124 : code ?? 1, stdout: Buffer.concat(out).toString("utf8"), stderr: stopped || stderr });
    });
  });
}

/** Characters per answer: even as six-byte JSON escapes this stays under Orca's 1 MiB. */
export const PART = 120000;
const KEEP = 60000;

/** Long texts wait here until the panel has read all their parts. */
export class Texts {
  constructor() { this.held = new Map(); }

  /** @returns {{text:string} | {token:string, parts:number}} */
  pack(text) {
    if (text.length <= PART) return { text };
    const now = Date.now();
    for (const [k, v] of this.held) if (now - v.at > KEEP) this.held.delete(k);
    const token = randomUUID();
    this.held.set(token, { text, at: now });
    return { token, parts: Math.ceil(text.length / PART) };
  }

  read(token, index) {
    const h = this.held.get(token);
    if (!h || !Number.isInteger(index) || index < 0 || index * PART >= h.text.length) throw fail("invalid_params", "That text is no longer held; load it again.");
    h.at = Date.now();
    const part = h.text.slice(index * PART, (index + 1) * PART);
    if ((index + 1) * PART >= h.text.length) this.held.delete(token);
    return part;
  }
}
