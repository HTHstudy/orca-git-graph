// The commit list: only the rows on screen exist; one of them may be open, with its details below.
import { h, svg, icon } from "../ui/dom.js";
import { laneColor, inkFor } from "../ui/colors.js";
import { laneX, relativeDate, chipParts } from "../lib/format.js";
import { throughLanes } from "../lib/details.js";

export const ROW = 26;
const DOT = 4;
/** Rows kept above and below the screen. */
const SPARE = 8;

function curve(l) {
  const x0 = laneX(l.from), x1 = laneX(l.to), y0 = l.half === "top" ? 0 : ROW / 2, y1 = y0 + ROW / 2;
  return x0 === x1 ? `M${x0} ${y0}V${y1}` : `M${x0} ${y0}C${x0} ${y0 + ROW / 4} ${x1} ${y1 - ROW / 4} ${x1} ${y1}`;
}

/** The graph cell: lines, then a dot (filled commit, hollow stash, dashed uncommitted). */
function graphCell(row, width) {
  // One path per color: fewer elements than one per line.
  const paths = new Map();
  for (const l of row.lines) paths.set(l.color, (paths.get(l.color) ?? "") + curve(l));
  const at = { cx: laneX(row.lane), cy: ROW / 2 }, color = laneColor(row.color);
  const dot = row.kind === "commit" ? svg("circle", { ...at, r: DOT, fill: color })
    : svg("circle", { ...at, r: DOT - 0.75, class: "hollow", stroke: color, ...(row.kind === "uncommitted" ? { "stroke-dasharray": "2 2" } : {}) });
  return svg("svg", { class: "graph", width, height: ROW, "aria-hidden": "true" },
    ...[...paths].map(([c, d]) => svg("path", { d, stroke: laneColor(c), fill: "none", "stroke-width": 1.5 })), dot);
}

/** A ref chip; each part carries the ref it names in `parts` for clicks. */
function chipElement(c, lane, parts) {
  const fill = c.current ? lane : c.detached ? "var(--orca-primary)" : null;
  const style = !fill ? null : { "--fill": fill, "--ink": c.current ? inkFor(lane) : "var(--orca-primary-foreground)" };
  return h("span", { class: `chip ${c.kind}${fill ? " filled" : ""}`, style },
    chipParts(c).map((p, i) => {
      const el = h("span", { class: i ? "part pair" : "part", title: p.ref?.short ?? c.label }, p.icon && icon(p.icon, 10), h("span", { class: "label" }, p.text));
      if (p.ref) parts.set(el, p.ref);
      return el;
    }));
}

export class List {
  /**
   * @param {{
   *   click: (row: any, ref: any, count: number) => void, menu: (row: any, ref: any, e: MouseEvent) => void,
   *   nearEnd: () => void, details: (row: any) => HTMLElement,
   * }} on
   */
  constructor(on) {
    this.on = on;
    this.data = null; this.chips = new Map(); this.view = { selected: null, expanded: null, current: null, matches: new Set() };
    /** hash → {el, row, chips, date} of the rows that exist */
    this.pool = new Map();
    this.parts = new WeakMap();
    this.block = null; this.blockH = 0; this.reveal = null;
    this.canvas = h("div", { class: "canvas" });
    this.el = h("div", { class: "list", tabindex: 0, role: "listbox", "aria-label": "Commits" }, this.canvas);
    this.el.addEventListener("scroll", () => this.later(), { passive: true });
    this.el.addEventListener("click", (e) => { const t = this.hit(e); if (t && !e.defaultPrevented) this.on.click(t.row, t.ref, e.detail); });
    this.el.addEventListener("contextmenu", (e) => { const t = this.hit(e); if (t) { e.preventDefault(); this.on.menu(t.row, t.ref, e); } });
    new ResizeObserver(() => this.later()).observe(this.el);
    this.sizes = new ResizeObserver(() => { if (this.block && this.measure()) { this.draw(); this.revealBlock(); } });
  }

  hit(e) {
    const el = e.target.closest?.(".row");
    const row = el && this.data ? this.data.rows[this.data.index.get(el.dataset.hash)] : null;
    return row ? { row, ref: this.parts.get(e.target.closest(".part")) ?? null } : null;
  }

  later() {
    if (this.frame) return;
    this.frame = requestAnimationFrame(() => { this.frame = 0; this.draw(); });
  }

