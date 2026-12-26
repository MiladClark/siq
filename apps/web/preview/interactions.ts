import { view } from "./storage";

// A guest can try the feature shown on this slide, without leaving it. Only the
// standalone preview imports this policy. The signed-in client keeps its own controls.
const settings = ".siq-settings-dialog .overscroll-contain";
const allowed: Record<string, string> = {
  chat: [
    ".siq-composer textarea", ".siq-composer button[type=submit]", "button[aria-label='Cancel reply']",
    ".siq-message button[aria-label^='React ']", ".siq-message button[title*='reacted by']",
    ".siq-message button[title='Reply']", ".siq-message button[title='Pin message']",
    ".siq-message button[title='Unpin message']",
  ].join(","),
  lounge: [
    ".siq-workspace-content .siq-btn-primary",
    ...["Mute", "Unmute", "Deafen", "Undeafen", "Leave"].map(name => `button[aria-label="${name}"]`),
  ].join(","),
  voice: `${settings} div:has(> [aria-label="Noise suppression engine"])`,
  share: ".studioBroadcast .overscroll-contain, [role=listbox]",
  roles: ".siq-settings-dialog > div .siq-nav-item, .siq-settings-dialog [role=switch]",
  profile: `${settings} > div > div:first-child`,
  appearance: `${settings} > div > div:first-child > div:nth-child(-n+3)`,
  music: [
    ".sqm-next-title", ".sqm-upcoming .sqm-item", ".sqm-result button",
    ".sqm-tools[role=status]", ".sqm-tabs button:nth-child(-n+2)",
    "#siq-music [aria-label='Open queue']", "#siq-music [aria-label='Volume']",
    "#siq-music [aria-label='Mute']", "#siq-music [aria-label='Unmute']",
  ].join(","),
};

const control = 'button, a, input, textarea, select, [tabindex]:not([tabindex="-1"]), [role=button], [role=slider]';
const scope = allowed[view];
function canUse(element: Element) {
  if (!scope || element.closest("[aria-label='Profile dock preview'], .siq-profile-dock")) return false;
  return !!element.closest(scope);
}

export function limitInteractions() {
  // Inert controls cannot take focus, open tooltips or respond to touch. Apply this
  // to new controls too, e.g. after joining a channel or switching to the queue.
  function update(node: Element) {
    if (node instanceof HTMLElement && node.matches(control)) node.inert = !canUse(node);
    node.querySelectorAll<HTMLElement>(control).forEach(el => { el.inert = !canUse(el); });
  }
  const observer = new MutationObserver(records => {
    for (const record of records) {
      for (const node of record.addedNodes) if (node instanceof Element) update(node);
    }
  });
  observer.observe(document.body, { childList: true, subtree: true });
  update(document.body);

  // Also guard non-button handlers (backdrops, member context menus and global shortcuts).
  function guard(event: Event) {
    const key = event instanceof KeyboardEvent ? event : null;
    if (key?.key === "Tab") {
      event.stopImmediatePropagation();
      return;
    }
    if (event.type !== "contextmenu" && !(key && (key.ctrlKey || key.metaKey || key.altKey)) &&
        event.target instanceof Element && canUse(event.target)) return;
    event.stopImmediatePropagation();
    if (event.type === "contextmenu" || event.type === "click") event.preventDefault();
  }
  for (const type of ["click", "dblclick", "contextmenu", "pointerdown", "mousedown", "keydown", "keyup", "dragstart"]) {
    window.addEventListener(type, guard, true);
  }
}
