(() => {
  "use strict";
  const byId = id => document.getElementById(id);
  const entries = JSON.parse(byId("entries").textContent);
  byId("entries").remove();
  const main = document.querySelector("main");
  const loader = byId("loading");
  const cards = new Map();
  const pluginId = "siqgames";
  const post = (type, payload = {}) => parent.postMessage({ ...payload, source: "siq-plugin", pluginId, type }, "*");
  let init, menu, current, loadTimeout;
  const fa = () => init?.preferences?.lang !== "en";
  const t = (en, persian) => fa() ? persian : en;
  const num = n => n.toLocaleString(t("en-US", "fa-IR"));
  const tables = id => menu.tables.filter(row => row.gameId === id);
  const label = (id, text) => {
    byId(id).title = text;
    byId(id).setAttribute("aria-label", text);
  };

  function render() {
    if (!menu || !init) return;
    document.documentElement.lang = t("en", "fa");
    document.documentElement.dir = t("ltr", "rtl");
    byId("server").textContent = init.server.name;
    byId("coins").textContent = num(menu.coins || 0);
    byId("games").setAttribute("aria-label", t("Choose a game", "انتخاب بازی"));
    label("exit", t("Close games", "خروج از بازی‌ها"));
    label("expand", t("Fullscreen", "تمام صفحه"));
    label("language", t("فارسی", "English"));
    for (const item of entries) {
      const card = cards.get(item.id);
      const rows = tables(item.id);
      const mine = rows.some(r => r.seats.some(p => p.id === init.user.id));
      const count = rows.length;
      const players = item.players.replace("–", t("–", " تا ")).replace(/\d/g, n => num(Number(n)));
      card.querySelector(".meta").textContent = t(item.en + " for\u00a0" + players, item.fa + " · " + players + " نفره");
      card.querySelector(".play span").textContent = mine ? t("Resume","ادامه") : t("Play","بازی");
      card.querySelector(".tables").textContent = count ? t(count + (count === 1 ? " table" : " tables"), num(count) + " میز فعال") : "";
      card.classList.toggle("live", count > 0);
    }
    main.hidden = !!current;
  }

  function forward(data) {
    if (!current?.ready) return;
    const id = current.id;
    current.frame.contentWindow.postMessage({...data, pluginId:id, source:"siq-host"}, "*");
  }

  function sendMenu() {
    if (!menu || !current?.ready || current.seated) return;
    const {wallet,leaders,...common} = menu;
    forward({...common,tables:tables(current.id),...(current.id === "siqpoker" ? {wallet,leaders} : {})});
  }

  function unload() {
    clearTimeout(loadTimeout);
    const previous = current;
    current = undefined;
    previous?.frame.remove();
    loader.hidden = true;
    return previous?.id;
  }

  function back() {
    if (current?.seated || current?.pending) return;
    const id = unload();
    post("unloaded");
    render();
    cards.get(id)?.focus({preventScroll:true});
    post("sync");
  }

  function close() {
    unload();
    post("close");
  }

  function open(item) {
    if (current || !init || !menu) return;
    const frame = document.createElement("iframe");
    frame.setAttribute("sandbox","allow-scripts");
    frame.referrerPolicy = "no-referrer";
    frame.title = item.name;
    // No script survives a switch. The HTML comes only from local route
    // handlers, never from the menu response or a postMessage payload.
    frame.srcdoc = item.html;
    current = { id:item.id, frame, ready:false, seated:false, pending:false };
    main.hidden = true;
    byId("error").hidden = true;
    loader.querySelector("span").textContent = item.name + "…";
    byId("cancel").textContent = t("Back to games", "بازگشت به بازی‌ها");
    loader.hidden = false;
    loadTimeout = setTimeout(() => {
      back();
      byId("error").textContent = t("Could not open this game. Try again.", "بازی باز نشد، دوباره امتحان کن");
      byId("error").hidden = false;
    }, 15000);
    document.body.append(frame);
  }

  for (const item of entries) {
    const card = byId("card").content.firstElementChild.cloneNode(true);
    card.dataset.game = item.id;
    card.querySelector("img").src = "/activities/catalog/" + item.art + ".svg";
    card.querySelector(".title").textContent = item.name;
    card.onclick = () => open(item);
    cards.set(item.id, card);
    byId("games").append(card);
  }

  function prefer(preferences) {
    init.preferences = {...init.preferences, ...preferences};
    post("preferences", {preferences:init.preferences});
    render();
  }
  byId("language").onclick = () => prefer({lang:t("fa","en")});
  byId("expand").onclick = () => post("fullscreen");
  byId("exit").onclick = close;
  byId("cancel").onclick = back;
  window.addEventListener("keydown", e => {
    if (e.key === "Escape" && !current && !document.fullscreenElement) close();
  });

  function receive(event) {
    const data = event.data;
    if (event.source === parent && data?.source === "siq-host" && data.pluginId === pluginId) {
      if (data.type === "init") {
        clearInterval(retry);
        init = data;
      } else if (data.type === "menu") {
        menu = data;
        if (current) current.pending = false;
        if (!current) render();
        else sendMenu();
      } else if (data.type === "state") {
        if (current?.id !== data.gameId) return close();
        current.pending = false;
        current.seated = true;
        menu = undefined;
        forward(data);
      } else if (data.type === "error" || data.type === "preview") {
        if (data.type === "error" && current) current.pending = false;
        forward(data);
      }
      return;
    }
    if (!current || event.source !== current.frame.contentWindow || data?.source !== "siq-plugin" ||
        (data.pluginId && data.pluginId !== current.id)) return;
    switch (data.type) {
      case "ready":
        if (current.ready) return;
        clearTimeout(loadTimeout);
        loader.hidden = true;
        current.ready = true;
        forward({...init,hub:true});
        sendMenu();
        break;
      case "action":
        if (!current.ready || !data.command) return;
        current.pending = true;
        post("action", {revision:data.revision, command:{...data.command,gameId:current.id}});
        break;
      case "preferences": prefer(data.preferences); break;
      case "back": back(); break;
      case "close": close(); break;
      case "fullscreen": case "sync": case "notify": case "preview": case "watch_preview":
        post(data.type, data);
        break;
    }
  }
  const retry = setInterval(() => post("ready"), 1000);
  window.addEventListener("message", receive);
  window.addEventListener("pagehide", () => {
    clearInterval(retry);
    window.removeEventListener("message", receive);
    unload();
    init = menu = undefined;
  }, {once:true});
  post("ready");
})();
