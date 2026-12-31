// Development: the panel and the Diff tab in an ordinary browser, over the real worker and a
// repository made for it. `node scripts/harness.mjs [folder]` prints the address. Serves this
// computer only; without a folder it makes a test repository (never point it at real work:
// the pages can run every action).
import { strict } from "../test/strict.mjs";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, realpathSync, watch } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { basename, dirname, extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import activate from "../src/worker/main.js";

const here = join(dirname(fileURLToPath(import.meta.url)), "..");
let paths = process.argv.slice(2).map((p) => realpathSync(p));
if (!paths.length) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "gg-harness-")));
  execFileSync("bash", [join(here, "scripts", "make-fixture.sh"), dir], { stdio: "pipe" });
  paths = [join(dir, "work")];
}
const workspaces = paths.map((path, i) => ({ id: `w${i}`, name: basename(path), path, branch: "main", hostId: "local", kind: "worktree" }));
let focus = 0;
const streams = new Set(), handlers = new Map(), storage = new Map(), calls = [], seen = new Set();
const send = (event, payload) => { for (const s of streams) s.write(`data: ${JSON.stringify({ event, payload })}\n\n`); };

activate({
  log: console.log, commands: { register() {} },
  host: { async call(method, params) {
    if (method !== "workspace.list" && method !== "workspace.readContext") calls.push({ method, params });
    if (method === "workspace.list") return { workspaces, truncated: false };
    if (method === "workspace.readContext") return { workspaceId: workspaces[focus].id, displayName: workspaces[focus].name, branch: "main", terminals: [] };
    if (method === "editor.open" && params.path.endsWith("-diff")) {
      const file = join(workspaces.find((w) => w.id === params.workspaceId).path, params.path);
      const tell = () => { try { send("document", readFileSync(file, "utf8")); } catch { /* removed */ } };
      if (!seen.has(file)) { seen.add(file); watch(file, tell); }
      tell();
    }
    return { opened: true };
  } },
  panels: { handle: (name, fn) => { handlers.set(name, fn); }, post: send },
});

const STUB = `<style>:root{--orca-background:#0e0e10;--orca-foreground:#ececee;--orca-card:#17171a;--orca-popover:#1d1d21;--orca-popover-foreground:#ececee;--orca-primary:#ececee;--orca-primary-foreground:#141416;--orca-secondary:#26262b;--orca-muted-foreground:#9a9aa3;--orca-border:#2c2c32;--orca-input:#3a3a42;--orca-ring:#6b9cff;--orca-font-sans:-apple-system,sans-serif;--orca-font-mono:Menlo,monospace}
:root.light{--orca-background:#fff;--orca-foreground:#1b1b1f;--orca-card:#f6f6f8;--orca-popover:#fff;--orca-popover-foreground:#1b1b1f;--orca-primary:#1b1b1f;--orca-primary-foreground:#fff;--orca-secondary:#ededf0;--orca-muted-foreground:#6a6a73;--orca-border:#dedee3;--orca-input:#c9c9d0}</style>
<script>document.documentElement.classList.add(new URLSearchParams(location.search).get("theme")||"dark");
(()=>{const on={},add=(k,h)=>{(on[k]??=[]).push(h);return{dispose(){}}},stream=new EventSource("/events");let v=0;
stream.onmessage=e=>{const{event,payload}=JSON.parse(e.data);if(event==="document"){for(const h of on.document??[])h({version:++v,content:{text:payload}});return}for(const h of on[event]??[])h(payload)};
const post=async(u,b)=>{const r=await fetch(u,{method:"POST",body:JSON.stringify(b)}),j=await r.json();if(j.error)throw Object.assign(new Error(j.error.message),{code:j.error.code});return j.ok};
const strict=${strict};globalThis.orca={plugin:{request:async(name,input)=>post("/request",{name,input:strict(input??null)}),on:add},on:add,storage:{get:k=>post("/storage",{k}),set:async(k,x)=>post("/storage",{k,x:strict(x,"value")})},document:{onDidChange:h=>{add("document",h);post("/document",{}).then(t=>{if(t)h({version:++v,content:{text:t}})})}}};globalThis.harness={focus:n=>post("/focus",{n}),calls:()=>post("/calls",{})}})()</script>`;
const TYPES = { ".js": "text/javascript", ".css": "text/css", ".html": "text/html; charset=utf-8" };

const server = createServer(async (req, res) => {
  const json = (o) => { res.setHeader("content-type", "application/json"); res.end(JSON.stringify(o)); };
  const host = `127.0.0.1:${server.address().port}`;
  // Other sites' pages can reach a local port: only this server's own pages may.
  if (req.headers.host !== host || (req.headers.origin && req.headers.origin !== `http://${host}`)) { res.statusCode = 403; res.end(); return; }
  const url = new URL(req.url, `http://${host}`);
  if (url.pathname === "/events") { res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-store" }); res.write(":\n\n"); streams.add(res); req.on("close", () => streams.delete(res)); return; }
  if (req.method === "POST") {
    let body = ""; for await (const c of req) body += c;
    const b = JSON.parse(body);
    if (url.pathname === "/request") {
      try { json({ ok: strict((await handlers.get(b.name)(b.input, {})) ?? null, "output") }); } catch (e) { json({ error: { message: e.message, code: e.code } }); }
    } else if (url.pathname === "/storage") { if ("x" in b) storage.set(b.k, b.x); json({ ok: storage.get(b.k) ?? null }); }
    else if (url.pathname === "/focus") { focus = b.n; send("workspace.changed", {}); json({ ok: null }); }
    else if (url.pathname === "/document") { let t = null; for (const f of seen) t = readFileSync(f, "utf8"); json({ ok: t }); }
    else json({ ok: calls });
    return;
  }
  try {
    const file = join(here, "src", normalize(url.pathname));
    if (!file.startsWith(join(here, "src") + "/")) throw new Error();
    let text = readFileSync(file, "utf8");
    if (file.endsWith(".html")) text = text.replace("<link", STUB + "<link");
    res.setHeader("content-type", TYPES[extname(file)] ?? "text/plain"); res.setHeader("cache-control", "no-store"); res.end(text);
  } catch { res.statusCode = 404; res.end(); }
});
server.listen(Number(process.env.PORT) || 0, "127.0.0.1", () => console.log(`http://127.0.0.1:${server.address().port}/panel/index.html\n${paths.join("\n")}`));
