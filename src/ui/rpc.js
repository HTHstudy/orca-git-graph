// Asking the plugin's worker.

/** Orca refuses a whole message for one undefined property; JSON simply leaves it out. */
export const plain = (value) => JSON.parse(JSON.stringify(value));

/** @returns {Promise<any>} */
export const request = (name, input = {}, timeoutMs = 60000) => orca.plugin.request(name, plain(input), { timeoutMs });

/** A text the worker handed over: whole, or held there in parts. */
export async function readText(t) {
  if ("text" in t) return t.text;
  const part = (index) => request("text.read", { token: t.token, index });
  const head = await Promise.all(Array.from({ length: t.parts - 1 }, (_, i) => part(i)));
  return head.join("") + await part(t.parts - 1); // the worker lets go of it at the last part
}

export const errorText = (e) => String(e?.message ?? e);
