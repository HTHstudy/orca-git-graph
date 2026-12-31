// The Graph panel: loads the focused repository, draws it, and sends actions to the worker.
import { h, copyText } from "../ui/dom.js";
import { errorText, readText, request } from "../ui/rpc.js";
import { applyLoad, PAGE } from "./state.js";
import { List } from "./list.js";
import { Header } from "./header.js";
import { commitDetails, uncommittedDetails } from "./details.js";
import { closeMenu, openMenu } from "./menu.js";
import { openDialog, openTag } from "./dialog.js";
import { refChips } from "../lib/format.js";
import { menuFor, dialogFor, planFor, copiedSubject } from "../lib/actions.js";
import { rowTarget, refTarget, menuCtx, labelAction } from "../lib/targets.js";
import { parseCommitInfo, parseNumstat, parseNameStatus } from "../lib/parse.js";
import { commitFiles, commitTarget, uncommittedTarget, pruneState } from "../lib/details.js";
import { toggleBranch, removeBranch, pruneFilter, findMatches, stepMatch } from "../lib/filter.js";

/** Changes the watcher missed show up within this time. */
const POLL = 10000;
/** Repositories, and commit details, kept to show again at once. */
const REPOS = 8, DETAILS = 50;
/** Repositories whose view (filter, open row, scroll) is remembered while the panel is closed. */
const VIEWS = 20;

const MESSAGES = {
  loading: "Loading…", none: "No workspace is open", notRepo: "Not a git repository", empty: "No commits yet",
  remote: "This workspace is on another computer. Git Graph works with local ones.",
  ambiguous: "Orca didn't say which of several workspaces is in front. Switch to it again.",
};

class Panel {
  constructor() {
    /** root → {data, chips, branches, remotes, count, selected, expanded, top}; the most recent last. */
    this.repos = new Map();
    this.root = null; this.workspaceId = null; this.name = null;
    this.status = "loading"; this.error = null; this.busy = new Map();
    this.details = new Map();
    this.query = ""; this.current = null; this.found = { list: [], data: null };
    this.waiting = null; this.menuTurn = 0;
    this.header = new Header({
      fetch: () => this.run("Fetch", "fetch.run", { root: this.root }),
      refresh: () => { this.pageFailed = false; this.refresh(); },
      branches: (b) => this.choose({ branches: b }),
      toggle: (name) => this.choose({ branches: toggleBranch(this.repo().branches, name) }),
      remotes: (on) => this.choose({ remotes: on, branches: pruneFilter(this.repo().branches, this.repo().data.refs, on) }),
      find: (q) => { this.query = q; this.current = null; this.step(1); },
      step: (delta) => this.step(delta),
      leave: () => this.list.el.focus(),
    });
    this.list = new List({
      click: (row, ref, count) => this.click(row, ref, count),
      menu: (row, ref, e) => this.menu(row, ref, e),
      nearEnd: () => this.more(),
      details: (row) => this.detailsOf(row),
    });
    this.message = h("p", { class: "message" });
    this.warning = h("p", { class: "warning", hidden: true, role: "status" });
    this.toasts = h("div", { class: "toasts" });
    document.body.append(this.header.el, this.warning, this.message, this.list.el, this.toasts);
    this.list.el.addEventListener("keydown", (e) => this.key(e));
    // A wheel or drag asks again after a page that failed.
    this.list.el.addEventListener("wheel", () => { this.pageFailed = false; }, { passive: true });

    orca.plugin.on("panel.ask", () => request("panel.here").catch(() => {})); // ⌘G: is the graph on screen?
    orca.plugin.on("repo.changed", ({ root }) => { if (root === this.root) this.refresh(); });
    orca.plugin.on("action.started", ({ root, label }) => { this.busy.set(root, label); this.draw(); });
    orca.plugin.on("action.done", (e) => this.done(e));
    orca.on("workspace.changed", () => this.refresh());
    orca.on("theme", () => { this.list.clear(); });
    document.addEventListener("visibilitychange", () => { if (!document.hidden) this.refresh(); });
    setInterval(() => { if (!document.hidden) this.refresh(); }, POLL);
    this.list.el.addEventListener("scroll", () => this.save(), { passive: true });
    this.draw();
    // Orca closes this page whenever another sidebar tab is shown, without a word.
    this.saved = {};
    orca.storage.get("views").then((v) => { this.saved = v ?? {}; this.root = v?.last ?? null; }, () => {}).then(() => this.refresh());
  }

