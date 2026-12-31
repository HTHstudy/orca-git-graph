// The header: branch and running action, Fetch / Refresh, the Branches filter, remotes, Find.
import { h, icon } from "../ui/dom.js";
import { branchEntries, filterLabel, matchCount } from "../lib/filter.js";

/** With more branches than this the dropdown gets a box to filter them. */
const MANY = 12;

export class Header {
  /** @param {any} on fetch, refresh, branches(filter), toggle(name), remotes(on), find(text), step(delta), leave() */
  constructor(on) {
    this.on = on; this.s = null;
    const button = (name, label, click) => h("button", { class: "tool", title: label, "aria-label": label, onclick: click }, icon(name), h("span", { class: "word" }, label));
    this.branch = h("span", { class: "branch" });
    this.busy = h("span", { class: "busy", hidden: true, role: "status" }, icon("spinner", 12), this.busyText = h("span"));
    this.fetch = button("fetch", "Fetch", () => on.fetch());
    this.refresh = button("refresh", "Refresh", () => on.refresh());
    this.filter = h("button", { class: "tool filter", "aria-haspopup": "true", "aria-expanded": "false", onclick: () => this.toggleDrop() }, icon("branch"), this.filterText = h("span", { class: "text" }), " ▾");
    this.remotes = h("input", { type: "checkbox", onchange: () => on.remotes(this.remotes.checked) });
    this.count = h("span", { class: "count" });
    this.input = h("input", { type: "text", placeholder: "Find", "aria-label": "Find", spellcheck: "false", oninput: () => on.find(this.input.value) });
    this.input.addEventListener("keydown", (e) => {
      if (e.isComposing) return;
      if (e.key === "Enter") on.step(e.shiftKey ? -1 : 1);
      else if (e.key === "Escape") { this.input.value = ""; on.find(""); on.leave(); }
      else return;
      e.preventDefault(); e.stopPropagation();
    });
    this.controls = h("div", { class: "controls" }, this.filter,
      h("label", { class: "tool remotes", title: "Show Remote Branches" }, this.remotes, icon("cloud"), h("span", { class: "word" }, "Remotes")),
      h("label", { class: "find" }, icon("search", 12), this.input, this.count));
    this.el = h("header", { class: "bar" }, h("div", { class: "title" }, this.branch, this.busy, h("span", { class: "gap" }), this.fetch, this.refresh), this.controls);
    addEventListener("pointerdown", (e) => { if (this.drop && !this.drop.contains(e.target) && !this.filter.contains(e.target)) this.closeDrop(); }, true);
    addEventListener("blur", () => this.closeDrop());
  }

  /** @param {{data:any, branches:string[]|null, remotes:boolean, busy:string|null, name:string|null, matches:string[], current:string|null, query:string}} s */
  update(s) {
    this.s = s;
    const d = s.data;
    this.controls.hidden = !d;
    this.branch.textContent = d ? d.head ?? d.headHash.slice(0, 7) : "Graph";
    this.branch.title = d ? `${s.name ?? ""}\n${d.head ?? `detached at ${d.headHash}`}`.trim() : "";
    this.busy.hidden = !s.busy; this.busyText.textContent = s.busy ? `${s.busy}…` : "";
    this.fetch.disabled = !d || Boolean(s.busy) || !d.remotes.length;
    if (!d) { this.closeDrop(); return; }
    this.filterText.textContent = filterLabel(s.branches);
    this.filter.classList.toggle("on", Boolean(s.branches));
    this.remotes.checked = s.remotes;
    this.count.textContent = s.query.trim() ? matchCount(s.matches, s.current) + (d.more ? "+" : "") : "";
    this.count.title = d.more ? "Only the commits loaded so far are searched" : "";
    this.count.classList.toggle("none", !s.matches.length);
    if (this.drop) this.fillDrop();
  }

  toggleDrop() {
    if (this.drop) { this.closeDrop(); return; }
    this.typed = "";
    this.rows = h("div", { class: "rows" });
    const many = this.s.data.refs.filter((r) => r.kind !== "tag").length > MANY;
    const box = many && h("input", { type: "text", placeholder: "Filter branches", "aria-label": "Filter branches", spellcheck: "false", oninput: () => { this.typed = box.value; this.fillDrop(); } });
    this.drop = h("div", { class: "drop" }, box, this.rows);
    this.drop.addEventListener("keydown", (e) => { if (e.key === "Escape" && !e.isComposing) { e.stopPropagation(); this.closeDrop(); this.filter.focus(); } });
    this.el.append(this.drop);
    this.filter.setAttribute("aria-expanded", "true");
    this.fillDrop();
    (box || this.rows.querySelector("input")).focus();
  }

  closeDrop() {
    this.drop?.remove(); this.drop = null;
    this.filter.setAttribute("aria-expanded", "false");
  }

  fillDrop() {
    const { data, branches, remotes } = this.s, typed = this.typed.trim().toLowerCase();
    const focus = this.rows.contains(document.activeElement) ? document.activeElement.dataset.name : null, top = this.rows.scrollTop;
    const row = (name, label, checked, change, kind = "") => h("label", { class: `check ${kind}`, title: label }, h("input", { type: "checkbox", checked, data: { name }, onchange: change }), h("span", null, label));
    this.rows.replaceChildren(
      row("", "Show All", !branches, () => { this.closeDrop(); this.on.branches(null); }),
      ...branchEntries(data.refs, branches, remotes).filter((e) => e.label.toLowerCase().includes(typed)).map((e) => row(e.name, e.label, e.checked, () => this.on.toggle(e.name), e.kind)));
    this.rows.scrollTop = top;
    if (focus !== null) [...this.rows.querySelectorAll("input")].find((i) => i.dataset.name === focus)?.focus({ preventScroll: true });
  }
}