  /** New data. The first row on screen stays where it is when commits arrive above it. */
  setData(data, chips) {
    const before = this.data, top = this.el.scrollTop;
    const i = before ? this.rowAt(top) : 0, hash = before?.rows[i]?.hash, off = before ? top - this.topOf(i) : 0;
    this.data = data; this.chips = chips;
    if (!data) { this.clear(); return; }
    if (before?.graphW !== data.graphW) this.canvas.style.setProperty("--graph", `${data.graphW}px`);
    this.draw();
    const now = data.index.get(hash);
    if (before && before.root === data.root && top > 0 && now !== undefined && now !== i) { this.el.scrollTop = this.topOf(now) + off; this.draw(); }
  }

  setView(view) { this.view = { ...this.view, ...view }; if (this.data) this.draw(); }

  /** Theme or everything else changed: draw all again. */
  clear() {
    this.pool.clear(); this.canvas.replaceChildren(); this.dropBlock();
    if (this.data) this.draw(); else this.canvas.style.height = "0";
  }

  openIndex() { return this.view.expanded === null ? -1 : this.data.index.get(this.view.expanded) ?? -1; }
  topOf(i) { const open = this.openIndex(); return i * ROW + (open >= 0 && i > open ? this.blockH : 0); }

  /** Index of the row at a height (the open row, for its details). */
  rowAt(y) {
    const open = this.openIndex(), n = this.data.rows.length;
    const under = (open + 1) * ROW;
    const i = open < 0 || y < under ? Math.floor(y / ROW) : y < under + this.blockH ? open : Math.floor((y - this.blockH) / ROW);
    return Math.max(0, Math.min(n - 1, i));
  }

  dropBlock() {
    if (this.block) { this.sizes.disconnect(); this.block.remove(); }
    this.block = null; this.blockH = 0; this.blockFor = null;
  }

  /** Whether the details' height changed. */
  measure() {
    const height = this.block.offsetHeight;
    if (height === this.blockH) return false;
    this.blockH = height;
    return true;
  }

  /** The details' content changed (loaded, or another file list). */
  refreshBlock() { this.dropBlock(); if (this.data) this.draw(); }

  draw() {
    const d = this.data;
    if (!d) return;
    const now = Date.now() / 1000, open = this.openIndex(), row = d.rows[open];
    if (this.block && this.blockFor !== row?.hash) this.dropBlock();
    if (row && !this.block) {
      this.block = h("div", { class: "block" },
        h("div", { class: "through" }, throughLanes(row).map((l) => h("i", { style: { left: `${laneX(l.x) - 0.75}px`, background: laneColor(l.color) } }))),
        this.on.details(row));
      this.blockFor = row.hash;
      this.canvas.append(this.block);
      this.measure();
      this.sizes.observe(this.block);
    }
    if (row) this.block.style.top = `${(open + 1) * ROW}px`;
    this.canvas.style.height = `${d.rows.length * ROW + this.blockH + (d.more ? ROW : 0)}px`;
    const from = Math.max(0, this.rowAt(this.el.scrollTop) - SPARE);
    const to = Math.min(d.rows.length, this.rowAt(this.el.scrollTop + this.el.clientHeight) + SPARE + 1);
    const seen = new Set(), added = [];
    for (let i = from; i < to; i++) {
      const r = d.rows[i], chips = this.chips.get(r.hash);
      seen.add(r.hash);
      let p = this.pool.get(r.hash);
      if (p && (p.row !== r || p.chips !== chips || p.data !== d)) {
        // Loaded again, but often drawn just the same. The row and its text stay in place either
        // way, or a click that is under way would be lost.
        if (p.looks !== this.looks(r, chips)) this.redraw(p, this.make(r, chips));
        Object.assign(p, { row: r, chips, data: d });
      }
      if (!p) { p = this.make(r, chips); this.pool.set(r.hash, p); added.push(p.el); }
      this.paint(p, r, i, now);
    }
    this.canvas.append(...added);
    for (const [hash, p] of this.pool) if (!seen.has(hash)) { p.el.remove(); this.pool.delete(hash); }
    if (d.more && !this.moreEl) this.canvas.append(this.moreEl = h("div", { class: "more" }, "Loading more commits…"));
    if (!d.more && this.moreEl) { this.moreEl.remove(); this.moreEl = null; }
    if (this.moreEl) { if (!this.moreEl.isConnected) this.canvas.append(this.moreEl); this.moreEl.style.top = `${this.topOf(d.rows.length)}px`; }
    if (d.more && to > d.rows.length - 60) this.on.nearEnd();
  }