  save() {
    if (this.saving || !this.data) return;
    this.saving = setTimeout(() => {
      this.saving = null;
      if (!this.data) return;
      const { branches, remotes, selected, expanded, count } = this.repo();
      const { last, [this.root]: _, ...rest } = this.saved;
      this.saved = { ...Object.fromEntries(Object.entries(rest).slice(1 - VIEWS)), [this.root]: { branches, remotes, selected, expanded, count: Math.min(count, 2400), top: Math.round(this.list.el.scrollTop) }, last: this.root };
      orca.storage.set("views", this.saved).catch(() => {});
    }, 400);
  }

  /** What the person chose in a repository, and what was loaded there. */
  repo(root = this.root) {
    let s = this.repos.get(root);
    if (!s) this.repos.set(root, s = { data: null, chips: new Map(), branches: null, remotes: true, count: PAGE, selected: null, expanded: null, top: 0, ...this.saved[root] });
    return s;
  }

  get data() { return this.status === "ready" ? this.repos.get(this.root)?.data ?? null : null; }

  async refresh() {
    if (this.loading) { this.again = true; return; }
    this.loading = true;
    const asked = this.root, s = asked === null ? null : this.repo();
    const opts = { count: s?.count ?? PAGE, branches: s?.branches ?? null, remotes: s?.remotes ?? true };
    let failed = false;
    try {
      const have = Object.fromEntries([...this.repos].filter(([, r]) => r.data).map(([root, r]) => [root, { graph: r.data.graphKey, status: r.data.statusKey }]));
      const r = await request("repo.load", { ...opts, have });
      this.workspaceId = r.workspaceId; this.name = r.name;
      if (r.state !== "ready") { this.leave(); this.status = r.state; this.error = null; return; }
      for (const k of ["log", "refs", "stash", "status"]) if (r[k]) r[k] = await readText(r[k]);
      this.accept(r, opts);
    } catch (e) {
      failed = true;
      this.error = errorText(e);
      if (!this.data) this.status = "error";
      else if (s?.data && s.count === opts.count && opts.count > s.data.count) { s.count = s.data.count; this.pageFailed = true; }
    } finally {
      this.loading = false;
      this.draw();
      if (this.again) { this.again = false; this.refresh(); } else if (!failed) this.list.later();
    }
  }

  /** Remember where the shown repository was scrolled to. */
  leave() {
    if (this.data) this.repo().top = this.list.el.scrollTop;
    closeMenu();
  }

  accept(r, opts) {
    const s = this.repo(r.root), switched = r.root !== this.root || this.status !== "ready";
    const data = applyLoad(s.data, r, opts), graph = data.refs !== s.data?.refs, files = data.status !== s.data?.status;
    if (switched) { this.leave(); this.root = r.root; this.current = null; }
    this.repos.delete(r.root); this.repos.set(r.root, s); // most recent last
    for (const [root, old] of this.repos) { if (this.repos.size <= REPOS) break; if (root !== this.root && !old.branches) this.repos.delete(root); else if (root !== this.root) old.data = null; }
    // Asked with another repository's options: this one's own need another load.
    if (s.branches !== opts.branches || s.remotes !== opts.remotes || s.count !== opts.count) this.again = true;
    if (graph) {
      const kept = pruneFilter(s.branches, data.refs, s.remotes);
      if (kept !== s.branches) { s.branches = kept; this.again = true; }
    }
    s.data = data;
    if (graph || !s.chips) this.chip(s);
    pruneState(s, data.rows);
    if (r.busy) this.busy.set(r.root, r.busy); else this.busy.delete(r.root);
    this.status = "ready"; this.error = null; this.pageFailed = false;
    if (files && s.expanded === "*") this.list.dropBlock();
    if (switched) { this.list.data = null; this.list.clear(); }
    this.list.view = { ...this.list.view, selected: s.selected, expanded: s.expanded };
    this.list.el.hidden = false;
    if (switched || graph || files) this.list.setData(data, s.chips); else this.list.later();
    if (switched) { this.list.el.scrollTop = s.top; this.list.later(); }
  }

  chip(s) {
    const d = s.data;
    s.chips = refChips(d.shownRemotes && s.remotes ? d.refs : d.refs.filter((r) => r.kind !== "remote"), d.head, d.headHash, d.remotes);
  }

  /** The header and everything but the rows. */
  draw() {
    const d = this.data, s = d ? this.repo() : null;
    if (d && (this.found.data !== d || this.found.query !== this.query || this.found.chips !== s.chips)) {
      this.found = { data: d, query: this.query, chips: s.chips, list: findMatches(d.rows, s.chips, this.query) };
    }
    const matches = d ? this.found.list : [];
    if (this.current && !matches.includes(this.current)) this.current = null;
    this.header.update({ data: d, branches: s?.branches ?? null, remotes: s?.remotes ?? true, busy: this.busy.get(this.root) ?? null, name: this.name, matches, current: this.current, query: this.query });
    this.list.el.hidden = !d;
    this.message.hidden = Boolean(d);
    this.message.textContent = this.status === "error" ? this.error : MESSAGES[this.status] ?? "";
    this.message.classList.toggle("error", this.status === "error");
    this.warning.hidden = !(d && this.error); this.warning.textContent = this.error ?? "";
    if (d) { this.list.setView({ selected: s.selected, expanded: s.expanded, current: this.current, matches: new Set(matches) }); this.save(); }
  }

