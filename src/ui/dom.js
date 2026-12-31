// Small DOM helpers. Text only ever goes in as text nodes: names from a repository can't be markup.

/**
 * An element. `props`: class, title, on<event> handlers, `data`, `style` (an object), and any attribute.
 * @param {string} tag
 * @param {Record<string, any>|null} [props]
 * @param {...any} children nodes, strings, nested lists; null and false are skipped
 */
export function h(tag, props, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props ?? {})) {
    if (v == null || v === false) continue;
    if (k === "class") el.className = v;
    else if (k === "data") Object.assign(el.dataset, v);
    else if (k === "style") for (const [n, x] of Object.entries(v)) el.style.setProperty(n, x);
    else if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else if (k in el && typeof v !== "string") el[k] = v;
    else el.setAttribute(k, v === true ? "" : v);
  }
  el.append(...children.flat(Infinity).filter((c) => c != null && c !== false));
  return el;
}

const NS = "http://www.w3.org/2000/svg";
export function svg(tag, attrs, ...children) {
  const el = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs ?? {})) el.setAttribute(k, v);
  el.append(...children);
  return el;
}

/** Icons on a 16-unit grid: [tag, attributes] lists. */
const ICONS = {
  branch: [["circle", { cx: 4.5, cy: 3.5, r: 1.6 }], ["circle", { cx: 4.5, cy: 12.5, r: 1.6 }], ["circle", { cx: 11.5, cy: 4.5, r: 1.6 }], ["path", { d: "M4.5 5.1v5.8M11.5 6.1c0 3-7 2.4-7 4.8" }]],
  check: [["path", { d: "M3 8.5l3.2 3.2L13 4.8", "stroke-width": 2 }]],
  cloud: [["path", { d: "M4.5 12.5h7a2.75 2.75 0 0 0 .3-5.48A3.75 3.75 0 0 0 4.6 6.4 3.05 3.05 0 0 0 4.5 12.5z" }]],
  commit: [["circle", { cx: 8, cy: 8, r: 2.6 }], ["path", { d: "M1.5 8h3.9M10.6 8h3.9" }]],
  fetch: [["path", { d: "M8 2.5v8M4.5 7.5 8 11l3.5-3.5M3 13.5h10" }]],
  refresh: [["path", { d: "M13 8a5 5 0 1 1-1.5-3.6" }], ["path", { d: "M12 2v3h-3" }]],
  search: [["circle", { cx: 7, cy: 7, r: 4.25 }], ["path", { d: "M10.2 10.2 13.5 13.5" }]],
  spinner: [["circle", { cx: 8, cy: 8, r: 6, "stroke-opacity": 0.25, "stroke-width": 2 }], ["path", { d: "M8 2a6 6 0 0 1 6 6", "stroke-width": 2 }]],
  tag: [["path", { d: "M2.5 2.5h5.2l6 6-5.2 5.2-6-6z" }], ["circle", { cx: 5.5, cy: 5.5, r: 1, fill: "currentColor", stroke: "none" }]],
};

export function icon(name, size = 14) {
  return svg("svg", { class: `icon ${name}`, width: size, height: size, viewBox: "0 0 16 16", fill: "none", stroke: "currentColor", "stroke-width": 1.5, "stroke-linecap": "round", "stroke-linejoin": "round", "aria-hidden": "true" },
    ...ICONS[name].map(([t, a]) => svg(t, a)));
}

export const isDark = () => document.documentElement.classList.contains("dark");

/** Copy text. The older way still works where a frame may not use the clipboard API. */
export async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return; } catch { /* below */ }
  const before = document.activeElement;
  const area = h("textarea", { class: "offscreen", "aria-hidden": "true" });
  area.value = text;
  (document.querySelector("dialog[open]") ?? document.body).append(area);
  area.select();
  const ok = document.execCommand("copy");
  area.remove();
  before?.focus?.({ preventScroll: true });
  if (!ok) throw new Error("The clipboard isn't available");
}
