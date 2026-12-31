// The right-click menu. ↑/↓ move, ⏎ runs, Esc or a press outside closes.
import { h } from "../ui/dom.js";
import { targetTitle } from "../lib/targets.js";

let close = () => {};
export const closeMenu = () => close();

/**
 * @param {{x:number, y:number, target:any, items:(any|"sep")[], choose:(item:any) => void, back:HTMLElement}} o
 */
export function openMenu({ x, y, target, items, choose, back }) {
  close();
  const run = (item) => { close(); choose(item); };
  const buttons = [];
  const menu = h("div", { class: "menu", role: "menu", tabindex: -1 },
    h("div", { class: "title", title: targetTitle(target) }, targetTitle(target)),
    items.map((it) => {
      if (it === "sep") return h("hr");
      const b = h("button", { role: "menuitem", class: it.danger ? "danger" : null, onclick: () => run(it), onpointermove: () => b.focus() }, it.label);
      buttons.push(b);
      return b;
    }));
  document.body.append(menu);
  const box = menu.getBoundingClientRect();
  menu.style.left = `${Math.max(4, Math.min(x, innerWidth - box.width - 4))}px`;
  menu.style.top = `${Math.max(4, Math.min(y, innerHeight - box.height - 4))}px`;
  const outside = (e) => { if (!menu.contains(e.target)) close(); };
  const gone = () => close();
  close = () => {
    close = () => {};
    const had = menu.contains(document.activeElement);
    menu.remove();
    removeEventListener("pointerdown", outside, true); removeEventListener("blur", gone); removeEventListener("resize", gone);
    if (had) back.focus({ preventScroll: true });
  };
  addEventListener("pointerdown", outside, true); addEventListener("blur", gone); addEventListener("resize", gone);
  menu.addEventListener("contextmenu", (e) => e.preventDefault());
  menu.addEventListener("keydown", (e) => {
    const at = buttons.indexOf(document.activeElement), n = buttons.length;
    if (e.key === "ArrowDown" || (e.key === "Tab" && !e.shiftKey)) buttons[(at + 1) % n].focus();
    else if (e.key === "ArrowUp" || e.key === "Tab") buttons[(at + n - (at < 0 ? 0 : 1)) % n].focus();
    else if (e.key === "Home") buttons[0].focus();
    else if (e.key === "End") buttons[n - 1].focus();
    else if (e.key === "Escape") close();
    else if (e.key !== "Enter" && e.key !== " ") return;
    else if (!e.repeat) return; // the button's own click; a held key must not run on
    e.preventDefault(); e.stopPropagation();
  });
  (buttons[0] ?? menu).focus({ preventScroll: true });
}
