// The Diff tab: draws the diff its small file names, and follows it when another is picked.
import { h } from "../ui/dom.js";
import { errorText, readText, request } from "../ui/rpc.js";
import { sameTarget, targetLabel, diffOutcome, diffRows, gutterDigits } from "../lib/diffview.js";

const LINE = 20, SPARE = 20;
const pen = document.createElement("canvas").getContext("2d");

class DiffTab {
  constructor() {
    this.target = null; this.workspaceId = null; this.outcome = null; this.mode = "unified"; this.turn = 0; this.rows = [];
    this.name = h("div"); this.sub = h("div", { class: "sub" });
    const mode = (id, label) => h("button", { data: { mode: id }, onclick: () => this.setMode(id) }, label);
    this.modes = h("div", { class: "seg", role: "group", "aria-label": "Layout" }, mode("unified", "Unified"), mode("split", "Split"));
    this.openButton = h("button", { class: "tool", hidden: true, onclick: () => this.openFile() }, "Open File");
    this.message = h("p", { class: "message" });
    this.window = h("div", { class: "window" }); this.canvas = h("div", { class: "canvas" }, this.window);
    this.view = h("div", { class: "view", tabindex: 0 }, this.canvas);
    // Side by side, one bar scrolls the text of both halves.
    this.wide = h("div"); this.across = h("div", { class: "across" }, this.wide);
    this.across.addEventListener("scroll", () => this.window.style.setProperty("--shift", `${this.across.scrollLeft}px`), { passive: true });
    this.view.addEventListener("wheel", (e) => { if (this.mode === "split" && Math.abs(e.deltaX) > Math.abs(e.deltaY)) { this.across.scrollLeft += e.deltaX; e.preventDefault(); } }, { passive: false });
    document.body.append(h("header", { class: "bar" }, h("div", { class: "what" }, this.name, this.sub), this.modes, this.openButton), this.message, this.view, this.across);
    this.view.addEventListener("scroll", () => this.later(), { passive: true });
    new ResizeObserver(() => { this.size(); this.later(); }).observe(this.view);
    orca.storage.get("diffMode").then((v) => { if (v === "split") { this.mode = v; this.layout(); } }, () => {});
    orca.document.onDidChange((d) => this.follow(d));
    // The work tree moves on while its diff is open; a commit's never does.
    orca.plugin.on("repo.changed", ({ root }) => { if (this.target && !this.target.commit && this.target.root === root) this.load(true); });
    this.layout();
  }

  follow(doc) {
    let a = null;
    try { a = JSON.parse(doc.content.text); } catch { /* empty while it is being written */ }
    if (!a?.target || (sameTarget(a.target, this.target) && this.outcome?.state === "ready" && a.target.commit)) return;
    const again = sameTarget(a.target, this.target);
    this.target = a.target; this.workspaceId = a.workspaceId;
    this.load(again);
  }

  /** `quiet`: the same diff again, keeping what is shown until the new one is here. */
  async load(quiet = false) {
    const turn = ++this.turn, target = this.target;
    if (!quiet) { this.outcome = null; this.layout(); }
    let out;
    try {
      const r = await request("diff.load", { target });
      out = diffOutcome(target, { ...r, stdout: await readText(r.stdout) });
    } catch (e) { out = { state: "error", error: errorText(e) }; }
    if (turn !== this.turn || (quiet && out.state === "ready" && this.outcome?.raw === out.raw)) return;
    this.outcome = out;
    const { scrollTop, scrollLeft } = this.view;
    this.layout();
    this.view.scrollTo(quiet ? { top: scrollTop, left: scrollLeft } : { top: 0, left: 0 });
    if (!quiet) this.across.scrollLeft = 0;
  }

  setMode(mode) {
    this.mode = mode; this.layout();
    orca.storage.set("diffMode", mode).catch(() => {});
  }

