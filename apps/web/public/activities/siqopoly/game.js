(() => {
  "use strict";
  const { TILES, GROUP_COLORS, MAX_PLAYERS, TURN_MS, AUCTION_MS } = JSON.parse(document.getElementById("config").textContent);
  const I18N = {
    en: {
      title: "siqopoly",
      roll: "Roll Dice",
      buy: "Buy",
      auction: "Auction",
      endTurn: "End Turn",
      trade: "Trade",
      bankrupt: "Bankrupt",
      payJail: "Pay $50 Bail",
      useCard: "Use Jail Card",
      start: "Start Game",
      join: "Join Table",
      addBot: "Add bot",
      leave: "Leave",
      reset: "New Match",
      players: "Players",
      log: "Match Log",
      waiting: "Waiting for host…",
      yourTurn: "Your turn",
      turnOf: (n) => n + "'s turn",
      bid: "Bid",
      pass: "Pass",
      highBid: "Highest bid",
      noBids: "No bids yet",
      build: "Build House",
      upgradeHotel: "Upgrade Hotel",
      sell: "Sell Building",
      mortgage: "Mortgage",
      unmortgage: "Unmortgage",
      owner: "Owner",
      bank: "Bank",
      mortgaged: "Mortgaged",
      baseRent: "Base Rent",
      monopolyRent: "Full Set (2×)",
      house: "House",
      hotel: "Hotel",
      close: "Close",
      cancel: "Cancel",
      inJail: "In Jail",
      doublesAgain: "Doubles! Roll again.",
      debtTitle: "You owe",
      debtHelp: "Sell buildings, mortgage properties, or declare bankruptcy.",
      sendTrade: "Send Offer",
      accept: "Accept",
      decline: "Decline",
      tradeWith: "Trade with",
      youOffer: "You offer",
      youWant: "You want",
      cash: "Cash",
      winner: "Winner",
      fullscreen: "Fullscreen",
      chance: "Surprise",
      treasure: "Treasure",
      soloHint: "Add a bot or wait for friends to join",
      extraRoll: "Extra roll",
    },
    fa: {
      title: "siqopoly",
      roll: "تاس بنداز",
      buy: "خرید",
      auction: "مزایده",
      endTurn: "پایان نوبت",
      trade: "معامله",
      bankrupt: "ورشکستگی",
      payJail: "پرداخت ۵۰$ وثیقه",
      useCard: "کارت آزادی",
      start: "شروع بازی",
      join: "پیوستن",
      addBot: "افزودن ربات",
      leave: "خروج",
      reset: "بازی جدید",
      players: "بازیکنان",
      log: "رویدادها",
      waiting: "منتظر شروع توسط میزبان…",
      yourTurn: "نوبت توئه",
      turnOf: (n) => "نوبت " + n,
      bid: "پیشنهاد",
      pass: "انصراف",
      highBid: "بالاترین پیشنهاد",
      noBids: "هنوز پیشنهادی نیست",
      build: "ساخت خانه",
      upgradeHotel: "ساخت هتل",
      sell: "فروش ساختمان",
      mortgage: "رهن",
      unmortgage: "آزادسازی رهن",
      owner: "مالک",
      bank: "بانک",
      mortgaged: "در رهن",
      baseRent: "اجاره پایه",
      monopolyRent: "ست کامل (۲×)",
      house: "خانه",
      hotel: "هتل",
      close: "بستن",
      cancel: "لغو",
      inJail: "در زندان",
      doublesAgain: "جفت! دوباره تاس بنداز.",
      debtTitle: "بدهی تو",
      debtHelp: "ساختمان بفروش، ملک رهن بگذار یا اعلام ورشکستگی کن.",
      sendTrade: "ارسال پیشنهاد",
      accept: "قبول",
      decline: "رد",
      tradeWith: "معامله با",
      youOffer: "پیشنهاد تو",
      youWant: "درخواست تو",
      cash: "پول",
      winner: "برنده",
      fullscreen: "تمام‌صفحه",
      chance: "شانس",
      treasure: "گنجینه",
      soloHint: "ربات اضافه کن یا منتظر دوستات بمون",
      extraRoll: "تاس دوباره",
    },
  };

  function flagSvg(code) {
    if (!code) return "";
    const map = {
      IR: '<rect width="18" height="4" fill="#239f40"/><rect y="4" width="18" height="4" fill="#fff"/><rect y="8" width="18" height="4" fill="#da0000"/>',
      BR: '<rect width="18" height="12" fill="#16a34a"/><polygon points="9,1.5 16,6 9,10.5 2,6" fill="#facc15"/><circle cx="9" cy="6" r="2.2" fill="#2563eb"/>',
      ES: '<rect width="18" height="12" fill="#dc2626"/><rect y="3" width="18" height="6" fill="#facc15"/>',
      IT: '<rect width="6" height="12" fill="#16a34a"/><rect x="6" width="6" height="12" fill="#f8fafc"/><rect x="12" width="6" height="12" fill="#dc2626"/>',
      DE: '<rect width="18" height="4" fill="#111827"/><rect y="4" width="18" height="4" fill="#dc2626"/><rect y="8" width="18" height="4" fill="#facc15"/>',
      FR: '<rect width="6" height="12" fill="#2563eb"/><rect x="6" width="6" height="12" fill="#f8fafc"/><rect x="12" width="6" height="12" fill="#dc2626"/>',
      JP: '<rect width="18" height="12" fill="#f8fafc"/><circle cx="9" cy="6" r="3.3" fill="#dc2626"/>',
      GB: '<rect width="18" height="12" fill="#1d4ed8"/><path d="M0 0 L18 12 M18 0 L0 12" stroke="#fff" stroke-width="2.2"/><path d="M0 0L18 12M18 0L0 12" stroke="#dc2626" stroke-width=".7"/><path d="M9 0 V12 M0 6 H18" stroke="#fff" stroke-width="3.2"/><path d="M9 0 V12 M0 6 H18" stroke="#dc2626" stroke-width="1.8"/>',
      US: '<rect width="18" height="12" fill="#fff"/><path stroke="#be123c" stroke-width=".94" d="M0 .46h18M0 2.31h18M0 4.15h18M0 6h18M0 7.85h18M0 9.69h18M0 11.54h18"/><rect width="8" height="6.46" fill="#1e3a8a"/><path stroke="white" stroke-width=".34" stroke-dasharray=".35 1" d="M.5 .7h7.5M1.2 2h6M.5 3.2h7.5M1.2 4.5h6M.5 5.8h7.5"/>',
    };
    const inner = map[code];
    if (!inner) return "";
    return '<svg aria-hidden="true" width="14" height="9" viewBox="0 0 18 12" style="border-radius:2px;box-shadow:0 0 0 0.5px rgba(0,0,0,.25);flex-shrink:0">' + inner + '</svg>';
  }

  function tileGridPos(id) {
    if (id <= 10) return { row: 11, col: 11 - id, side: id === 0 || id === 10 ? "corner" : "side-bottom" };
    if (id <= 20) return { row: 11 - (id - 10), col: 1, side: id === 20 ? "corner" : "side-left" };
    if (id <= 30) return { row: 1, col: 1 + (id - 20), side: id === 30 ? "corner" : "side-top" };
    return { row: 1 + (id - 30), col: 11, side: "side-right" };
  }

  function esc(s) {
    return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  }

  const root = document.querySelector("#root");
  const sheet = document.querySelector("#sheet");
  const notice = document.querySelector("#toast");
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  let lang = "fa", sound = true, hub = false, me, state, revision = -1, clockOffset = 0;
  let busy = false, moving = false, leaving = false, timer, toastTimer, audio, view, draft, queuedState;
  let trigger, throwStarted, menu, serverName, tableSlot;
  let preview, previewHeartbeat, remoteGhost, watching = false;
  const tr = () => I18N[lang];
  const txt = (en, fa) => lang === "fa" ? fa : en;
  const title = tile => txt(tile.nameEn, tile.nameFa);
  const player = id => state.players.find(p => p.id === id);
  const mine = () => player(me.id);
  const current = () => state.players[state.turnIndex];
  const host = () => state.hostId === me.id;
  const seated = () => mine() && !mine().bankrupt;
  const turnDeadline = () => state.turnEndsAt ?? state.turnStartedAt + TURN_MS;
  const canTrade = () => now() < turnDeadline() && state.phase === "playing" && current() === mine() && seated() &&
    state.hasRolled && state.pendingBuyTileId === null && !state.auction && !state.debt && !state.trade;
  const canCounter = () => seated() && state.trade?.toId === me.id && now() < state.trade.endsAt;
  const counterTitle = () => txt("Counteroffer","پیشنهاد متقابل");
  const tradable = tile => !tile.group || !TILES.some(x => x.group === tile.group && state.properties[x.id]?.houses);
  const turnClock = () => {
    const description = state.trade ? txt("Turn paused","زمان نوبت متوقف شده")
      : state.auction ? tr().auction : txt("Time left","زمان باقی‌مانده");
    return `<span class="turn-clock time-track" role="progressbar" aria-label="${description}"><i></i></span>`;
  };
  const tradeClock = () => `<span class="trade-clock time-bar" dir="ltr" role="progressbar" aria-label="${txt("Response time","مهلت پاسخ به معامله")}">
    <time></time><span class="time-track"><i></i></span></span>`;
  const money = n => `<bdi dir="ltr">$${n.toLocaleString("en")}</bdi>`;
  const name = p => `<bdi>${esc(p?.name)}</bdi>`;
  const label = (p) => p.id === me.id ? tr().yourTurn : tr().turnOf(name(p));
  const now = () => Date.now() + clockOffset;
  const post = (type, data = {}) => parent.postMessage({ source: "siq-plugin", type, ...data }, "*");
  const specialColors = {
    go: "#ffba53", jail: "#ffcfaa", go_to_jail: "#ffcfaa", parking: "#d4edf1",
    airport: "#d4edf1", utility: "#a4dbef", tax: "#f5d9b1", chance: "#ffd279", treasure: "#8ce5d0",
  };
  const swatch = tile => GROUP_COLORS[tile.group] || specialColors[tile.kind];
  // Choose the higher contrast between white and near-black in linear sRGB.
  function luminance(hex) {
    const [r, g, b] = hex.slice(1).match(/../g).map(pair => {
      const c = parseInt(pair, 16) / 255;
      return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  }
  const darkInk = "#08141a";
  function palette(tile) {
    const color = swatch(tile);
    const light = luminance(color) + 0.05;
    const ink = light / (luminance(darkInk) + 0.05) >= 1.05 / light ? darkInk : "#fff";
    return `--band:${color};--text:${ink}`;
  }
  const buttons = (action, text, cls = "", disabled = false) =>
    `<button class="btn ${cls}" data-act="${action}" ${disabled ? "disabled" : ""}>${text}</button>`;
  const ui = (action, text, cls = "") => `<button class="btn ${cls}" data-ui="${action}">${text}</button>`;
  function avatarSource(p) {
    const src = p.id === me.id && me.avatarUrl !== undefined ? me.avatarUrl : p.avatarUrl;
    if (!src || p.isBot) return "";
    try {
      const url = new URL(src, location.href);
      if (url.origin === location.origin && url.pathname.startsWith("/api/uploads/")) return url.href;
      if (url.protocol === "https:" && (url.hostname.endsWith(".public.blob.vercel-storage.com") ||
          ["cdn.discordapp.com", "media.discordapp.net"].includes(url.hostname))) return url.href;
    } catch { /* Use initials for malformed profile photos. */ }
    return "";
  }
  function token(p) {
    const src = avatarSource(p);
    const words = p.name.trim().split(/\s+/);
    const initials = words.length > 1 ? words.slice(0,2).map(w => Array.from(w)[0]).join("") :
      Array.from(words[0]).slice(0,2).join("");
    return `<span class="token" aria-hidden="true" style="--ink:${esc(p.color)}">
      <span class="portrait">${p.isBot ? icon("bot") : esc(initials.toUpperCase() || "?")}</span>
      ${src ? `<img src="${esc(src)}" alt="" draggable="false" referrerpolicy="no-referrer">` : ""}
    </span>`;
  }
  document.addEventListener("error", event => {
    if (event.target.matches?.(".token img")) event.target.remove();
  }, true);


  function messageText(text) {
    return String(text ?? "").replace(/[!?؟]+/g, "").trimEnd().replace(/[.۔]+$/, "");
  }

  function toast(text) {
    notice.textContent = messageText(text);
    notice.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { notice.hidden = true; }, 3500);
  }

  // One audio graph per table. Schedule impacts on the audio clock so dice
  // and coin bounces stay spaced correctly even on a busy animation frame.
  let noise;
  const voices = new Set();
  function unlockAudio() {
    if (!sound || !window.AudioContext) return;
    try {
      if (!audio) {
        audio = new AudioContext();
        noise = audio.createBuffer(1, Math.ceil(audio.sampleRate * 0.3), audio.sampleRate);
        const samples = noise.getChannelData(0);
        for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
      }
      if (audio.state === "suspended") void audio.resume().catch(() => {});
    } catch {
      // Audio may be disabled by the embedding browser.
      audio = null;
    }
  }
  function silence() {
    for (const source of voices) source.stop();
    voices.clear();
  }
  document.addEventListener("visibilitychange", () => { if (document.hidden) silence(); });

  function effect(kind, delay = 0) {
    if (!audio || audio.state !== "running" || !sound || document.hidden) return;
    const time = audio.currentTime + delay;
    function pulse(type, at, hz, endHz, length, level) {
      const start = time + at;
      const source = type === "noise" ? audio.createBufferSource() : audio.createOscillator();
      const gain = audio.createGain();
      let output = source;
      if (type === "noise") {
        source.buffer = noise;
        output = audio.createBiquadFilter();
        output.type = "bandpass";
        output.Q.value = 0.85;
        source.connect(output);
      } else source.type = type;
      output.frequency.setValueAtTime(hz, start);
      output.frequency.exponentialRampToValueAtTime(endHz, start + length);
      gain.gain.setValueAtTime(0, start);
      gain.gain.linearRampToValueAtTime(level, start + 0.003);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + length);
      output.connect(gain).connect(audio.destination);
      voices.add(source);
      source.onended = () => voices.delete(source);
      source.start(start);
      source.stop(start + length);
    }
    function knock(at, hz, level) {
      pulse("noise", at, hz * 5, hz * 2, 0.042, level);
      pulse("triangle", at, hz, hz * 0.68, 0.09, level);
    }
    function metal(at, hz, level) {
      pulse("sine", at, hz, hz * 0.99, 0.27, level);
      pulse("sine", at, hz * 2.64, hz * 2.61, 0.12, level * 0.28);
    }
    switch (kind) {
      case "dice":
        [0, 0.034, 0.168, 0.185, 0.255, 0.28, 0.30, 0.33].forEach((at, i) =>
          knock(at, 510 + Math.random() * 330, 0.095 - i * 0.007));
        break;
      case "step": knock(0, 320 + Math.random() * 30, 0.04); break;
      case "land": knock(0, 238, 0.08); knock(0.045, 360, 0.035); break;
      case "paper":
        pulse("noise", 0, 850, 6200, 0.19, 0.12);
        pulse("noise", 0.075, 4400, 950, 0.15, 0.08);
        break;
      case "close": pulse("noise", 0, 3000, 570, 0.14, 0.07); break;
      case "coins":
        metal(0, 1460, 0.052); metal(0.066, 1930, 0.043); metal(0.15, 1710, 0.03);
        break;
      case "pay":
        metal(0, 1100, 0.038); knock(0.085, 225, 0.065);
        break;
      case "build":
        knock(0, 380, 0.09); knock(0.11, 340, 0.085); knock(0.23, 260, 0.09);
        break;
      case "auction": knock(0, 172, 0.11); knock(0.145, 175, 0.1); break;
      case "bid": metal(0, 1340, 0.04); break;
      case "jail":
        [0, 0.04, 0.08].forEach((at, i) => metal(at, 635 + i * 41, 0.04));
        knock(0.18, 110, 0.12);
        break;
      case "turn": metal(0, 810, 0.065); metal(0.105, 1215, 0.035); break;
      case "join": pulse("sine", 0, 360, 980, 0.17, 0.064); break;
      case "error": pulse("triangle", 0, 225, 90, 0.24, 0.073); break;
      case "finish":
        pulse("noise", 0, 480, 3500, 0.24, 0.15);
        for (let i = 0; i < 10; i++) metal(i * 0.055, 1250 + Math.random() * 970, 0.031);
        break;
      default: knock(0, 440, 0.047);
    }
  }

  // Use confirmed state changes, including moves by bots and other players.
  function tableSounds(prev, delay) {
    if (!prev) return;
    const play = kind => effect(kind, delay);
    if (state.phase !== prev.phase) {
      return play(state.phase === "finished" ? "finish" : state.phase === "playing" ? "turn" : "paper");
    }
    if (state.players.length !== prev.players.length) {
      return play(state.players.length > prev.players.length ? "join" : "close");
    }
    if (state.phase !== "playing") return;
    if (state.lastCard && state.lastCard.ts !== prev.lastCard?.ts) {
      play("paper");
      delay += 0.16;
    }
    if (state.auction && !prev.auction) return play("auction");
    if (state.auction && state.auction.currentBid !== prev.auction?.currentBid) return play("bid");
    if (state.trade && state.trade.id !== prev.trade?.id) return play("paper");
    if (current().id !== prev.players[prev.turnIndex]?.id) {
      play(current().id === me.id ? "turn" : "land");
    }
    if (state.players.some((p,i) => p.inJail && !prev.players[i]?.inJail)) return play("jail");
    if (state.debt && !prev.debt) return play("error");
    for (const [id, prop] of Object.entries(state.properties)) {
      const before = prev.properties[id];
      if (prop.ownerId !== before?.ownerId) return play("coins");
      if (prop.houses > before.houses) return play("build");
      if (prop.houses < before.houses || prop.mortgaged !== before.mortgaged) return play("pay");
    }
    const prior = prev.players.find(p => p.id === me.id);
    const self = mine();
    if (prior && self && self.cash !== prior.cash) play(self.cash > prior.cash ? "coins" : "pay");
  }

  function send(command, button) {
    if (leaving || moving || busy || (!state && !menu)) return;
    busy = true;
    clearTimeout(timer);
    root.setAttribute("aria-busy", "true");
    trigger = button;
    trigger?.setAttribute("aria-busy", "true");
    post("action", { command, revision });
    if (command.action === "roll" && !document.hidden && !reduced.matches) {
      throwStarted = performance.now();
      root.classList.add("rolling");
      effect("dice");
      void window.siqDice.roll(root, { preview: true });
    }
  }

  function clearPending() {
    const elapsed = throwStarted === undefined ? 0 : performance.now() - throwStarted;
    trigger?.removeAttribute("aria-busy");
    trigger = throwStarted = undefined;
    root.classList.remove("rolling");
    root.removeAttribute("aria-busy");
    busy = false;
    return elapsed;
  }

  const symbols = {
    fullscreen: "M4 9V4h5m6 0h5v5M4 15v5h5m6 0h5v-5",
    estate: "M3 11l9-8 9 8v10h-7v-7h-4v7H3z",
    airport: "M12 3v17M3 14l9-6 9 6M8 22l4-3 4 3",
    bot: "M12 3v4m-2-4h4M6 7h12q3 0 3 3v7q0 3-3 3H6q-3 0-3-3v-7q0-3 3-3M8 12v2m8-2v2m-6 3h4",
    go: "M20 12H4m7-7-7 7 7 7", jail: "M3 4h18M3 20h18M6 4v16M12 4v16M18 4v16",
    parking: "M8 20V4h6a5 5 0 0 1 0 10H8", go_to_jail: "M12 2 3 6v5q0 7 9 11 9-4 9-11V6zM9 12l2 2 4-5",
    chance: "M7 8c0-7 11-7 11 0 0 5-6 4-6 8m0 4v.1",
    treasure: "M2 9l5-6h10l5 6-10 12zM2 9h20M8 9l4 12 4-12-4-6z",
    tax: "M5 19 19 5M9 7a2 2 0 1 1-4 0 2 2 0 1 1 4 0M19 17a2 2 0 1 1-4 0 2 2 0 1 1 4 0",
    utility: "M14 2 4 14h7l-1 8 10-12h-7z", water: "M12 2Q5 10 5 15a7 7 0 0 0 14 0Q19 10 12 2Z",
    volume: "M3 9h4l5-5v16l-5-5H3zM16 9q3 3 0 6M19 5q6 7 0 14",
    mute: "M3 9h4l5-5v16l-5-5H3zM16 10l5 5m-5 0 5-5",
    exit: "M10 4H4v16h6m-1-8h12m-5-5 5 5-5 5", close: "M5 5l14 14M19 5 5 19",
    eye: "M2 12Q12 -3 22 12Q12 27 2 12ZM15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0",
    plus: "M5 12h14M12 5v14", cards:"M8 5h11v16H8zM5 17 2 5l11-3",
    info:"M12 8v.2m0 3v5m10-4a10 10 0 1 1-20 0 10 10 0 1 1 20 0",
    history: "M3 11a9 9 0 1 1 2 7M3 4v7h7M12 7v5l4 2", expand: "M6 15l6-6 6 6",
    trade: "M3 8h18l-5-5M21 16H3l5 5", flag: "M5 22V3q4-2 8 0t7 0v11q-4 2-7 0t-8 0",
  };
  const icon = key => `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true"><path d="${symbols[key]}"/></svg>`;
  const tool = (id, desc, key) => `<button class="tool" data-ui="${id}" title="${desc}" aria-label="${desc}">${icon(key)}</button>`;

  // Walls and roofs share a local 3D coordinate system, scaled to the tile or scene.
  function building(hotel = false) {
    return `<span class="model ${hotel ? "hotel" : ""}" aria-hidden="true"><span class="structure">
      <i class="wall front"></i><i class="wall side"></i><i class="wall back"></i><i class="wall left"></i>
      ${hotel ? '<i class="cap"></i><i class="sign"></i>' : '<i class="gable"></i><i class="roof"></i><i class="roof far"></i>'}
    </span></span>`;
  }

  function die(n) {
    return `<span class="die" role="img" aria-label="${n}"><canvas data-value="${n}"></canvas></span>`;
  }

  function city() {
    return `<div class="city" dir="ltr" aria-hidden="true">
      <span class="island"></span>${building()}${building(true)}${building()}
      ${die(5)}${die(3)}<i>✦</i><i>✦</i><i>✦</i>
    </div>`;
  }

  // The full name stays on the deed, tooltip and accessible label. Only
  // long board labels need a second form when the table is narrow.
  const shortLabels = {
    en: { 1:"SSA", 6:"VLC", 8:"MAD", 9:"BCN", 16:"HAM", 18:"MUC", 20:"Park",
      23:"MRS", 26:"OSA", 31:"MAN", 32:"EDI", 34:"LDN", 39:"NYC" },
    fa: { 1:"سالوا", 6:"والنس", 9:"بارسا", 37:"ال‌ای" },
  };
  function fitTileLabels() {
    const labels = [...root.querySelectorAll(".place:has(.abbreviation)")];
    const compact = labels.map(el => el.firstElementChild.scrollWidth + 1 > el.clientWidth);
    labels.forEach((el, i) => el.classList.toggle("compact", compact[i]));
  }
  const boardResize = new ResizeObserver(fitTileLabels);
  document.fonts.addEventListener("loadingdone", fitTileLabels);

  function tileHtml(tile) {
    const { id, kind, group } = tile;
    const { row, col, side } = tileGridPos(id);
    const prop = state.properties[id];
    const owner = player(prop?.ownerId);
    const ownerLabel = owner ? ` · ${tr().owner} ${esc(owner.name)}` : "";
    const occupants = state.phase === "lobby" ? [] : state.players.filter(p => !p.bankrupt && p.position === id);
    const active = state.phase === "playing" && occupants.includes(current());
    const landmark = icon(id === 28 ? "water" : kind);
    const tileLabel = ({4:txt("Tax","مالیات"),12:txt("Power","برق"),28:txt("Water","آب"),37:txt("L.A.","لس‌آنجلس"),38:txt("Luxury","لوکس"),10:txt("Jail","زندان"),20:txt("Parking","پارکینگ"),30:txt("Arrest","بازداشت"),5:"JFK",15:"LHR",25:"FRA",35:"HND"})[id] ?? title(tile);
    const short = shortLabels[lang][id];
    return `<button data-tile="${id}" ${owner ? `data-owner="${esc(owner.id)}"` : ""} title="${title(tile)}${ownerLabel}" aria-label="${tileLabel}${ownerLabel} ${tile.price ? "$"+tile.price : tile.taxAmount ? "$"+tile.taxAmount : ""} ${title(tile) === tileLabel ? "" : title(tile)} ${prop?.houses === 5 ? tr().hotel : prop?.houses ? prop.houses+" "+tr().house : ""} ${occupants.map(p=>esc(p.name)).join(", ")}"
      class="tile ${side} ${kind} ${active ? "active" : ""} ${prop?.mortgaged ? "mortgaged" : ""}"
      style="grid-area:${row}/${col};${palette(tile)};--owner:${esc(owner?.color || "transparent")}">
      ${group ? "" : landmark}
      <span class="place" dir="auto">${short ? `<span>${tileLabel}</span><span class="abbreviation">${short}</span>` : tileLabel}</span>
      ${tile.price || tile.taxAmount ? `<span class="price">${money(tile.price || tile.taxAmount)}</span>` : ""}
      ${owner ? '<span class="owned"></span>' : ""}
      ${prop?.houses ? `<span class="buildings">${prop.houses === 5 ? building(true) : building().repeat(prop.houses)}</span>` : ""}
      <span class="pieces">${occupants.map(p => `<span data-piece="${esc(p.id)}" class="piece ${active && p === current() ? "turn" : ""}" title="${esc(p.name)}">${token(p)}</span>`).join("")}</span>
    </button>`;
  }

  function controls(inGame) {
    const language = txt("فارسی", "English");
    return `<div class="game-tools">
      ${inGame ? tool("leave", tr().leave, "exit") : ""}
      ${tool("fullscreen",tr().fullscreen,"fullscreen")}
      ${tool("sound",sound ? txt("Mute","قطع صدا") : txt("Unmute","وصل صدا"), sound ? "volume" : "mute")}
      <button class="tool lang" data-ui="lang" title="${language}" aria-label="${language}">${flagSvg(txt("IR","US"))}</button>
    </div>`;
  }

  function mainMenu() {
    const { tables, limit } = menu;
    const full = tables.length >= limit;
    const own = tables.find(table => table.seats.some(s => s.id === me.id));
    const rows = tables.map(table => {
      const resume = own === table;
      const packed = table.seats.length >= table.capacity;
      const available = resume || (!own && table.status === "lobby" && !packed);
      const label = resume ? txt("Resume","ادامه") : table.status === "finished" ? txt("Finished","تمام شده")
        : table.status !== "lobby" ? txt("In play","در حال بازی") : packed ? txt("Lobby full","لابی پره") : txt("Join","پیوستن");
      return `<button class="room" data-join="${esc(table.instanceId)}" ${available ? "" : "disabled"}>
        <span class="room-info">
          <strong>${txt("Table","میز")} ${table.slot}</strong>
          <span class="roster" dir="ltr">${table.seats.map(token).join("")}</span>
        </span>
        <span class="room-count" dir="ltr">${table.seats.length}/${table.capacity}</span>
        <span class="room-action">${label}</span>
      </button>`;
    }).join("");
    return `<section class="menu" dir="${document.documentElement.dir}">
      <div class="menu-content">
        <div class="menu-brand">
          <div class="skyline">${city()}</div>
          <h1 dir="ltr">siq<span>opoly</span></h1>
          <small class="siq-coins"><bdi>${Number(menu.coins||0)} SiqCoin</bdi> · ${txt("Win +100 · Spend in Master Poker","برد ۱۰۰ سکه · تبدیل در مستر پوکر")}</small>
          <div class="menu-choices">
            ${own ? `<button class="btn primary" data-join="${esc(own.instanceId)}">${txt("Resume table","ادامهٔ میز")} ${own.slot}</button>` : buttons("create", txt("Create table","ساخت میز"), "primary", full)}
            ${full ? `<small role="status">${txt("All tables are full.","تمام میزها پره")}</small>` : ""}
            ${hub ? ui("all_games", icon("cards") + txt("All games","همهٔ بازی‌ها"), "quiet") : ""}
            ${ui("exit_game", icon("exit") + txt("Exit game","خروج از بازی"), "quiet")}
          </div>
          ${controls(false)}
        </div>
        <section class="directory">
          <div class="directory-heading">
            <div><small dir="auto">${esc(serverName)}</small><h2>${txt("Server lobbies","لابی‌های سرور")}</h2></div>
            <span dir="ltr">${tables.length} / ${limit}</span>
          </div>
          ${rows || `<div class="no-rooms">
            <span class="table-icon">${icon("estate")}</span>
            <strong>${txt("No tables yet","هنوز میزی ساخته نشده")}</strong>
            <small>${txt("Create a table to invite your server.","اولین میز رو بساز تا بقیه بتونن وارد بشن.")}</small>
          </div>`}
          <small class="room-limit">${txt("Up to ","حداکثر ")}${MAX_PLAYERS} ${txt("players per table","نفر در هر میز")}</small>
        </section>
      </div>
    </section>`;
  }

  function exitPrompt() {
    const title = txt("Leave table?", "خروج از میز");
    return `<h2 id="sheet-title">${title}</h2>
      <p>${txt("Your seat will be released. Return to the main menu or exit the game?", "جایگاهت آزاد می‌شه. به منوی اصلی برمی‌گردی یا از بازی خارج می‌شی؟")}</p>
      <div class="exit-options">
        ${ui("leave_table",icon("estate")+(hub ? txt("All games","همهٔ بازی‌ها") : txt("Leave table · Main menu","خروج از میز و بازگشت به منو")),"primary")}
        ${ui("exit_game",icon("exit")+txt("Exit game","خروج از بازی"),"danger")}
        ${ui("dismiss",tr().cancel,"quiet")}
      </div>`;
  }

  function lobby() {
    const t = tr();
    return `${city()}<h1 dir="ltr">siq<span>opoly</span></h1>
      <strong>${txt("Table","میز")} ${tableSlot} · <bdi dir="ltr">${state.players.length}/${MAX_PLAYERS}</bdi></strong>
      <div class="lineup" dir="ltr">${state.players.map(p => `<span title="${esc(p.name)}">${token(p)}</span>`).join("")}</div>
      <div class="actions">
      ${!mine() ? buttons("join", state.players.length >= MAX_PLAYERS ? txt("Full table","میز پر است") : t.join, "primary", state.players.length >= MAX_PLAYERS)
        : host() ? (state.players.length < MAX_PLAYERS ? buttons("add_bot", "+ " + t.addBot) : "") +
          buttons("start", t.start, "primary", state.players.length < 2) : t.waiting}
      </div>
      ${host() && state.players.length < 2 ? `<small>${t.soloHint}</small>` : ""}`;
  }

  function play() {
    const t = tr(), cur = current(), turn = cur.id === me.id;
    const auc = state.auction, debt = state.debt, tile = TILES[state.pendingBuyTileId];
    const canBid = auc && seated() && !auc.passedIds.includes(me.id) && auc.highBidderId !== me.id;
    const card = state.lastCard;
    let info = "", actions = "";
    if (auc) {
      info = `<strong>${t.auction} · ${title(TILES[auc.tileId])}</strong>
        <div>${auc.highBidderId ? name(player(auc.highBidderId)) + " · " + money(auc.currentBid) : t.noBids}</div>`;
      if (canBid) {
        actions = [10,50].map(n => `<button class="btn primary" data-bid="${auc.currentBid+n}" ${mine().cash < auc.currentBid+n ? "disabled" : ""}>${money(auc.currentBid+n)}</button>`).join("") +
          buttons("auction_pass", t.pass);
      }
    } else if (debt) {
      info = `<strong>${turn ? t.debtTitle : name(cur)} · ${money(debt.amount)}</strong>
        <small>${esc(messageText(turn ? t.debtHelp : txt(debt.reasonEn,debt.reasonFa)))}</small>`;
      if (turn) actions = ui("bankrupt", t.bankrupt, "danger");
    } else if (tile) {
      info = `<strong>${flagSvg(tile.flag)} ${title(tile)} · ${money(tile.price)}</strong>`;
      if (turn) actions = buttons("buy", t.buy, "primary", cur.cash < tile.price) + buttons("decline", t.auction);
    } else if (state.trade) {
      info = `<button class="trade-wait" data-ui="show_trade">${icon("trade")}${txt("Trade response","مهلت پاسخ به معامله")}${tradeClock()}</button>`;
    } else if (turn) {
      if (cur.inJail && !state.hasRolled) {
        actions += buttons("pay_jail", t.payJail, "", cur.cash < 50);
        if (cur.jailFreeCards) actions += buttons("use_jail_card", t.useCard);
      }
      actions += state.hasRolled ? buttons("end_turn", t.endTurn, "primary")
        : buttons("roll", state.doublesCount ? t.extraRoll : t.roll, "primary");
    }
    const showCard = card && card.playerId === cur.id && card.ts === state.lastMove?.ts && !state.auction;
    return `<div class="turn-label">${token(cur)}<span role="status">${label(cur)}</span></div>
      <small>${cur.inJail ? t.inJail : title(TILES[cur.position])} · ${playerBalance(cur)}</small>
      <div class="dice" dir="ltr">${(state.lastDice || [5,3]).map(die).join("")}</div>
      ${showCard ? `<div class="drawn ${card.deck}"><div class="card-back" aria-hidden="true">${icon(card.deck)}</div><div class="card-front">${card.deck === "chance" ? "" : icon(card.deck)}<span>${esc(messageText(txt(card.textEn,card.textFa)))}</span></div></div>` : ""}
      ${info}${actions ? `<div class="actions">${actions}</div>` : ""}`;
  }

  function center() {
    if (state.phase === "lobby") return lobby();
    if (state.phase === "playing") return play();
    return `${city()}<strong>${tr().winner}</strong><h2>${name(player(state.winnerId))}</h2>
      ${state.prizes?.[me.id] ? `<strong dir="ltr">+${Number(state.prizes[me.id])} SiqCoin</strong>` : ""}
      ${host() ? `<div class="actions">${buttons("reset", tr().reset, "primary")}</div>` : ""}`;
  }

  // Keep the drawer mounted across board updates so scrolling and transitions survive.
  const historyPanel = document.createElement("section");
  historyPanel.className = "history";
  historyPanel.hidden = true;
  historyPanel.innerHTML = `<button type="button" aria-expanded="false" aria-controls="events">
    <strong>${icon("history")}<span></span></strong>
    <span class="latest" role="status"></span>${icon("expand")}</button>
    <div class="event-drawer" inert><ol id="events" tabindex="0"></ol></div>`;
  root.after(historyPanel);
  const historyToggle = historyPanel.querySelector("button");
  const events = historyPanel.querySelector("ol");
  const latest = historyToggle.querySelector(".latest");
  function toggleHistory(open) {
    historyToggle.setAttribute("aria-expanded", String(open));
    events.parentElement.inert = !open;
    if (open) events.scrollTop = 0;
  }
  historyToggle.addEventListener("click", () => toggleHistory(events.parentElement.inert));
  document.addEventListener("pointerdown", e => {
    if (!events.parentElement.inert && !historyPanel.contains(e.target)) toggleHistory(false);
  });
  document.addEventListener("keydown", e => {
    if (e.key === "Escape" && !sheet.open && !events.parentElement.inert) {
      toggleHistory(false);
      historyToggle.focus({preventScroll:true});
    }
  });
  function eventText(entry) {
    // Keep the sign and currency symbol together inside RTL sentences.
    return esc(messageText(entry?.[lang])).replace(/[+−-]?\$[\d,]+/g, value => `<bdi dir="ltr">${value}</bdi>`);
  }
  function renderEvents() {
    const first = state.log[0];
    historyPanel.hidden = false;
    if (historyPanel.lang === lang && latest.dataset.id === first?.id) return;
    const fresh = historyPanel.lang === lang && latest.dataset.id !== first?.id;
    historyPanel.lang = lang;
    historyToggle.querySelector("strong span").textContent = tr().log;
    events.setAttribute("aria-label", tr().log);
    latest.innerHTML = eventText(first);
    latest.dataset.id = first?.id || "";
    latest.className = "latest " + (first?.tone || "info");
    const offset = events.scrollTop, height = events.scrollHeight;
    events.innerHTML = state.log.map(l => `<li class="${l.tone || "info"}"><span>${eventText(l)}</span></li>`).join("");
    if (offset > 0) events.scrollTop = offset + events.scrollHeight - height;
    if (fresh) {
      appear(latest);
      if (!events.parentElement.inert) appear(events.firstElementChild);
    }
  }

  function appear(node) {
    if (!node || reduced.matches || document.hidden) return;
    node.animate([{opacity:0,translate:"0 6px"},{opacity:1,translate:"0 0"}],
      {duration:360,easing:"cubic-bezier(.22,.75,.3,1)"});
  }

  function revealChanges(prev) {
    if (reduced.matches || document.hidden) return;
    if (prev?.phase !== state.phase) {
      appear(root.querySelector(".center"));
      return;
    }
    if (prev.turnIndex !== state.turnIndex) {
      appear(root.querySelector(".turn-label"));
      appear(root.querySelector(".seat.selected strong"));
    }
    if (prev.trade?.id !== state.trade?.id) {
      appear(root.querySelector("aside .live-deal"));
      appear(root.querySelector(".trade-wait"));
    }
    if (prev.turnIndex !== state.turnIndex || prev.hasRolled !== state.hasRolled ||
        prev.pendingBuyTileId !== state.pendingBuyTileId || prev.lastMove?.ts !== state.lastMove?.ts ||
        !!prev.auction !== !!state.auction || !!prev.debt !== !!state.debt || !!prev.trade !== !!state.trade) {
      appear(root.querySelector(".center .actions"));
      appear(root.querySelector(".center>strong"));
    }
    for (const [id, property] of Object.entries(state.properties)) {
      const old = prev.properties[id];
      if (old?.ownerId !== property.ownerId) appear(root.querySelector(`[data-tile="${id}"] .owned`));
      if (property.houses && old?.houses !== property.houses) appear(root.querySelector(`[data-tile="${id}"] .buildings`));
    }
  }

  // Only the displayed amounts interpolate. All decisions use confirmed balances.
  const cashChanges = new Map();
  const cashFormat = new Intl.NumberFormat("en-US");
  let cashFrame;
  function playerBalance(p) {
    const amount = cashChanges.get(p.id)?.value ?? p.cash;
    return `<bdi dir="ltr" data-cash="${esc(p.id)}">$${cashFormat.format(amount)}</bdi>`;
  }

  function stageBalances(prev) {
    if (!prev || state.phase === "lobby" || reduced.matches || document.hidden) {
      cashChanges.clear();
      return;
    }
    for (const p of state.players) {
      const prior = prev.players.find(x => x.id === p.id);
      if (!prior || prior.cash === p.cash) continue;
      const from = cashChanges.get(p.id)?.value ?? prior.cash;
      cashChanges.set(p.id, {from, value:from, to:p.cash, delta:p.cash - prior.cash, start:null});
    }
  }

  function animateBalances() {
    cancelAnimationFrame(cashFrame);
    if (!cashChanges.size) return;
    const start = performance.now();
    for (const [id, change] of cashChanges) {
      change.nodes = root.querySelectorAll(`[data-cash="${CSS.escape(id)}"]`);
      const local = id === me.id;
      const target = local ? root.querySelector(".felt") : root.querySelector(`.seat[data-owner="${CSS.escape(id)}"] .balance`);
      change.start ??= start;
      const elapsed = start - change.start;
      if (!target || elapsed >= 1300 || reduced.matches || document.hidden) continue;
      const gain = change.delta > 0;
      const pop = document.createElement("span");
      pop.className = "cash-pop " + (gain ? "gain" : "loss");
      pop.dir = "ltr";
      pop.setAttribute("aria-hidden","true");
      pop.style.animationDelay = -elapsed + "ms";
      if (gain && local) pop.innerHTML = '<i></i><i></i><i></i>';
      pop.append((gain ? "+" : "−") + "$" + cashFormat.format(Math.abs(change.delta)));
      pop.addEventListener("animationend", e => { if (e.target === pop) pop.remove(); });
      target.append(pop);
      for (const node of change.nodes) {
        node.animate([{color:gain ? "#9dffd2" : "#ffd0c7",transform:"scale(1.13)"},{transform:"scale(1)"}],
          {duration:960,delay:-elapsed,easing:"ease-out"});
      }
    }
    countCash(start);
  }

  function countCash(at) {
    for (const [id, change] of cashChanges) {
      const elapsed = at - change.start;
      const progress = document.hidden || reduced.matches ? 1 : Math.min(1,Math.max(0,elapsed / 900));
      const amount = Math.round(change.from + (change.to-change.from) * progress*progress*(3-2*progress));
      if (amount !== change.value) {
        change.value = amount;
        const text = "$" + cashFormat.format(amount);
        for (const node of change.nodes) node.textContent = text;
      }
      if (progress === 1) cashChanges.delete(id);
    }
    if (cashChanges.size) cashFrame = requestAnimationFrame(countCash);
  }

  function sidePanel() {
    const t = tr(), playing = state.phase === "playing", trade = state.trade;
    const humans = state.players.filter(p => !p.isBot && !p.bankrupt).length;
    const roster = state.players.map(p => {
      const active = playing && current() === p;
      const props = TILES.filter(tile => state.properties[tile.id]?.ownerId === p.id);
      const status = active ? txt("Turn","نوبت") : p.bankrupt ? t.bankrupt : state.phase === "lobby" ?
        (p.id === state.hostId ? txt("Host","میزبان") : p.isBot ? txt("Bot","ربات") : txt("Ready","آماده")) : "";
      return `<li data-owner="${esc(p.id)}" ${props.length ? 'tabindex="0"' : ""} class="seat ${active ? "selected" : ""} ${p.bankrupt ? "out" : ""}" style="--ink:${esc(p.color)}">
        ${token(p)}<div class="identity" title="${esc(p.name)}">${name(p)}${p.id === me.id ? ` <small>${txt("(you)","(تو)")}</small>` : ""}</div>
        ${state.phase !== "lobby" ? `<div class="balance">${playerBalance(p)} ${props.length ? `<span class="estate-count" title="${txt("Properties","املاک")}" aria-label="${props.length} ${txt("properties","ملک")}">${icon("estate")}${props.length}</span>` : ""}</div>` : ""}
        <strong>${status}</strong>${state.phase === "lobby" && host() && p.isBot ? tool("remove/"+p.id, txt("Remove bot","حذف ربات"),"close") : ""}
        ${active ? turnClock() : ""}</li>`;
    }).join("");
    let trading = "";
    if (playing && (trade || preview)) trading = tradeLauncher(preview || trade);
    else if (canTrade() && partners().length) trading = ui("trade", icon("trade") + t.trade);
    return `<aside>
      <header><strong>${t.players} <small dir="ltr">${humans}</small></strong>
        ${controls(true)}</header>
      ${trading}
      <ol>${roster}</ol>
      ${state.phase === "lobby" ? `<div class="tip">${icon("flag")}<span>${txt("Buy every city of a color to build houses. Upgrade four houses to a hotel.","همهٔ شهرهای یک رنگ رو بخر تا بتونی خونه بسازی. چهار خونه رو به هتل ارتقا بده.")}</span></div>` : ""}
    </aside>`;
  }

  function deed(id) {
    const tile = TILES[id], prop = state.properties[id], t = tr(), owner = player(prop?.ownerId);
    const group = tile.group ? TILES.filter(x => x.group === tile.group).map(x => state.properties[x.id]) : [];
    const improved = group.some(p => p?.houses);
    const cost = Math.ceil(tile.mortgage * 11 / 10);
    const rentLevel = prop?.mortgaged ? -1 : prop?.houses ? prop.houses + 1 :
      owner && group.length && group.every(p => p?.ownerId === owner.id) ? 1 : 0;
    const row = (text,value,level) => `<div class="rent${level === rentLevel ? " current" : ""}"><span>${text}</span><b>${value}</b></div>`;
    const price = (text,n,level) => row(text,money(n),level);
    const tiers = tile.rent ? price(t.baseRent, tile.rent[0],0) + price(t.monopolyRent,tile.rent[0]*2,1) +
        tile.rent.slice(1).map((n,i) => price(i===4 ? t.hotel : (i+1)+" "+t.house + (i && lang === "en" ? "s" : ""),n,i+2)).join("") :
        tile.kind === "airport" ? row(txt("Rent","اجاره"),'<bdi dir="ltr">$25 / 50 / 100 / 200</bdi>') :
        tile.kind === "utility" ? row(txt("Rent","اجاره"),txt("4× or 10× dice","۴ یا ۱۰ برابر تاس")) : "";
    let controls = "";
    if (canTrade() && owner) {
      if (tradable(tile)) {
        controls = owner === mine()
          ? ui("offer_sale", icon("trade") + txt("Offer to sell","پیشنهاد فروش یا معاوضه"), "primary")
          : ui("offer_for", icon("trade") + txt("Make an offer","پیشنهاد خرید یا معاوضه"), "primary");
      } else controls = `<small>${txt("All buildings in this group must be sold before trading.","برای معامله، اول باید ساختمان‌های این گروه فروخته بشن.")}</small>`;
    }
    if (seated() && owner === mine() && current() === mine() && state.phase === "playing" && !state.auction && !state.trade) {
      const full = group.every(p => p?.ownerId === me.id && !p.mortgaged);
      if (tile.houseCost && full) {
        const n = prop.houses;
        if (n < 5) controls += buttons("build",(n === 4 ? t.upgradeHotel : t.build)+" "+money(tile.houseCost),"primary",
          group.some(p => p.houses < n) || mine().cash < tile.houseCost || !(n === 4 ? state.bankHotels : state.bankHouses));
        if (n) controls += buttons("sell_building",t.sell+" "+money(Math.floor(tile.houseCost/2)),"",group.some(p => p.houses > n) || (n === 5 && state.bankHouses < 4));
      }
      if (!improved) controls += prop.mortgaged ? buttons("unmortgage", t.unmortgage+" "+money(cost),"",mine().cash < cost)
        : buttons("mortgage", t.mortgage+" "+money(tile.mortgage));
    }
    const special = {go: "+$200", tax: tile.taxAmount ? money(tile.taxAmount) : "", jail: t.payJail, go_to_jail: t.inJail,
      parking: txt("No rent","بدون اجاره"), chance: txt("Draw a surprise card","یک کارت شانس بردار"), treasure: txt("Draw a treasure card","یک کارت گنجینه بردار")};
    const country = txt(tile.countryEn,tile.countryFa);
    const symbol = tile.group ? building(prop?.houses === 5) : icon(id === 28 ? "water" : tile.kind);
    return `<div class="deed-wrap" style="${palette(tile)}"><article class="deed">
      <div class="deed-heading">
        <span class="deed-art">${symbol}</span>
        <div>
          ${country ? `<small>${flagSvg(tile.flag)} ${country}</small>` : ""}
          <h2 id="sheet-title">${title(tile)}</h2>
        </div>
        ${tile.price ? `<strong class="deed-price" title="${txt("Price","قیمت")}">${money(tile.price)}</strong>` : ""}
      </div>
      ${tile.price ? `
        <div class="deed-ownership">
          <span>${t.owner}</span>
          ${prop?.mortgaged ? `<strong>${t.mortgaged}</strong>` : ""}
          <b class="deed-owner">${owner ? token(owner) + name(owner) : icon("estate") + t.bank}</b>
        </div>
        <div class="rent-list">${tiers}</div>
        <div class="deed-costs">${price(t.mortgage,tile.mortgage)}${tile.houseCost ? price(t.build,tile.houseCost) : ""}</div>
      ` : `<div class="deed-note">${special[tile.kind]}</div>`}
      ${controls ? `<div class="actions">${controls}</div>` : ""}
      </article>
      <button type="button" class="close-tab" data-ui="dismiss" aria-label="${t.close}" title="${t.close}">${icon("close")}</button>
      </div>`;
  }

  function newOffer(toId, requestProps = []) {
    return {toId,offerCash:0,requestCash:0,offerJailCards:0,requestJailCards:0,offerProps:[],requestProps};
  }

  const directOffer = () => view === "offer_for" || view === "offer_sale";
  const tradeEditor = () => view === "trade" || view === "counter" || directOffer();
  const editingCounter = () => canCounter() && draft?.tradeId === state.trade.id;
  function counterDraft(trade) {
    return {
      tradeId:trade.id, toId:trade.fromId,
      offerCash:trade.requestCash, offerProps:[...trade.requestProps], offerJailCards:trade.requestJailCards,
      requestCash:trade.offerCash, requestProps:[...trade.offerProps], requestJailCards:trade.offerJailCards,
    };
  }
  const tradePartners = () => state.players.filter(p => p.id !== me.id && !p.bankrupt);
  const partnerOptions = others => others.map(p =>
    `<option value="${esc(p.id)}" ${draft.toId === p.id ? "selected" : ""}>${esc(p.name)}</option>`
  ).join("");
  const viewingTrade = () => view === "incoming" || view === "watch_trade";
  const changePartner = () => view === "trade" || view === "offer_sale";
  const partners = () => tradePartners().filter(p => view === "offer_sale" || !p.isBot);
  const lockedSide = key => player(draft.toId)?.isBot && draft[key+"Props"].length > 0 && key === (view === "offer_for" ? "request" : "offer");

  function tradeLauncher(trade) {
    const waiting = !preview && trade.fromId === me.id, receiving = !preview && trade.toId === me.id;
    const title = receiving ? txt("Review offer","بررسی پیشنهاد") :
      waiting ? txt("Your offer","پیشنهاد ارسالی") : txt("Watch trade","تماشای معامله");
    return `<button class="live-deal" data-ui="show_trade">
      <span>${token(player(trade.fromId))}${token(player(trade.toId))}</span>
      ${title}${icon(waiting || receiving ? "trade" : "eye")}</button>`;
  }

  function cardValue(id) {
    const tile = TILES[id];
    return tile.price - (state.properties[id].mortgaged ? Math.ceil(tile.mortgage * 11 / 10) : 0);
  }

  function dealCard(id, key, placed, editable) {
    const tile = TILES[id], mortgage = state.properties[id].mortgaged;
    const mark = tile.flag ? flagSvg(tile.flag) : icon(tile.kind);
    const action = placed ? txt("Remove","برداشتن") : txt("Add","افزودن");
    const content = `<span class="card-mark">${mark}${editable ? icon(placed ? "close" : "plus") : ""}</span>
      <strong>${title(tile)}</strong>
      ${mortgage ? `<small>${tr().mortgaged}</small><span>${txt("Net","خالص")} ${money(cardValue(id))}</span>` : money(tile.price)}`;
    const attrs = `class="deal-card" style="${palette(tile)}"`;
    return editable
      ? `<button type="button" ${attrs} data-prop="${id}" data-side="${key}" data-placed="${placed}" aria-label="${action} ${title(tile)}${mortgage ? " "+tr().mortgaged : ""}">${content}</button>`
      : `<span ${attrs} data-live-card="${id}">${content}</span>`;
  }

  function wallet(p,key,live) {
    const terms = live || draft;
    const choose = !live && key === "request" && changePartner();
    const available = TILES.filter(x => state.properties[x.id]?.ownerId === p.id && tradable(x) &&
      !terms[key+"Props"].includes(x.id));
    const locked = !live && lockedSide(key);
    return `<section class="wallet ${key}" data-wallet="${key}">
      <div class="trader">${token(p)}
        <div>${choose ? `<select name="toId" aria-label="${tr().tradeWith}">${partnerOptions(partners())}</select>` : name(p)}
          <small>${txt("Balance","موجودی")} ${money(p.cash)}</small>
        </div>
      </div>
      <strong>${live ? txt("Available cards","کارت‌های باقی‌مانده") : key === "offer" ? txt("Your cards","کارت‌های تو") : txt("Their cards","کارت‌های طرف مقابل")}${locked ? "" : `<bdi>${available.length}</bdi>`}</strong>
      <div class="card-rack">${locked ? `<small>${txt("Selected on the board","کارت روی برد انتخاب شده")}</small>` :
        available.map(x=>dealCard(x.id,key,false,!live)).join("") ||
        `<small>${terms[key+"Props"].length ? txt("All cards on the table","همهٔ کارت‌ها روی میز هستن") : txt("No tradable cards","کارت قابل معامله نداره")}</small>`}</div>
    </section>`;
  }

  function marketValue(terms,key) {
    return terms[key+"Props"].reduce((sum,id) => sum + cardValue(id), terms[key+"Cash"]);
  }

  function dealLane(p, key, terms, editing, spectator) {
    const giving = key === "offer", t = tr();
    const heading = spectator ? txt("Gives","می‌ده") : giving ? txt("You give","تو می‌دی") : txt("You receive","تو می‌گیری");
    const props = terms[key+"Props"], cash = terms[key+"Cash"], jail = terms[key+"JailCards"];
    const editable = editing && !lockedSide(key);
    const jailLabel = txt("Jail cards","کارت آزادی");
    const cashText = giving ? txt("Cash you pay","پرداخت نقدی") : txt("Cash you receive","دریافت نقدی");
    const canAdd = editable && TILES.some(x => state.properties[x.id]?.ownerId === p.id && tradable(x));
    return `<section class="deal-lane ${key}" data-lane="${key}" role="group" aria-label="${heading}">
      ${editing || terms === preview ? "" : `<div class="trader">${token(p)}${name(p)}</div>`}
      <strong class="deal-heading">${terms === preview ? name(p)+" " : ""}${heading}</strong>
      <div class="deal-pile">${props.length ? props.map(id=>dealCard(id,key,true,editable)).join("") :
        `<div class="empty-pile">${icon("cards")}${canAdd ? txt("Drop cards here","کارت رو اینجا بنداز") : txt("No property","بدون ملک")}</div>`}</div>
      ${editable && p.jailFreeCards && !player(draft.toId).isBot ? `<label class="deal-jail">${jailLabel}
        <input type="number" name="${key}JailCards" min="0" max="${p.jailFreeCards}" value="${jail}"></label>` :
        jail ? `<small>${jailLabel} × ${jail}</small>` : ""}
      ${editable ? `<div class="deal-money"><label for="${key}-cash">${cashText}</label>
        <div class="price-step" dir="ltr">
          <button type="button" data-step="-10" aria-label="${txt("Subtract $10","۱۰ دلار کمتر")}">−</button>
          <span>$</span><input id="${key}-cash" name="${key}Cash" type="number" min="0" max="${p.cash}" step="1" inputmode="numeric" value="${cash || ""}" placeholder="0">
          <button type="button" data-step="10" aria-label="${txt("Add $10","۱۰ دلار بیشتر")}">+</button>
        </div></div>` :
        `<div class="cash-summary">${t.cash} ${money(cash)}</div>`}
      <div class="deal-total"><small>${txt("Est. value","ارزش تقریبی")}</small>
        <output data-total="${key}">${money(marketValue(terms,key))}</output></div>
    </section>`;
  }

  function tradeRoom() {
    const t = tr(), editing = tradeEditor(), counter = view === "counter", trade = state.trade;
    if (view === "trade" && !draft) draft = newOffer(partners()[0].id);
    const live = !editing && preview;
    if (counter && !editingCounter() || !editing && !trade && !live) return "";
    const receiving = !live && trade?.toId === me.id, sending = !live && trade?.fromId === me.id;
    const spectator = !editing && !sending && !receiving;
    const flip = !editing && !live && (receiving || spectator && trade.toId === current().id);
    const terms = live || (editing ? draft : flip ? counterDraft(trade) : trade);
    const first = editing ? mine() : player(live ? live.fromId : flip ? trade.toId : trade.fromId);
    const second = player(terms.toId);
    const heading = live ? txt("Live trade","تماشای زندهٔ معامله") : counter || trade?.counter ? counterTitle() : editing ? txt("Trading table","میز معامله") : txt("Trade offer","پیشنهاد معامله");
    const hint = editing ? txt("Drag or tap cards to add or remove them, then set your price","کارت‌ها رو بکش وسط یا روشون بزن، بعد مبلغ رو تعیین کن")
      : live ? name(first) + (trade ? txt(" is editing a counteroffer"," داره پیشنهاد متقابل رو تنظیم می‌کنه") : txt(" is preparing an offer"," داره پیشنهاد رو تنظیم می‌کنه"))
      : spectator ? txt("Watching live · waiting for","در حال تماشا · منتظر پاسخ") + " " + name(player(trade.toId))
      : sending ? txt("Waiting for","منتظر پاسخ") + " " + name(second)
      : name(second) + txt(" sent you this offer"," این پیشنهاد رو برات فرستاده");
    let actions = "";
    if (editing) {
      if (counter) actions += `<button class="btn" type="button" data-ui="review_offer">${txt("Back","بازگشت")}</button>`;
      actions += `<button class="btn primary" type="submit">${icon("trade")}${counter ? txt("Send counteroffer","ارسال پیشنهاد متقابل") : t.sendTrade}</button>`;
    } else if (receiving) {
      actions = buttons("accept_trade",t.accept,"primary") + ui("counter",icon("trade")+counterTitle()) + buttons("decline_trade",t.decline);
    } else if (sending || live && trade?.fromId === me.id) actions = buttons("decline_trade",txt("Withdraw offer","لغو پیشنهاد"));
    const botHint = view === "offer_sale" ? txt("Bots pay up to 80% of net value","ربات تا ۸۰٪ ارزش خالص ملک رو می‌پردازه")
      : txt("Bots ask 125% of net value","حداقل پیشنهاد به ربات ۱۲۵٪ ارزش خالص ملکه");
    const status = editing ? (second.isBot ? botHint + " · " : "") + txt("Table players can watch your edits live","بازیکن‌های میز می‌تونن تغییراتت رو زنده ببینن")
      : live ? txt("View only · This offer hasn't been sent yet","فقط برای تماشا · این پیشنهاد هنوز ارسال نشده")
      : spectator ? txt("View only","فقط برای تماشا") : txt("Only the latest offer can be accepted","فقط آخرین پیشنهاد قابل قبوله");
    const tag = editing ? "form" : "div";
    return `<${tag} class="deal-room ${live ? "editing streaming" : editing ? "editing" : "reviewing"}">
      <div class="deal-title"><span>${icon(spectator ? "eye" : "trade")}</span>
        <div><h2 id="sheet-title">${heading}</h2><small>${hint}</small></div>
        ${trade ? tradeClock() : ""}</div>
      <div class="deal-space">
        ${editing || live ? wallet(first,"offer",live) : ""}
        <div class="deal-board">
          ${dealLane(first,"offer",terms,editing,spectator)}
          <span class="deal-swap">${icon("trade")}</span>
          ${dealLane(second,"request",terms,editing,spectator)}
        </div>
        ${editing || live ? wallet(second,"request",live) : ""}
      </div>
      <div class="deal-bottom"><small>${icon(spectator ? "eye" : "info")}<span>${status}</span></small>
        ${actions ? `<div class="actions">${actions}</div>` : ""}</div>
    </${tag}>`;
  }

  function shareDraft() {
    if (!sheet.open || !tradeEditor() || !draft || busy || !state.players.some(p => p !== mine() && !p.isBot && !p.bankrupt)) return;
    const data = {...draft,drag:drag?.point};
    for (const side of ["offer","request"]) {
      data[side+"Cash"] = Math.max(0,Math.min(Number.MAX_SAFE_INTEGER,Math.trunc(data[side+"Cash"] || 0)));
      const p = side === "offer" ? mine() : player(data.toId);
      data[side+"JailCards"] = Math.max(0,Math.min(p.jailFreeCards,Math.trunc(data[side+"JailCards"] || 0)));
    }
    post("preview",{revision,preview:data});
    clearTimeout(previewHeartbeat);
    previewHeartbeat = setTimeout(shareDraft,4000);
  }

  function stopSharing() {
    if (previewHeartbeat === undefined) return;
    clearTimeout(previewHeartbeat);
    previewHeartbeat = undefined;
    post("preview",{revision,preview:null});
  }

  function setWatching(enabled) {
    if (enabled === watching) return;
    watching = enabled;
    post("watch_preview",{enabled});
  }

  // Coordinates are relative to the exchange, starting at the editor's side.
  // The watcher can use a different language, screen size or layout.
  function paintRemoteDrag() {
    const point = preview?.drag;
    const area = sheet.querySelector(".streaming .deal-space");
    if (!point || !area || !sheet.open) {
      remoteGhost?.remove();
      remoteGhost = null;
      sheet.querySelector(".streaming .dragging")?.classList.remove("dragging");
      return;
    }
    if (!remoteGhost?.isConnected || remoteGhost.dataset.liveCard !== String(point.id)) {
      remoteGhost?.remove();
      sheet.querySelector(".streaming .dragging")?.classList.remove("dragging");
      const card = area.querySelector(`[data-live-card="${point.id}"]`);
      if (!card) return;
      card.scrollIntoView({block:"nearest",inline:"nearest"});
      remoteGhost = card.cloneNode(true);
      remoteGhost.classList.add("deal-ghost","remote-ghost");
      remoteGhost.setAttribute("aria-hidden","true");
      sheet.append(remoteGhost);
      card.classList.add("dragging");
    }
    const rect = area.getBoundingClientRect();
    remoteGhost.style.left = rect.left + rect.width * txt(point.x,1-point.x) + "px";
    remoteGhost.style.top = rect.top + rect.height * point.y + "px";
  }

  function receivePreview(snapshot) {
    const previous = preview;
    preview = snapshot && {...snapshot.data,fromId:snapshot.fromId};
    if (!previous && !preview) return;
    if (previous?.toId !== preview?.toId || previous?.fromId !== preview?.fromId) {
      const launcher = root.querySelector(".live-deal"), active = preview || state.trade;
      if (launcher) launcher.remove();
      if (active) root.querySelector("aside header")?.insertAdjacentHTML("afterend",tradeLauncher(active));
    }
    if (!watching || !sheet.open) return;
    if (!preview && !state.trade) { sheet.close(); return; }
    const sides = ["offer","request"];
    // Frequent updates should leave the cards, scroll positions and focus intact.
    if (previous && preview && previous.toId === preview.toId && previous.fromId === preview.fromId &&
      sides.every(k => previous[k+"JailCards"] === preview[k+"JailCards"] &&
        previous[k+"Props"].join() === preview[k+"Props"].join())) {
      paintRemoteDrag();
      for (const side of sides) {
        if (previous[side+"Cash"] === preview[side+"Cash"]) continue;
        const lane = sheet.querySelector(`[data-lane="${side}"]`);
        const amount = lane.querySelector(".cash-summary bdi");
        amount.textContent = "$" + cashFormat.format(preview[side+"Cash"]);
        lane.querySelector("output").innerHTML = money(marketValue(preview,side));
        if (!reduced.matches) amount.animate([{color:"#8bfacc",scale:1.1},{scale:1}],{duration:230});
      }
      return;
    }
    const regions = ".card-rack,.deal-pile";
    const offsets = [...sheet.querySelectorAll(regions)].map(el=>[el.scrollLeft,el.scrollTop]);
    const before = new Map([...sheet.querySelectorAll(".deal-space [data-live-card]")].map(card =>
      [card.dataset.liveCard,card.getBoundingClientRect()]));
    if (remoteGhost) before.set(remoteGhost.dataset.liveCard,remoteGhost.getBoundingClientRect());
    openSheet(view);
    if (!previous || !preview) return;
    sheet.querySelectorAll(regions).forEach((el,i)=>{ if (offsets[i]) el.scrollTo(...offsets[i]); });
    for (const side of sides) {
      for (const id of new Set([...previous[side+"Props"],...preview[side+"Props"]])) {
        if (previous[side+"Props"].includes(id) === preview[side+"Props"].includes(id)) continue;
        const card = sheet.querySelector(`.deal-space [data-live-card="${id}"]`);
        if (!card) continue;
        card.scrollIntoView({block:"nearest",inline:"nearest"});
        const start = before.get(String(id)), end = card.getBoundingClientRect();
        if (!start || reduced.matches) continue;
        const ghost = card.cloneNode(true);
        ghost.classList.add("deal-ghost");
        ghost.style.left = end.left + end.width/2 + "px";
        ghost.style.top = end.top + end.height/2 + "px";
        sheet.append(ghost);
        const dx = start.left + start.width/2 - end.left - end.width/2;
        const dy = start.top + start.height/2 - end.top - end.height/2;
        ghost.animate([{translate:`${dx}px ${dy}px`},{translate:"0px 0px",opacity:0}],{duration:240,easing:"ease-out"}).onfinish = () => ghost.remove();
        appear(card);
      }
    }
  }

  function openSheet(id) {
    if (!events.parentElement.inert) toggleHistory(false);
    const switching = sheet.open && view !== id;
    view = id;
    const t = tr();
    resetDrag();
    const content = tradeEditor() || viewingTrade() ? tradeRoom() :
      id === "leave" ? exitPrompt() : typeof id === "number" ? deed(id) :
      `<h2 id="sheet-title">${t.bankrupt}</h2><p>${txt("Give up your assets and leave the match?","از دارایی‌هات و ادامهٔ بازی صرف‌نظر می‌کنی؟")}</p>
      <div class="actions">${ui("dismiss",t.cancel)}${buttons("bankrupt",t.bankrupt,"danger")}</div>`;
    if (!content) { sheet.close(); return; }
    sheet.innerHTML = typeof id === "number" ? content : tool("dismiss",t.close,"close") + content;
    if (!sheet.open) sheet.showModal();
    else if (switching) appear(sheet.querySelector(".deal-room"));
    setWatching(viewingTrade());
    if (tradeEditor()) refreshPrice();
    else stopSharing();
    paintRemoteDrag();
    if (typeof id === "number" && state.properties[id]?.ownerId === me.id) {
      const change = cashChanges.get(me.id);
      if (change?.start != null && performance.now() - change.start < 1300) {
        const pop = root.querySelector(".felt>.cash-pop")?.cloneNode(true);
        if (pop) {
          pop.style.animationDelay = (change.start - performance.now()) + "ms";
          pop.addEventListener("animationend", e => { if (e.target === pop) pop.remove(); });
          sheet.querySelector(".deed-ownership").append(pop);
        }
      }
    }
    if (state.phase === "playing") countdown();
  }

  function render(animatingDice = false) {
    if (!state && !menu) return;
    document.documentElement.lang = lang;
    document.documentElement.dir = txt("ltr","rtl");
    if (menu) {
      historyPanel.hidden = true;
      const scroll = root.querySelector(".menu")?.scrollTop ?? 0;
      const focus = document.activeElement?.dataset;
      root.innerHTML = mainMenu();
      root.querySelector(".menu").scrollTop = scroll;
      window.siqDice.paint(root);
      const key = ["act","ui","join"].find(k => focus?.[k]);
      if (key) root.querySelector(`[data-${key}="${CSS.escape(focus[key])}"]`)?.focus({preventScroll:true});
      return;
    }
    const t = tr();
    const focused = document.activeElement;
    const before = focused?.dataset;
    const scroll = root.querySelector("aside")?.scrollTop;
    root.innerHTML = `${state.phase !== "lobby" ? '<h1 class="sr-only">siqopoly</h1>' : ""}<section class="table" aria-label="siqopoly"><div class="board" dir="ltr">
      ${TILES.map(tileHtml).join("")}
      <div class="felt" dir="${document.documentElement.dir}">
        <div class="deck chance" title="${t.chance}">${icon("chance")}</div>
        <div class="deck treasure" title="${t.treasure}">${icon("treasure")}</div>
        <div class="center ${state.phase}">${center()}</div>
      </div>
    </div></section>${sidePanel()}`;
    if (!animatingDice) {
      animateBalances();
      renderEvents();
    }
    boardResize.disconnect();
    boardResize.observe(root.querySelector(".board"));
    if (!animatingDice) window.siqDice.paint(root);
    if (scroll) root.querySelector("aside").scrollTop = scroll;
    if (sheet.open) {
      if (view === "leave") return updateClock();
      if (viewingTrade() && !state.trade && !preview) sheet.close();
      else if (!tradeEditor()) openSheet(view);
      else if (!(view === "counter" ? editingCounter() : canTrade()) || !player(draft.toId) || player(draft.toId).bankrupt) sheet.close();
      else if (changePartner()) {
        // Remove departed buyers without replacing the seller's draft.
        const buyers = sheet.querySelector("[name=toId]");
        if (buyers.options.length !== partners().length) buyers.innerHTML = partnerOptions(partners());
      }
    } else if (before) {
      const key = ["act","ui","tile"].find(k => before[k]);
      if (key) root.querySelector(`[data-${key}="${CSS.escape(before[key])}"]`)?.focus({preventScroll:true});
    }
    updateClock();
  }

  function displayTime(selector, remaining, duration) {
    const seconds = Math.max(0, Math.ceil(remaining / 1000));
    const display = Math.floor(seconds / 60) + ":" + String(seconds % 60).padStart(2,"0");
    const fraction = Math.min(1, Math.max(0, remaining / duration));
    for (const bar of document.querySelectorAll(selector)) {
      const fill = bar.querySelector("i");
      if (bar.hasAttribute("aria-valuenow")) fill.style.transitionDuration = ".5s";
      fill.style.transform = "scaleX(" + fraction + ")";
      const time = bar.querySelector("time");
      if (time) {
        time.textContent = display;
        bar.classList.toggle("urgent", seconds <= 10);
      } else {
        // Green at the start, gold halfway through, red for the final tenth.
        const hue = fraction > .5 ? 50 + (fraction - .5) * 200 : Math.max(0, (fraction - .1) * 125);
        fill.style.backgroundColor = `hsl(${hue} 88% 61%)`;
      }
      bar.setAttribute("aria-valuenow", Math.round(fraction * 100));
      bar.setAttribute("aria-valuetext", display);
    }
  }
  let expiredOffer;
  function countdown() {
    const at = now(), trade = state.trade;
    displayTime(".turn-clock", (state.auction?.endsAt ?? turnDeadline()) - (trade?.createdAt ?? at), state.auction ? AUCTION_MS : TURN_MS);
    if (!trade) return;
    displayTime(".trade-clock", trade.endsAt - at, trade.endsAt - trade.createdAt);
    if (at >= trade.endsAt && expiredOffer !== trade.id) {
      expiredOffer = trade.id;
      for (const button of document.querySelectorAll(".deal-room button")) button.disabled = true;
      post("sync");
    }
  }
  let clock;
  function updateClock() {
    clearInterval(clock);
    if (state?.phase !== "playing" || document.hidden) return;
    countdown();
    clock = setInterval(countdown,500);
  }
  document.addEventListener("visibilitychange", updateClock);

  function schedule() {
    clearTimeout(timer);
    if (leaving || !seated() || state.phase !== "playing" || busy || moving) return;
    const a = state.auction;
    const bot = a ? state.players.some(p => p.isBot && !p.bankrupt && !a.passedIds.includes(p.id) && p.id !== a.highBidderId) : current().isBot;
    if (!bot) return;
    // Let one participant drive the bots first. Other players remain a
    // fallback when that window is offline or its timers are suspended.
    const leader = state.players.find(p => !p.bankrupt && !p.isBot);
    const delay = a ? 650 : 300;
    timer = setTimeout(() => send({action:"bot_step"}), delay + (leader === mine() ? 0 : 850));
  }

  sheet.addEventListener("click", e => {
    if (typeof view === "number" && !e.target.closest(".deed, .close-tab")) sheet.close();
  });
  sheet.addEventListener("pointermove", event => {
    if (reduced.matches || event.pointerType !== "mouse") return;
    const card = sheet.querySelector(".deed-wrap");
    if (!card) return;
    if (!event.target.closest(".deed")) {
      card.style.removeProperty("transform");
      return;
    }
    const rect = sheet.getBoundingClientRect();
    const x = (event.clientX - rect.left) / rect.width - 0.5;
    const y = (event.clientY - rect.top) / rect.height - 0.5;
    card.style.transform = "perspective(900px) rotateY(" + x * 10 + "deg) rotateX(" + -y * 9 + "deg)";
  });
  sheet.addEventListener("pointerleave", () => sheet.querySelector(".deed-wrap")?.style.removeProperty("transform"));
  sheet.addEventListener("close", () => {
    if (sheet.open) return;
    if (typeof view === "number") effect("close");
    resetDrag();
    stopSharing();
    setWatching(false);
    paintRemoteDrag();
    view = draft = undefined;
  });
  function refreshPrice() {
    const form = sheet.querySelector("form.deal-room");
    if (!form) return;
    for (const key of ["offer","request"]) {
      form.querySelector(`[data-total="${key}"]`).innerHTML = money(marketValue(draft,key));
    }
    const empty = key => !draft[key+"Props"].length && !draft[key+"Cash"] && !draft[key+"JailCards"];
    const missing = directOffer() ? empty("offer") || empty("request") : empty("offer") && empty("request");
    const note = form.querySelector(".deal-bottom small span");
    note.dataset.default ??= note.textContent;
    const invalid = !form.checkValidity();
    const oneSided = !missing && (empty("offer") || empty("request"));
    note.textContent = invalid ? txt("Check the amount and available balance","مبلغ و موجودی هر طرف رو بررسی کن")
      : oneSided ? empty("request") ? txt("You receive nothing in return","در این پیشنهاد چیزی دریافت نمی‌کنی")
        : txt("You give nothing in return","در این پیشنهاد چیزی پرداخت نمی‌کنی")
      : note.dataset.default;
    note.classList.toggle("attention", invalid || oneSided);
    form.querySelector("[type=submit]").disabled = invalid || missing || (view === "counter" && !editingCounter());
    shareDraft();
  }

  function moveCard(card, keyboard = false) {
    if (!draft || busy || !tradeEditor()) return;
    const {side,prop,placed} = card.dataset;
    const ids = draft[side+"Props"], id = +prop;
    if (placed === "true") draft[side+"Props"] = ids.filter(x => x !== id);
    else if (!ids.includes(id)) ids.push(id);
    const regions = ".card-rack,.deal-pile";
    const offsets = [...sheet.querySelectorAll(regions)].map(el => [el.scrollLeft,el.scrollTop]);
    openSheet(view);
    sheet.querySelectorAll(regions).forEach((el,i) => el.scrollTo(...offsets[i]));
    const moved = sheet.querySelector(`[data-prop="${id}"]`);
    if (moved) {
      moved.scrollIntoView({block:"nearest",inline:"nearest"});
      if (keyboard) moved.focus({preventScroll:true});
      appear(moved);
    }
    effect("paper");
  }

  // Keep the floating card in the dialog's top layer. The originating side
  // determines who gives it, even if it's dropped on the opposite half.
  let drag, ignoreClick;
  function resetDrag() {
    if (!drag) return;
    const shared = drag.point;
    drag.card.classList.remove("dragging");
    drag.target.classList.remove("drop-ready");
    drag.lane?.classList.remove("drop-here");
    drag.ghost?.remove();
    drag = null;
    if (shared) shareDraft();
  }
  sheet.addEventListener("pointerdown", e => {
    ignoreClick = null;
    const card = e.target.closest("button[data-prop]");
    if (!card || !e.isPrimary || e.button !== 0 || busy) return;
    const returning = card.dataset.placed === "true";
    const target = sheet.querySelector(returning ? "[data-wallet="+card.dataset.side+"]" : ".deal-board");
    drag = {card, target, pointer:e.pointerId, x:e.clientX, y:e.clientY};
    if (!returning) drag.lane = sheet.querySelector("[data-lane="+card.dataset.side+"]");
    card.setPointerCapture(e.pointerId);
  });
  sheet.addEventListener("pointermove", e => {
    if (drag?.pointer !== e.pointerId) return;
    if (!drag.ghost) {
      if (Math.hypot(e.clientX-drag.x,e.clientY-drag.y) < 6) return;
      drag.ghost = drag.card.cloneNode(true);
      drag.ghost.classList.add("deal-ghost");
      drag.ghost.inert = true;
      drag.ghost.removeAttribute("data-prop");
      sheet.append(drag.ghost);
      drag.card.classList.add("dragging");
      drag.lane?.classList.add("drop-here");
    }
    drag.ghost.style.left = e.clientX + "px";
    drag.ghost.style.top = e.clientY + "px";
    const rect = sheet.querySelector(".deal-space").getBoundingClientRect();
    const unit = v => Math.round(Math.min(1,Math.max(0,v))*1000)/1000;
    const px = (e.clientX - rect.left) / rect.width;
    drag.point = {id:+drag.card.dataset.prop,x:unit(txt(px,1-px)),y:unit((e.clientY-rect.top)/rect.height)};
    shareDraft();
    drag.target.classList.toggle("drop-ready",drag.target.contains(document.elementFromPoint(e.clientX,e.clientY)));
  });
  sheet.addEventListener("pointerup", e => {
    if (drag?.pointer !== e.pointerId) return;
    const {card,ghost,target} = drag;
    const dropped = ghost && target.contains(document.elementFromPoint(e.clientX,e.clientY));
    if (ghost) ignoreClick = card;
    resetDrag();
    if (dropped) moveCard(card);
  });
  sheet.addEventListener("lostpointercapture",resetDrag);
  sheet.addEventListener("pointercancel",resetDrag);
  sheet.addEventListener("input", e => {
    if (!tradeEditor() || !draft) return;
    const {name:key,value} = e.target;
    if (key === "toId") {
      Object.assign(draft,{toId:value,requestProps:[],requestCash:0,requestJailCards:0});
      if (player(value).isBot) {
        draft.offerProps = draft.offerProps.slice(0,1);
        draft.offerJailCards = draft.offerCash = 0;
      }
      openSheet(view);
      sheet.querySelector("[name=toId]")?.focus({preventScroll:true});
      return;
    }
    draft[key] = +value;
    refreshPrice();
  });
  sheet.addEventListener("click", e => {
    const card = e.target.closest("button[data-prop]");
    if (card) {
      e.stopPropagation();
      if (!e.detail || ignoreClick !== card) moveCard(card,!e.detail);
      ignoreClick = null;
      return;
    }
    const step = e.target.closest("[data-step]");
    if (step) {
      const input = step.parentElement.querySelector("input");
      input.value = Math.min(+input.max, Math.max(0, Math.round(+input.value) + Number(step.dataset.step)));
      input.dispatchEvent(new Event("input",{bubbles:true}));
      return;
    }
    // The sandbox disallows native form submission. Send through the host.
    const submit = e.target.closest('button[type="submit"]');
    if (!submit) return;
    e.preventDefault();
    if (!draft || submit.disabled || !submit.form.reportValidity()) return;
    if (view === "counter") {
      if (editingCounter()) send({action:"counter_trade",...draft}, submit);
    } else if (canTrade()) send({action:"propose_trade",...draft}, submit);
  });

  // Matching the board to the roster also works without distinguishing hues.
  function highlightOwner(event) {
    const source = event.target.closest("[data-owner]");
    if (!source || (event.relatedTarget instanceof Node && source.contains(event.relatedTarget))) return;
    const on = event.type === "pointerover" || event.type === "focusin";
    for (const item of root.querySelectorAll("[data-owner]")) {
      if (item.dataset.owner === source.dataset.owner) item.classList.toggle("linked", on);
    }
  }
  for (const event of ["pointerover","pointerout","focusin","focusout"]) {
    root.addEventListener(event, highlightOwner);
  }
  document.addEventListener("pointerdown", unlockAudio);
  document.addEventListener("keydown", unlockAudio);
  document.addEventListener("click", e => {
    const button = e.target.closest("button");
    if (!button || button.disabled || button === historyToggle) return;
    const {act,ui:key,tile,bid} = button.dataset;
    if (key === "dismiss") { sheet.close(); return; }
    if (key === "all_games" && hub && !state) { post("back"); return; }
    if (key === "exit_game") { post("close"); return; }
    if (key === "leave") { openSheet("leave"); return; }
    if (key === "leave_table") {
      if (leaving) return;
      leaving = true;
      button.setAttribute("aria-busy","true");
      clearTimeout(timer);
      post("action", { command: { action: "leave" }, revision });
      return;
    }
    if (button.dataset.join) {
      send({action:"join", instanceId:button.dataset.join},button);
      return;
    }
    if (key === "fullscreen") { post(key); return; }
    if (tile !== undefined) {
      effect("paper");
      openSheet(+tile);
      return;
    }
    if (moving || busy) return;
    if (key !== "sound") effect(key === "trade" ? "paper" : "tap");
    if (key === "show_trade" && (preview || state.trade)) {
      openSheet(!preview && state.trade?.toId === me.id ? "incoming" : "watch_trade");
      return;
    }
    if (key === "counter" && canCounter()) {
      draft = counterDraft(state.trade);
      openSheet("counter");
      return;
    }
    if (key === "review_offer" && editingCounter()) {
      draft = undefined;
      openSheet("incoming");
      return;
    }
    if (key === "offer_sale" && canTrade()) {
      const buyers = tradePartners();
      const buyer = buyers.find(p => !p.isBot) ?? buyers[0];
      if (!buyer) return;
      draft = newOffer(buyer.id);
      draft.offerProps = [view];
      openSheet("offer_sale");
      return;
    }
    if (key === "offer_for" && canTrade()) {
      draft = newOffer(state.properties[view].ownerId, [view]);
      openSheet("offer_for");
      return;
    }
    if (act) {
      const extra = ["mortgage","unmortgage","sell_building","build"].includes(act) ? {tileId:view} :
        act.endsWith("_trade") ? {tradeId:state.trade?.id} : {};
      send({action:act,...extra}, button);
    } else if (bid) send({action:"bid",amount:+bid}, button);
    else if (key?.startsWith("remove/")) send({action:"remove_bot",botId:key.slice(7)}, button);
    else if (key === "lang" || key === "sound") {
      if (key === "lang") lang = txt("fa","en");
      else {
        sound = !sound;
        if (sound) {
          unlockAudio();
          effect("join");
        } else silence();
      }
      post("preferences",{preferences:{lang,sound}});
      render();
    } else if (key === "trade" || key === "bankrupt") openSheet(key);
  });

  // Animate server-confirmed steps in board coordinates. The pawn and its contact shadow
  // take separate paths. The final card or jail displacement is a distinct jump.
  async function animateMove(move) {
    const p = player(move.playerId);
    const piece = root.querySelector(`[data-piece="${CSS.escape(move.playerId)}"]`);
    if (!p || !piece || document.hidden) return;
    const from = piece.getBoundingClientRect();
    const size = Math.max(20,from.width);
    const ghost = document.createElement("div");
    ghost.className = "traveler";
    ghost.style.cssText = `left:${from.left+from.width/2-size/2}px;top:${from.top+from.height/2-size/2}px;width:${size}px;height:${size}px`;
    ghost.innerHTML = `<i></i>${token(p)}`;
    document.body.append(ghost);
    piece.style.visibility = "hidden";
    const path = Array.from({length:move.steps},(_,i) => (move.from + i + 1) % 40);
    if ((path.at(-1) ?? move.from) !== p.position) {
      if (!p.inJail && path.at(-1) - p.position === 3) path.push(p.position+2,p.position+1);
      path.push(p.position);
    }
    // One timeline avoids losing a frame between every pair of tiles.
    const hops = [], shadows = [];
    const stepMs = 155;
    let x = 0, y = 0, at = 0;
    const translate = (a,b) => `translate(${a}px,${b}px)`;
    try {
      if (!path.length) return;
      for (const [i, id] of path.entries()) {
        const tile = root.querySelector(`[data-tile="${id}"]`);
        const rect = tile.getBoundingClientRect();
        const dx = rect.left + rect.width/2 - from.left - from.width/2;
        const dy = rect.top + rect.height/2 - from.top - from.height/2;
        const distance = Math.abs(id - (path[i-1] ?? move.from));
        const long = distance > 1 && distance !== TILES.length - 1;
        const last = i === path.length - 1;
        const duration = long ? 360 : stepMs;
        const arc = Math.min(68,rect.width*(long ? .95 : .28));
        const tilt = Math.sign(dx-x)*9;
        const end = translate(dx,dy);
        shadows.push(
          {transform:translate(x,y),opacity:.6,offset:at},
          {transform:translate((x+dx)/2,(y+dy)/2)+" scale(.62)",opacity:.25,offset:at+duration/2}
        );
        // Keep the travel linear while the lift follows a parabola.
        for (const t of [0, .25, .5, .75]) {
          const lift = 4 * t * (1 - t);
          const position = translate(x + (dx-x)*t, y + (dy-y)*t - arc*lift);
          hops.push({
            transform:position + ` rotate(${tilt*lift}deg) scale(${1+lift*.06})`,
            offset:at + duration*t
          });
        }
        at += duration;
        if (last) {
          hops.push({transform:end,offset:at});
          shadows.push({transform:end,opacity:.6,offset:at});
        }
        tile.animate([{filter:"brightness(1.24)",transform:"translateY(2px)"},{filter:"brightness(1)",transform:"none"}],{duration:150,delay:at});
        effect(last ? "land" : "step",at/1000);
        x=dx; y=dy;
      }
      for (const key of [...hops,...shadows]) key.offset /= at;
      ghost.firstChild.animate(shadows,{duration:at,fill:"forwards"});
      await ghost.lastChild.animate(hops,{duration:at,fill:"forwards"}).finished;
    } finally {
      ghost.remove();
      piece.style.visibility = "";
    }
  }

  async function update(data) {
    if (moving) { queuedState = data; return; }
    const sentToBot = directOffer() && trigger?.type === "submit" && player(draft.toId)?.isBot;
    const elapsed = clearPending();
    menu = null;
    tableSlot = data.slot;
    if (data.revision === revision) { schedule(); return; }
    clearTimeout(timer);
    const prev = state;
    revision = data.revision;
    state = data.state;
    preview = data.preview && {...data.preview.data,fromId:data.preview.fromId};
    clearTimeout(previewHeartbeat);
    previewHeartbeat = undefined;
    clockOffset = data.serverTime - Date.now();
    const move = state.lastMove;
    const roll = prev?.phase === "playing" && move && move.ts !== prev.lastMove?.ts;
    const animate = !!roll && state.phase === "playing" && !document.hidden && !reduced.matches;
    if (sheet.open && view !== "leave" && (prev?.phase !== state.phase || (typeof view !== "number" && !tradeEditor() && !viewingTrade()))) sheet.close();
    cancelAnimationFrame(cashFrame);
    stageBalances(prev);
    render(animate);
    if (sheet.open && tradeEditor()) shareDraft();
    if (state.trade?.toId === me.id && prev?.trade?.id !== state.trade.id && view !== "leave" && !(sheet.open && viewingTrade())) openSheet("incoming");
    if (sentToBot && state.log[0]?.id !== prev.log[0]?.id) {
      sheet.close();
      toast(state.log[0][lang]);
    }
    // Settle the lobby dice once, priming the canvas before the first throw.
    if (!prev && state.phase === "lobby" && !document.hidden && !reduced.matches) {
      void window.siqDice.roll(root, { intro: true });
    }
    if (roll && !elapsed) effect("dice");
    if (animate) {
      moving = true;
      root.classList.add("moving");
      const piece = root.querySelector(`[data-piece="${CSS.escape(move.playerId)}"]`);
      if (piece) piece.style.visibility = "hidden";
      const origin = root.querySelector(`[data-tile="${move.from}"] .pieces`);
      const placeholder = document.createElement("span");
      placeholder.className = "piece turn";
      placeholder.innerHTML = token(player(move.playerId));
      origin.append(placeholder);
      try {
        await window.siqDice.roll(root, { elapsed });
        placeholder.dataset.piece = move.playerId;
        if (piece) piece.removeAttribute("data-piece");
        await animateMove(move);
      } finally {
        placeholder.remove();
        if (piece) {
          piece.dataset.piece = move.playerId;
          piece.style.visibility = "";
        }
        moving = false;
        root.classList.remove("moving");
        animateBalances();
        renderEvents();
        root.querySelector(".drawn")?.classList.add("dealt");
      }
    }
    revealChanges(prev);
    tableSounds(prev, roll && reduced.matches ? window.siqDice.throwMs / 1000 : 0);
    if (queuedState) {
      const next = queuedState;
      queuedState = null;
      return update(next);
    }
    schedule();
  }

  window.addEventListener("message", event => {
    const data = event.data;
    if (event.source !== parent || data?.source !== "siq-host") return;
    if (data.type === "init") {
      hub = data.hub === true;
      me = data.user;
      serverName = data.server?.name || "";
      lang = data.preferences?.lang === "en" ? "en" : "fa";
      sound = data.preferences?.sound !== false;
    } else if (data.type === "menu" && me) {
      clearPending();
      menu = data;
      revision = 0;
      render();
    } else if (data.type === "state" && me) void update(data);
    else if (data.type === "preview" && data.revision === revision && state) receivePreview(data.preview);
    else if (data.type === "error") {
      leaving = false;
      clearPending();
      effect("error");
      const errors = {
        "Trade expired.": "زمان پیشنهاد تمام شد",
        "Trade only before ending your turn.": "معامله فقط قبل از پایان نوبت ممکنه",
        "Choose something to trade.": "مبلغ یا کارت‌های معامله رو انتخاب کن",
        "All tables are full.": "تمام میزها پره",
        "Table is full.": "ظرفیت این میز پر شده",
        "Game already started.": "بازی شروع شده",
        "Table unavailable.": "این میز دیگه در دسترس نیست",
      };
      toast(lang === "fa" && errors[data.message] || data.message);
      if (sheet.open) sheet.close();
      if (state) schedule();
    }
  });
  // A cached document can load before React installs the host listener.
  const handshake = setInterval(() => {
    if (!me) post("ready");
    else clearInterval(handshake);
  }, 1000);
  window.addEventListener("pagehide", event => {
    if (event.persisted) return;
    clearInterval(clock);
    clearInterval(handshake);
    cancelAnimationFrame(cashFrame);
    cashChanges.clear();
    clearTimeout(timer);
    clearTimeout(toastTimer);
    clearTimeout(previewHeartbeat);
    queuedState = null;
    silence();
    if (audio && audio.state !== "closed") void audio.close().catch(() => {});
  });
  post("ready");
})();
