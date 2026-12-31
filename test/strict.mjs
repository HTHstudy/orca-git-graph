// Orca checks everything that crosses it: a value JSON has no word for, even an undefined
// property, makes it refuse the whole message. Its error reads just like this one.
export function strict(value, name = "input") {
  const ok = (v) => v === null || typeof v === "string" || typeof v === "boolean" || Number.isFinite(v)
    || (Array.isArray(v) ? v.every(ok) : typeof v === "object" && Object.values(v).every(ok));
  if (!ok(value)) throw new Error(`${name}: Invalid input`);
  return value;
}