  /** Changed options: from the first page again. */
  choose(change) {
    const s = this.repo();
    Object.assign(s, change, { count: PAGE });
    if ("remotes" in change) { this.chip(s); this.list.setData(s.data, s.chips); }
    this.draw(); this.refresh();
  }

  more() {
    const d = this.data, s = d && this.repo();
    if (!d?.more || this.loading || this.pageFailed || s.count > d.count) return;
    s.count = d.count * 2;
    this.refresh();
  }

  step(delta) {
    this.draw();
    this.current = stepMatch(this.found.list, this.current, delta);
    this.draw();
    if (this.current) this.list.show(this.current, "center");
  }

  click(row, ref, count) {
    const s = this.repo();
    // On a label a click only selects; a double click checks it out.
    if (ref) { s.selected = row.hash; this.draw(); if (count === 2) this.checkout(ref); return; }
    if (count > 1) return; // the second click of a double click must not close what the first opened
    this.toggle(row.hash);
  }

  toggle(hash) {
    const s = this.repo();
    s.selected = hash;
    s.expanded = s.expanded === hash ? null : hash;
    if (s.expanded && this.details.get(hash)?.state === "error") this.details.delete(hash);
    this.list.reveal = s.expanded;
    this.draw();
    this.list.revealBlock();
  }

  detailsOf(row) {
    const { root, workspaceId } = this, d = this.data ?? this.repo().data;
    const open = (target) => request("diff.open", { root, workspaceId, target }).catch((e) => this.toast({ title: "Couldn't open the diff", body: errorText(e), level: "error" }));
    if (row.kind === "uncommitted") return uncommittedDetails(d.status, (f) => open(uncommittedTarget(root, null, f)));
    const detail = this.details.get(row.hash);
    if (!detail) this.loadDetail(row, root);
    return commitDetails(detail, {
      open: (f) => open(commitTarget(root, null, row.hash, detail.parent, f)),
      copy: (hash) => copyText(hash).catch((e) => this.toast({ title: "Copy failed", body: errorText(e), level: "error" })),
      go: (hash) => { this.repo().selected = hash; this.draw(); this.list.show(hash, "center"); },
      subject: (hash) => { const r = d.rows[d.index.get(hash)]; return r ? r.commit?.subject ?? r.stash?.subject ?? "" : null; },
    });
  }

  async loadDetail(row, root) {
    const { hash } = row, parent = row.kind === "stash" ? row.stash.base || null : row.commit.parents[0] ?? null;
    const put = (v) => { this.details.delete(hash); this.details.set(hash, v); while (this.details.size > DETAILS) this.details.delete(this.details.keys().next().value); };
    put({ state: "loading" });
    try {
      const r = await request("commit.load", { root, hash, parent });
      const [info, numstat, names] = await Promise.all([r.info, r.numstat, r.names].map(readText));
      put({ state: "ready", info: parseCommitInfo(info), files: commitFiles(parseNumstat(numstat), parseNameStatus(names)), parent });
    } catch (e) { put({ state: "error", error: errorText(e) }); }
    if (this.list.blockFor === hash) { this.list.refreshBlock(); this.list.revealBlock(); }
  }

  /** What was right-clicked is captured now: names, hashes and the state the person sees. */
  async menu(row, ref, e) {
    const d = this.data, s = this.repo(), { clientX: x, clientY: y } = e, { root } = this;
    const target = ref ? refTarget(ref, d.remotes) : rowTarget(row), turn = ++this.menuTurn;
    s.selected = row.hash; this.draw();
    const ctx = menuCtx(d, s.branches);
    if (target.kind === "commit" || target.kind === "uncommitted") {
      try { Object.assign(ctx, await request("menu.prepare", { root, target })); } catch (err) { this.toast({ title: "Git Graph", body: errorText(err), level: "error" }); return; }
      if (turn !== this.menuTurn || root !== this.root) return;
    }
    const m = { root, target, ctx, refs: d.refs };
    openMenu({ x, y, target, items: menuFor(target, ctx), back: this.list.el, choose: (item) => this.act(item.id, item.label.replace(/…$/, ""), m) });
  }

