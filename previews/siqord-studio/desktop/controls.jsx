import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { Minus, Copy, Square, X } from "lucide-react";
import { installWindowDrag } from "../../../apps/desktop-native/src/lib/window-drag";
const call = (name) => window.__TAURI_INTERNALS__.invoke("plugin:window|" + name, { label: "main" });
function Controls() {
  const [maximized, setMaximized] = useState(false);
  useEffect(() => {
    const update = () =>
      call("is_maximized")
        .then(setMaximized)
        .catch(() => {});
    update();
    addEventListener("resize", update);
    const detach = installWindowDrag();
    return () => {
      removeEventListener("resize", update);
      detach();
    };
  }, []);
  const actions = [
    ["minimize", "Minimize", Minus],
    ["toggle_maximize", maximized ? "Restore" : "Maximize", maximized ? Copy : Square],
    ["close", "Close", X],
  ];
  return actions.map(([cmd, label, Icon]) => (
    <button type="button" key={cmd} title={label} aria-label={label} onClick={() => call(cmd)}>
      <Icon size={cmd === "toggle_maximize" ? 14 : 18} strokeWidth={1.7} />
    </button>
  ));
}
const tools = document.getElementById("windowTools");
const mark = () => {
  const header = document.querySelector(".studioTop");
  if (header && !header.hasAttribute("data-tauri-drag-region")) {
    header.setAttribute("data-tauri-drag-region", "deep");
    header.querySelector(".studioTools")?.setAttribute("data-tauri-drag-region", "false");
    header.querySelector(".siq-header-slot")?.setAttribute("data-tauri-drag-region", "false");
  }
};
new MutationObserver(mark).observe(document.getElementById("root"), { childList: true, subtree: true });
mark();
createRoot(tools).render(<Controls />);
