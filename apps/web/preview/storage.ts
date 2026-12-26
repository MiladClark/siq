// The iframe has an opaque origin. Settings belong only to this instance.
function ephemeralStorage(): Storage {
  const values = new Map<string, string>();
  return {
    get length() { return values.size; },
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => { values.set(key, String(value)); },
    removeItem: key => { values.delete(key); },
    key: index => Array.from(values.keys())[index] ?? null,
    clear: () => values.clear(),
  };
}
for (const key of ["localStorage", "sessionStorage"]) {
  Object.defineProperty(window, key, { value: ephemeralStorage() });
}
export const view = new URLSearchParams(location.search).get("view") ?? "chat";