  act(id, label, m) {
    const dialog = dialogFor(id, m.target, m.ctx);
    if (dialog) {
      openDialog({ id, dialog, back: this.list.el, submit: (values) => {
        if (id === "pushBranch") values.remoteHash = m.refs.find((r) => r.name === `refs/remotes/${values.remote ?? m.ctx.remotes[0]}/${m.target.name}`)?.hash ?? "";
        if (id === "fetchIntoLocal") values.localHash = m.refs.find((r) => r.name === `refs/heads/${values.local}`)?.hash ?? "";
        return this.start(id, m, values);
      } });
      return;
    }
    const plan = planFor(id, m.target, {}, m.ctx);
    if ("copy" in plan) this.copy(Promise.resolve(plan.copy));
    else if ("copyFrom" in plan) this.copy(request("message.load", { root: m.root, hash: m.target.hash }).then(readText));
    else if (plan.ui === "openChanges") request("changes.open").catch((e) => this.toast({ title: "Couldn't open Source Control", body: errorText(e), level: "error" }));
    else if (plan.ui === "unselect") { const s = this.repo(m.root); this.choose({ branches: removeBranch(s.branches, plan.arg) }); }
    else if (plan.ui === "tagDetails") openTag({ root: m.root, name: plan.arg, back: this.list.el });
    else this.start(id, m, {}).catch(errorText).then((problem) => { if (problem) { this.waiting = null; this.toast({ title: `${label} not run`, body: problem, level: "error" }); } });
  }

  /** Ask the worker to run it. Returns why it didn't start, or null. */
  async start(id, m, values) {
    const { head, headHash, fingerprint } = m.ctx;
    const r = await request("action.run", { root: m.root, id, target: m.target, values, ctx: { head, headHash, fingerprint } });
    return r.started ? null : r.reason;
  }

  async run(label, name, input) {
    try {
      const r = await request(name, input);
      if (!r.started) throw new Error(r.reason);
    } catch (e) { this.toast({ title: `${label} not run`, body: errorText(e), level: "error" }); }
  }

  /** Double click on a label: check a local branch out; a remote one asks for its local name. */
  checkout(ref) {
    const d = this.data, id = labelAction(ref, d.head);
    if (!id) return;
    if (id === "checkoutBranch") this.waiting = { root: this.root, text: `Checked out ${ref.short}` };
    this.act(id, "Checkout Branch", { root: this.root, target: refTarget(ref, d.remotes), ctx: menuCtx(d, this.repo().branches), refs: d.refs });
  }

  done({ id, root, label, ok, notices }) {
    request("action.seen", { id }).catch(() => {});
    this.busy.delete(root);
    if (this.waiting?.root === root && label === "Checkout Branch") { if (ok) this.toast({ title: this.waiting.text, level: "info" }); this.waiting = null; }
    for (const n of notices) this.toast(n);
    this.draw(); this.refresh();
  }

  async copy(text) {
    try { const t = await text; await copyText(t); this.toast({ title: "Copied", body: copiedSubject(t), level: "info" }); }
    catch (e) { this.toast({ title: "Copy failed", body: errorText(e), level: "error" }); }
  }

  toast({ title, body, level }) {
    const el = h("div", { class: `toast ${level}`, role: level === "info" ? "status" : "alert" }, h("strong", null, title), body && h("p", null, body),
      h("button", { "aria-label": "Close", onclick: () => el.remove() }, "✕"));
    this.toasts.append(el);
    while (this.toasts.children.length > 4) this.toasts.firstChild.remove();
    // An error stays until it is closed.
    if (level === "info") setTimeout(() => el.remove(), 2500);
  }

  key(e) {
    const d = this.data;
    if (!d || e.isComposing || e.metaKey || e.ctrlKey || e.altKey) return;
    const s = this.repo(), inside = e.target !== this.list.el; // a button in the details keeps ⏎
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      const delta = e.key === "ArrowDown" ? 1 : -1, at = s.selected ? d.index.get(s.selected) : undefined;
      const next = at === undefined ? d.index.get(this.list.firstVisible()) : Math.max(0, Math.min(d.rows.length - 1, at + delta));
      s.selected = d.rows[next]?.hash ?? null;
      this.pageFailed = false;
      this.draw(); this.list.show(s.selected);
      this.list.el.focus({ preventScroll: true });
    } else if (e.key === "Enter" && !inside && s.selected && !e.repeat) this.toggle(s.selected);
    else if (e.key === "Escape" && s.expanded) { s.expanded = null; this.draw(); this.list.el.focus({ preventScroll: true }); }
    else if (e.key === "/") this.header.input.focus();
    else return;
    e.preventDefault();
  }
}

new Panel();
