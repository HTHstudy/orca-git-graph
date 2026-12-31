// The action dialogs, and the details of an annotated tag. ⏎ confirms and Esc cancels, except
// that anything destructive needs a click (or Space on its button).
import { h } from "../ui/dom.js";
import { errorText, readText, request } from "../ui/rpc.js";
import { initialValues, missingFields, cleanValues, parseTagDetails } from "../lib/targets.js";
import { absoluteDate } from "../lib/details.js";

function show(title, back, ...content) {
  const box = h("dialog", { class: "dialog", "aria-label": title }, h("header", null, h("h2", { title }, title), h("kbd", null, "Esc")), ...content);
  box.addEventListener("close", () => { box.remove(); back.focus({ preventScroll: true }); });
  document.body.append(box);
  box.showModal();
  return box;
}

/**
 * @param {{id:string, dialog:any, back:HTMLElement, submit:(values:any) => Promise<string|null>}} o
 *   submit: runs it; a text it returns is shown and the dialog stays.
 */
export function openDialog({ id, dialog, back, submit }) {
  const values = initialValues(dialog);
  let busy = false;
  const dangerous = () => Boolean(dialog.danger || values.force === true);
  const error = h("p", { class: "error", role: "alert" }), hint = h("span", { class: "hint" }, "Click to confirm");
  const ok = h("button", { type: "button", class: "primary", onclick: () => confirm() }, dialog.confirm);
  const cancel = h("button", { type: "button", onclick: () => box.close() }, "Cancel");
  const update = () => {
    ok.classList.toggle("danger", dangerous()); hint.hidden = !dangerous();
    ok.disabled = busy || missingFields(id, dialog, values).length > 0;
  };
  const set = (key, value) => { values[key] = value; error.textContent = ""; update(); };
  async function confirm() {
    if (busy || missingFields(id, dialog, values).length) return;
    busy = true; update();
    let problem;
    try { problem = await submit(cleanValues(dialog, values)); } catch (e) { problem = errorText(e); }
    busy = false;
    if (problem) { error.textContent = problem; update(); } else box.close();
  }
  const field = (f) => {
    const name = `f-${f.key}`;
    if (f.type === "text") {
      const input = h("input", { type: "text", id: name, spellcheck: "false", autocomplete: "off", oninput: () => set(f.key, input.value) });
      input.value = String(f.value ?? "");
      const pick = id === "archive" && f.key === "folder" && h("button", { type: "button", onclick: async () => {
        pick.disabled = true;
        try { const { folder } = await request("folder.pick", {}, 115000); if (folder) { input.value = folder; set(f.key, folder); } } catch (e) { error.textContent = errorText(e); }
        pick.disabled = false;
      } }, "Choose folder…");
      return h("div", { class: "field" }, h("label", { for: name }, f.label), h("div", { class: "line" }, input, pick));
    }
    if (f.type === "checkbox") return h("label", { class: "check" }, h("input", { type: "checkbox", checked: Boolean(f.value), onchange: (e) => set(f.key, e.target.checked) }), f.label);
    return h("fieldset", { class: f.type }, h("legend", null, f.label), f.options.map((o) =>
      h("label", { class: "check" }, h("input", { type: "radio", name, checked: o.value === f.value, onchange: () => set(f.key, o.value) }), o.label)));
  };
  const box = show(dialog.title, back, h("p", { class: "detail", title: dialog.detail }, dialog.detail), h("div", { class: "fields" }, dialog.fields.map(field)), error, h("footer", null, hint, cancel, ok));
  box.addEventListener("keydown", (e) => {
    if (e.key !== "Enter" || e.isComposing) return; // ⏎ that ends a Korean syllable is not a confirm
    if (e.target === cancel || (e.target.type === "button" && e.target !== ok)) return;
    e.preventDefault();
    if (!e.repeat && !dangerous()) confirm();
  });
  const first = box.querySelector("input[type=text]");
  if (first) { first.focus(); first.select(); } else if (dangerous()) cancel.focus(); else ok.focus();
  update();
}

export function openTag({ root, name, back }) {
  const body = h("div", { class: "tag-view" }, "Loading…");
  const box = show(`Tag ${name}`, back, body, h("footer", null, h("button", { type: "button", onclick: () => box.close() }, "Close")));
  request("tag.load", { root, name }).then(readText).then((out) => {
    const t = parseTagDetails(out, name);
    if (!t) throw new Error("Tag not found");
    const line = (k, v) => h("div", { class: "meta" }, h("span", { class: "key" }, k), h("span", { class: "value" }, v));
    body.replaceChildren(line("Tagger", t.email ? `${t.tagger} <${t.email}>` : t.tagger), line("Date", t.date ? absoluteDate(t.date) : ""),
      line("Commit", h("span", { class: "mono" }, t.commit.slice(0, 10))), h("pre", { class: "body" }, t.message));
  }).catch((e) => { body.replaceChildren(h("p", { class: "error" }, errorText(e))); });
}