  layout() {
    const t = this.target, o = this.outcome, ready = o?.state === "ready";
    this.name.textContent = !t ? "Diff" : t.from ? `${t.from} → ${t.path}` : t.path; this.name.title = this.name.textContent;
    this.sub.textContent = t ? targetLabel(t) : "";
    for (const b of this.modes.children) b.setAttribute("aria-pressed", String(b.dataset.mode === this.mode));
    this.openButton.hidden = !ready || o.deleted;
    this.message.hidden = ready; this.view.hidden = !ready;
    this.message.classList.toggle("error", o?.state === "error");
    this.message.textContent = !t ? "Pick a file in Graph" : !o ? "Loading…" : o.state === "gone" ? "This file is no longer available" : o.error ?? "";
    this.rows = ready ? diffRows(o.diff, this.mode, t.from) : [];
    const split = this.mode === "split";
    document.body.classList.toggle("split", split);
    this.across.hidden = !ready || !split;
    if (!ready) return;
    this.digits = gutterDigits(o.diff);
    this.view.style.setProperty("--digits", this.digits);
    let longest = "", most = 0;
    for (const r of this.rows) for (const l of [r.line, r.left, r.right]) {
      const n = l ? columns(l.text) : 0;
      if (n > most) { most = n; longest = l.text; }
    }
    this.longest = longest;
    this.canvas.style.height = `${this.rows.length * LINE}px`;
    this.size(); this.draw();
  }

  /** How far sideways the text goes: known from its longest line, not only the lines drawn. */
  size() {
    if (this.outcome?.state !== "ready") return;
    const split = this.mode === "split";
    // Measured, since Hangul is not always two columns wide.
    pen.font = getComputedStyle(this.view).font;
    const text = Math.ceil(pen.measureText(this.longest).width) + 34, gutter = this.digits * pen.measureText("0").width + 10;
    this.canvas.style.width = split ? "" : `${text + 2 * gutter}px`;
    this.wide.style.width = split ? `calc(100% + max(0px, ${text + gutter}px - 50%))` : "";
  }

  later() { this.frame ??= requestAnimationFrame(() => { this.frame = null; this.draw(); }); }

  draw() {
    if (this.outcome?.state !== "ready") return;
    const from = Math.max(0, Math.floor(this.view.scrollTop / LINE) - SPARE);
    const to = Math.min(this.rows.length, Math.ceil((this.view.scrollTop + this.view.clientHeight) / LINE) + SPARE);
    this.window.style.top = `${from * LINE}px`;
    this.window.replaceChildren(...this.rows.slice(from, to).map(line));
  }

  async openFile() {
    try { await request("file.open", { root: this.target.root, workspaceId: this.workspaceId, path: this.target.path }); }
    catch (e) { this.sub.textContent = errorText(e); }
  }
}

/** About how wide a text is, in monospace columns, counting Hangul, Chinese and Japanese characters as two. */
function columns(text) {
  let n = text.length;
  for (const c of text) if (c > "\u10ff") n++;
  return n;
}

const KIND = { "+": "add", "-": "del", " ": "" };
const num = (n) => h("span", { class: "num" }, n == null ? "" : String(n));

function line(r) {
  if (r.type !== "line" && r.type !== "pair") return h("div", { class: `line ${r.type}` }, r.text);
  if (r.type === "line") return h("div", { class: `line ${KIND[r.line.kind] ?? ""}` }, num(r.line.old), num(r.line.new), h("span", { class: "sign" }, r.line.kind), h("span", { class: "text" }, r.line.text));
  const half = (l, no) => h("div", { class: `half ${l ? KIND[l.kind] ?? "" : "void"}` }, num(no), h("span", { class: "sign" }, l?.kind ?? ""), h("div", { class: "clip" }, h("div", { class: "text" }, l?.text ?? "")));
  return h("div", { class: "line" }, half(r.left, r.leftNo), half(r.right, r.rightNo));
}

new DiffTab();
