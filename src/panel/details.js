// The details under an open row: a commit's message and files, or the uncommitted files.
import { h } from "../ui/dom.js";
import { fileCounts, absoluteDate, bodyLines, uncommittedGroups } from "../lib/details.js";

/** Files drawn at first; a button shows the rest. */
const FILES = 300;

const path = (f) => (f.from ? `${f.from} → ${f.path}` : f.path);

function fileList(files, open) {
  const box = h("div", { class: "files" });
  const line = (f) => h("button", { class: `file${f.conflict ? " conflict" : ""}`, title: path(f), onclick: () => open(f) },
    h("span", { class: `kind ${f.status}` }, f.status),
    // Long paths lose their middle folders, never the file's name.
    h("span", { class: "path" }, h("span", { class: "dir" }, path(f).slice(0, path(f).lastIndexOf("/") + 1)), h("span", { class: "name" }, path(f).slice(path(f).lastIndexOf("/") + 1))),
    "added" in f && h("span", { class: "counts" }, fileCounts(f)));
  box.append(...files.slice(0, FILES).map(line));
  if (files.length > FILES) {
    const more = h("button", { class: "file all", onclick: () => more.replaceWith(...files.slice(FILES).map(line)) }, `Show all ${files.length} files`);
    box.append(more);
  }
  return box;
}

export function uncommittedDetails(entries, open) {
  const g = uncommittedGroups(entries);
  const groups = [["Staged", g.staged], ["Changes", g.changes]].filter(([, files]) => files.length);
  return h("div", { class: "details" }, groups.length
    ? groups.map(([title, files]) => [h("div", { class: "group" }, `${title} (${files.length})`), fileList(files, open)])
    : h("div", { class: "note" }, "No changes"));
}

/**
 * @param {import("../lib/details.js").CommitDetail|null} detail
 * @param {{open: (file:any) => void, copy: (hash:string) => void, go: (hash:string) => void, subject: (hash:string) => string|null}} on
 */
export function commitDetails(detail, on) {
  if (!detail || detail.state === "loading") return h("div", { class: "details" }, h("div", { class: "note" }, "Loading…"));
  if (detail.state === "error") return h("div", { class: "details" }, h("div", { class: "note error" }, detail.error));
  const { info, files } = detail;
  const line = (name, ...value) => h("div", { class: "meta" }, h("span", { class: "key" }, name), h("span", { class: "value" }, value));
  const copy = h("button", { class: "link", title: "Copy", onclick: async () => {
    await on.copy(info.hash);
    hint.textContent = "Copied";
    setTimeout(() => { hint.textContent = "click to copy"; }, 1500);
  } }, h("span", { class: "mono" }, info.hash));
  const hint = h("span", { class: "hint" }, "click to copy");
  copy.append(hint);
  const body = bodyLines(info.body);
  return h("div", { class: "details" },
    line("Commit", copy),
    info.parents.map((p) => {
      const subject = on.subject(p);
      return line("Parent", subject === null ? [h("span", { class: "mono" }, p.slice(0, 7)), " not loaded"]
        : h("button", { class: "link", onclick: () => on.go(p) }, h("span", { class: "mono" }, p.slice(0, 7)), ` ${subject}`));
    }),
    line("Author", `${info.author} <${info.email}>`),
    line("Committer", `${info.committer} <${info.committerEmail}>`),
    line("Date", absoluteDate(info.date)),
    body.length > 0 && h("pre", { class: "body" }, body.join("\n")),
    h("div", { class: "group" }, `${files.length} file${files.length === 1 ? "" : "s"} changed`),
    fileList(files, on.open));
}