  /** Put a newly made row's graph and labels into the one on screen. */
  redraw(p, n) {
    const { selected, open, current, match } = Object.fromEntries(["selected", "open", "current", "match"].map((c) => [c, p.el.classList.contains(c)]));
    p.el.className = n.el.className;
    for (const [c, on] of Object.entries({ selected, open, current, match })) p.el.classList.toggle(c, on);
    p.el.style.setProperty("--lane", n.el.style.getPropertyValue("--lane"));
    p.el.querySelector(".graph").replaceWith(n.el.querySelector(".graph"));
    p.el.querySelector(".chips")?.remove();
    const chips = n.el.querySelector(".chips");
    if (chips) p.text.before(chips);
    p.looks = n.looks;
  }

  /** Everything make() draws from, except what a commit's hash already fixes. */
  looks(r, chips) {
    const refs = (chips ?? []).map((c) => [c.label, c.current, c.detached, [c, ...(c.remotes ?? [])].map(({ ref }) => ref && [ref.name, ref.hash, ref.object])]);
    return JSON.stringify([this.data.graphW, this.data.headHash === r.hash, r.lane, r.color, r.lines, r.stash?.selector, refs]);
  }

  make(r, chips) {
    const d = this.data, lane = laneColor(r.color);
    let subject, author = "", date = 0, hash = "", dim = false, list = chips ?? [];
    if (r.kind === "uncommitted") dim = true;
    else if (r.kind === "stash") { subject = r.stash.subject; date = r.stash.date; hash = r.hash.slice(0, 7); list = [{ label: r.stash.selector, kind: "stash", ref: null }]; }
    else { const c = r.commit; subject = c.subject; author = c.author; date = c.date; hash = c.hash.slice(0, 7); dim = c.parents.length > 1; }
    const head = r.kind === "commit" && r.hash === d.headHash;
    const text = h("span", { class: "subject" }, subject ?? ""), when = h("span", { class: "date" });
    // The narrow sidebar has no room for these columns: hovering shows them.
    const title = date ? [subject, "", [author, new Date(date * 1000).toLocaleString(), hash].filter(Boolean).join(" · ")].join("\n") : null;
    const el = h("div", { class: `row ${r.kind}${dim ? " dim" : ""}${head ? " head" : ""}`, role: "option", data: { hash: r.hash }, style: head ? { "--lane": lane } : null },
      graphCell(r, d.graphW),
      h("span", { class: "main" }, list.length > 0 && h("span", { class: "chips" }, list.map((c) => chipElement(c, lane, this.parts))), text),
      h("span", { class: "author" }, author), when, h("span", { class: "hash" }, hash));
    if (title) text.title = title;
    return { el, row: r, chips, data: d, looks: this.looks(r, chips), date, when, text, shown: "" };
  }

  paint(p, r, i, now) {
    const v = this.view, set = (name, on) => { if (p.el.classList.contains(name) !== on) p.el.classList.toggle(name, on); };
    p.el.style.top = `${this.topOf(i)}px`;
    set("selected", v.selected === r.hash); set("open", v.expanded === r.hash);
    set("current", v.current === r.hash); set("match", v.matches.has(r.hash));
    p.el.setAttribute("aria-selected", String(v.selected === r.hash));
    const age = p.date ? relativeDate(p.date, now) : "";
    if (age !== p.shown) p.when.textContent = p.shown = age;
    if (r.kind === "uncommitted") { const t = `Uncommitted Changes (${this.data.status.length})`; if (p.text.textContent !== t) p.text.textContent = t; }
  }

  /** Scroll as little as needed to show a row ("center": to the middle, if it isn't on screen). */
  show(hash, where = "nearest") {
    const i = this.data?.index.get(hash);
    if (i === undefined) return;
    const y = this.topOf(i), top = this.el.scrollTop, view = this.el.clientHeight;
    if (y >= top && y + ROW <= top + view) return;
    this.el.scrollTop = where === "center" ? y - (view - ROW) / 2 : y < top ? y : y + ROW - view;
    this.draw();
  }

  /** Bring the open row and as much of its details as fits on screen. */
  revealBlock() {
    const i = this.data ? this.openIndex() : -1;
    if (i < 0 || this.reveal !== this.view.expanded) return;
    const y = this.topOf(i), bottom = y + ROW + this.blockH, top = this.el.scrollTop, view = this.el.clientHeight;
    if (y < top) this.el.scrollTop = y;
    else if (bottom > top + view) this.el.scrollTop = Math.min(y, bottom - view);
    this.draw();
  }

  /** The row to start from when nothing is selected. */
  firstVisible() { return this.data?.rows[this.rowAt(this.el.scrollTop + ROW - 1)]?.hash ?? null; }
}
