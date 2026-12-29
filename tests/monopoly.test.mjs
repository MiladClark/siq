// node --experimental-strip-types --test tests/monopoly.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import {
  initialMonopoly,
  applyMonopolyCommand,
  canPreviewTrade,
  tickMonopoly,
  TURN_MS,
  TRADE_MS,
  calculateRent,
  getHumanPlayers,
  MAX_PLAYERS,
  hasFullGroup,
  BOARD_TILES,
  MonopolyError,
} from "../packages/shared/src/lib/monopoly-engine.ts";

const alice = { id: "u1", name: "Alice" };
const bob = { id: "u2", name: "Bob" };

test("eight seats have distinct colors, and vacant seats can be reused", () => {
  let s = initialMonopoly(alice);
  assert.equal(MAX_PLAYERS, 8);
  for (let i = 2; i <= 8; i++) {
    s = applyMonopolyCommand(s, { action: "join" }, { id: "u" + i, name: "Guest " + i });
  }
  const late = { id: "u9", name: "Late guest" };
  assert.equal(getHumanPlayers(s).length, 8);
  assert.equal(new Set(s.players.map(p => p.color)).size, 8);
  assert.equal(new Set(s.players.map(p => p.pawn)).size, 8);
  assert.throws(() => applyMonopolyCommand(s, { action: "join" }, late), /full/);
  assert.throws(() => applyMonopolyCommand(s, { action: "add_bot" }, alice), /full/);
  s = applyMonopolyCommand(s, { action: "leave" }, bob);
  s = applyMonopolyCommand(s, { action: "add_bot" }, alice);
  assert.equal(s.players.length, 8);
  assert.equal(getHumanPlayers(s).length, 7);
  assert.equal(new Set(s.players.map(p => p.color)).size, 8);
  s = applyMonopolyCommand(s, { action: "start" }, alice);
  assert.throws(() => applyMonopolyCommand(s, { action: "join" }, late), /already started/);
});

test("table photos follow each player and an admin reset keeps the host's identity", () => {
  const host = { ...alice, avatarUrl: "/api/uploads/alice.webp" };
  const guest = { ...bob, avatarUrl: "/api/uploads/bob.webp" };
  const lobby = applyMonopolyCommand(initialMonopoly(host), { action: "join" }, guest);
  const changed = { ...host, avatarUrl: "/api/uploads/new.webp" };
  const playing = applyMonopolyCommand(lobby, { action: "start" }, changed);
  assert.deepEqual(playing.players.map(p => p.avatarUrl), [changed.avatarUrl, guest.avatarUrl]);
  assert.equal(lobby.players[0].avatarUrl, host.avatarUrl);
  const finished = applyMonopolyCommand(playing, { action: "leave" }, guest);
  const reset = applyMonopolyCommand(finished, { action: "reset" }, guest, { isAdmin: true });
  assert.equal(reset.players[0].id, host.id);
  assert.equal(reset.players[0].avatarUrl, changed.avatarUrl);
  const removed = applyMonopolyCommand(reset, { action: "add_bot" }, { ...host, avatarUrl: null });
  assert.deepEqual(removed.players.map(p => p.avatarUrl), [null, null]);
});

// Fixed RNG helper: values in [0, 1) representing dice rolls (d-1)/6
const diceRng = (...rolls) => {
  let i = 0;
  return () => {
    const val = rolls[i++] ?? 1;
    return (val - 0.5) / 6;
  };
};

function setupStarted() {
  let s = initialMonopoly(alice, 1000, () => 0.1);
  s = applyMonopolyCommand(s, { action: "join" }, bob, { now: 1001 });
  s = applyMonopolyCommand(s, { action: "start" }, alice, { now: 1002 });
  return s;
}

test("passing GO pays $200 and buying street deducts price", () => {
  let s = setupStarted();
  s.players[0].position = 38;
  // rolls 2 + 1 = 3 -> lands on tile 1 (Salvador, $60), passing GO (+$200)
  s = applyMonopolyCommand(s, { action: "roll" }, alice, { rng: diceRng(2, 1) });
  assert.equal(s.players[0].position, 1);
  assert.equal(s.players[0].cash, 1700);
  assert.equal(s.pendingBuyTileId, 1);
  s = applyMonopolyCommand(s, { action: "buy" }, alice);
  assert.equal(s.players[0].cash, 1640);
  assert.equal(s.properties[1].ownerId, "u1");
});

test("3 consecutive doubles sends player straight to Jail", () => {
  let s = setupStarted();
  s = applyMonopolyCommand(s, { action: "roll" }, alice, { rng: diceRng(2, 2) });
  assert.equal(s.doublesCount, 1);
  assert.equal(s.hasRolled, false);
  // Tile 4 is Income Tax (no buy prompt), roll again
  s = applyMonopolyCommand(s, { action: "roll" }, alice, { rng: diceRng(3, 3) });
  assert.equal(s.doublesCount, 2);
  assert.equal(s.hasRolled, false);
  // Tile 10 is Jail / Just Visiting
  s = applyMonopolyCommand(s, { action: "roll" }, alice, { rng: diceRng(4, 4) });
  assert.equal(s.players[0].inJail, true);
  assert.equal(s.players[0].position, 10);
  assert.equal(s.doublesCount, 0);
});

test("airport and utility rent scale correctly", () => {
  let s = setupStarted();
  s.properties[5] = { ownerId: "u1", houses: 0, mortgaged: false };
  assert.equal(calculateRent(s, 5, 7), 25);
  s.properties[15] = { ownerId: "u1", houses: 0, mortgaged: false };
  assert.equal(calculateRent(s, 5, 7), 50);
  s.properties[25] = { ownerId: "u1", houses: 0, mortgaged: false };
  s.properties[35] = { ownerId: "u1", houses: 0, mortgaged: false };
  assert.equal(calculateRent(s, 5, 7), 200);

  s.properties[12] = { ownerId: "u1", houses: 0, mortgaged: false };
  assert.equal(calculateRent(s, 12, 8), 32); // 4 * 8
  s.properties[28] = { ownerId: "u1", houses: 0, mortgaged: false };
  assert.equal(calculateRent(s, 12, 8), 80); // 10 * 8
});

test("even building rule, monopoly 2x rent, mortgage and unmortgage +10%", () => {
  let s = setupStarted();
  s.properties[1] = { ownerId: "u1", houses: 0, mortgaged: false };
  s.properties[3] = { ownerId: "u1", houses: 0, mortgaged: false };
  assert.equal(hasFullGroup(s, "u1", "brown"), true);
  // Doubled base rent without houses
  assert.equal(calculateRent(s, 1, 5), (BOARD_TILES[1].rent[0]) * 2);

  s = applyMonopolyCommand(s, { action: "build", tileId: 1 }, alice);
  assert.equal(s.properties[1].houses, 1);
  // Must build evenly before second house on tile 1
  assert.throws(() => applyMonopolyCommand(s, { action: "build", tileId: 1 }, alice), MonopolyError);
  s = applyMonopolyCommand(s, { action: "build", tileId: 3 }, alice);
  assert.equal(s.properties[3].houses, 1);
  // Cannot mortgage while group has buildings
  assert.throws(() => applyMonopolyCommand(s, { action: "mortgage", tileId: 1 }, alice), MonopolyError);

  s = applyMonopolyCommand(s, { action: "sell_building", tileId: 1 }, alice);
  s = applyMonopolyCommand(s, { action: "sell_building", tileId: 3 }, alice);
  s = applyMonopolyCommand(s, { action: "mortgage", tileId: 1 }, alice);
  assert.equal(s.properties[1].mortgaged, true);
  assert.equal(calculateRent(s, 1, 5), 0);
  // Unmortgage costs ceil(30 * 1.1) = 33
  const cashBefore = s.players[0].cash;
  s = applyMonopolyCommand(s, { action: "unmortgage", tileId: 1 }, alice);
  assert.equal(s.properties[1].mortgaged, false);
  assert.equal(s.players[0].cash, cashBefore - 33);
});

test("auction resolves to highest bidder when others pass", () => {
  let s = setupStarted();
  s.pendingBuyTileId = 39; // New York ($400)
  s = applyMonopolyCommand(s, { action: "decline" }, alice);
  assert.equal(s.auction.tileId, 39);
  s = applyMonopolyCommand(s, { action: "bid", amount: 250 }, bob);
  assert.equal(s.auction.highBidderId, "u2");
  s = applyMonopolyCommand(s, { action: "auction_pass" }, alice);
  assert.equal(s.auction, null);
  assert.equal(s.properties[39].ownerId, "u2");
  assert.equal(s.players[1].cash, 1250);
});

test("trading and bankruptcy transfer assets cleanly and crown winner", () => {
  let s = setupStarted();
  s.hasRolled = true;
  s.properties[1] = { ownerId: "u1", houses: 0, mortgaged: false };
  s.properties[3] = { ownerId: "u2", houses: 0, mortgaged: false };
  s = applyMonopolyCommand(s, {
    action: "propose_trade",
    toId: "u2",
    offerCash: 100,
    offerProps: [],
    offerJailCards: 0,
    requestCash: 0,
    requestProps: [3],
    requestJailCards: 0,
  }, alice, { now: 2000 });
  s = applyMonopolyCommand(s, { action: "accept_trade", tradeId: s.trade.id }, bob, { now: 3000 });
  assert.equal(s.properties[3].ownerId, "u1");
  assert.equal(s.players[0].cash, 1400);
  assert.equal(s.players[1].cash, 1600);

  // Bankruptcy makes Bob win
  s = applyMonopolyCommand(s, { action: "bankrupt" }, alice);
  assert.equal(s.phase, "finished");
  assert.equal(s.winnerId, "u2");
});

test("the roll path preserves the landing before a card moves the pawn", () => {
  let s = setupStarted();
  s.players[0].position = 38;
  s.chanceDeck = ["c9", "c1"];
  s = applyMonopolyCommand(s, { action: "roll" }, alice, { now: 2000, rng: diceRng(4, 5) });
  assert.deepEqual(s.lastMove, { playerId: alice.id, from: 38, steps: 9, ts: 2000 });
  assert.equal(s.players[0].position, 4);
  assert.equal(s.players[0].cash, 1500);
  assert.throws(() => applyMonopolyCommand(s, { action: "end_turn" }, bob), MonopolyError);
});

test("bots cannot force an auction to close early or spend a standing bid", () => {
  let s = initialMonopoly(alice);
  s = applyMonopolyCommand(s, { action: "add_bot" }, alice);
  s = applyMonopolyCommand(s, { action: "start" }, alice);
  s.pendingBuyTileId = 39;
  const act = (action, now, actor = alice) => applyMonopolyCommand(s, { action }, actor, { now });
  s = act("decline", 100);
  assert.throws(() => act("bot_step", 101, bob), MonopolyError);
  s = act("bot_step", 102);
  assert.equal(s.auction.currentBid, 10);
  assert.throws(() => act("bot_step", 103), /human bids/);
  assert.throws(() => act("end_turn", 104), /auction/);
  s = act("bot_step", 30100);
  assert.equal(s.auction, null);
  assert.equal(s.properties[39].ownerId, s.players[1].id);
  assert.equal(s.players[1].cash, 1490);
});

test("third failed jail roll collects bail before resolving another debt", () => {
  let s = setupStarted();
  Object.assign(s.players[0], { cash: 0, inJail: true, jailTurns: 2, position: 10 });
  s.properties[5] = { ownerId: alice.id, houses: 0, mortgaged: false };
  s.properties[13] = { ownerId: bob.id, houses: 4, mortgaged: false };
  s = applyMonopolyCommand(s, { action: "roll" }, alice, { rng: diceRng(2,1) });
  assert.equal(s.debt.amount, 50);
  assert.equal(s.players[0].position, 10);
  s = applyMonopolyCommand(s, { action: "mortgage", tileId: 5 }, alice);
  assert.equal(s.players[0].cash, 50);
  assert.equal(s.players[0].position, 13);
  assert.equal(s.debt.creditorId, bob.id);
  assert.equal(s.debt.amount, BOARD_TILES[13].rent[4]);
});

test("jail cards are returned to the deck after use", () => {
  let s = setupStarted();
  s.chanceDeck = ["c8","c2"];
  s = applyMonopolyCommand(s, { action: "roll" }, alice, { rng: diceRng(4,3) });
  assert.equal(s.players[0].jailFreeCards, 1);
  Object.assign(s.players[0], { inJail: true, position: 10 });
  assert.throws(() => applyMonopolyCommand(s, { action: "use_jail_card" }, alice), MonopolyError);
  s.hasRolled = false;
  s = applyMonopolyCommand(s, { action: "use_jail_card" }, alice);
  assert.equal(s.players[0].inJail, false);
  assert.deepEqual(s.chanceDeck, ["c2","c8"]);
});

test("upgrading a hotel and selling it conserve houses and hotels", () => {
  let s = setupStarted();
  for (const id of [1,3]) s.properties[id] = { ownerId: alice.id, houses: 4, mortgaged: false };
  s.bankHouses = 24;
  s = applyMonopolyCommand(s, { action: "build", tileId: 1 }, alice);
  assert.deepEqual([s.bankHotels,s.bankHouses], [11,28]);
  const sell = { action: "sell_building", tileId: 1 };
  assert.throws(() => applyMonopolyCommand({ ...s, bankHouses: 3 }, sell, alice), MonopolyError);
  s = applyMonopolyCommand(s, sell, alice);
  assert.deepEqual([s.bankHotels,s.bankHouses], [12,24]);
});

test("a debt blocks trading and is settled by mortgaging an asset on timeout", () => {
  let s = setupStarted();
  s.properties[6] = { ownerId: alice.id, houses: 0, mortgaged: false };
  s.players[0].cash = 10;
  s.chanceDeck = ["c14","c2"];
  s = applyMonopolyCommand(s, { action: "roll" }, alice, { rng: diceRng(4,3) });
  assert.equal(s.debt.amount, 50);
  const offer = {
    action: "propose_trade", toId: bob.id, offerCash: 0, requestCash: 50,
    offerProps: [], requestProps: [], offerJailCards: 0, requestJailCards: 0,
  };
  assert.throws(() => applyMonopolyCommand(s, offer, alice, { now: 2000 }), /before ending/);
  s = tickMonopoly(s, s.turnStartedAt + TURN_MS);
  assert.equal(s.turnIndex, 1);
  assert.equal(s.properties[6].mortgaged, true);
  assert.equal(s.debt, null);
  assert.equal(s.players[0].cash, 10);
  assert.equal(s.players[1].cash, 1550);
});

const directOffer = {
  action: "propose_trade", toId: bob.id, offerCash: 105, requestCash: 0,
  offerProps: [1,3], requestProps: [16], offerJailCards: 0, requestJailCards: 0,
};
function tradingTable() {
  const s = setupStarted();
  for (const id of [1,3,16]) {
    s.properties[id] = { ownerId: id === 16 ? bob.id : alice.id, houses: 0, mortgaged: false };
  }
  return s;
}

test("only the active player can offer multiple properties plus cash at end of turn", () => {
  let s = tradingTable();
  const offer = (data = {}, who = alice) => applyMonopolyCommand(s, { ...directOffer, ...data }, who, { now: 2000 });
  assert.throws(() => offer(), /before ending/);
  s.hasRolled = true;
  s.pendingBuyTileId = 8;
  assert.throws(() => offer(), /before ending/);
  s.pendingBuyTileId = null;
  assert.throws(() => offer({}, bob), MonopolyError);
  assert.throws(() => offer({ offerCash: 1501 }), /cash/);
  s = offer();
  assert.throws(() => offer(), /open/);
  const accept = { action: "accept_trade", tradeId: s.trade.id };
  assert.throws(() => applyMonopolyCommand(s, accept, alice, { now: 2100 }), /Not your/);
  assert.throws(() => applyMonopolyCommand(s, { action: "mortgage", tileId: 1 }, alice, { now: 2100 }), /Cancel/);
  const result = applyMonopolyCommand(s, accept, bob, { now: 2200 });
  assert.deepEqual([1,3,16].map(id => result.properties[id].ownerId), [bob.id,bob.id,alice.id]);
  assert.deepEqual(result.players.map(p => p.cash), [1395,1605]);
  assert.equal(result.trade, null);
  const end = applyMonopolyCommand(s, { action: "end_turn" }, alice, { now: 2200 });
  assert.equal(end.trade, null);
  const deadline = s.trade.endsAt;
  assert.throws(() => applyMonopolyCommand(s, accept, bob, { now: deadline }), /expired/);
  assert.equal(tickMonopoly(s, deadline - 1), s);
  const expired = tickMonopoly(s, deadline);
  assert.equal(expired.trade, null);
  assert.equal(expired.turnIndex, 0);
  assert.equal(expired.turnStartedAt, s.turnStartedAt + TRADE_MS);
  assert.equal(expired.properties[16].ownerId, bob.id);
});

function lastSecondOffer() {
  const s = tradingTable();
  s.hasRolled = true;
  return applyMonopolyCommand(s, directOffer, alice, { now: s.turnStartedAt + TURN_MS - 1000 });
}

function counterFor(s) {
  return {
    action: "counter_trade", tradeId: s.trade.id, toId: alice.id,
    offerProps: [16], offerCash: 0, offerJailCards: 0,
    requestProps: [3], requestCash: 125, requestJailCards: 0,
  };
}

test("live drafts only show the active editor's tradable cards and leave the game unchanged", () => {
  const s = tradingTable();
  const now = s.turnStartedAt + 100;
  const empty = { ...directOffer, offerProps: [], requestProps: [], offerCash: 0 };
  assert.equal(canPreviewTrade(s, alice.id, empty, now), false);
  s.hasRolled = true;
  const original = structuredClone(s);
  assert.equal(canPreviewTrade(s, alice.id, empty, now, 16), true);
  assert.equal(canPreviewTrade(s, alice.id, directOffer, now, 1), true);
  assert.equal(canPreviewTrade(s, alice.id, directOffer, now, 6), false);
  assert.equal(canPreviewTrade(s, alice.id, { ...directOffer, requestProps: [1] }, now), false);
  assert.equal(canPreviewTrade(s, bob.id, { ...empty, toId: alice.id }, now), false);
  assert.equal(canPreviewTrade(s, alice.id, empty, s.turnStartedAt + TURN_MS), false);
  assert.deepEqual(s, original);
  s.properties[3].houses = 1;
  assert.equal(canPreviewTrade(s, alice.id, empty, now, 1), false);
});

test("only the recipient can preview a counter and editing cannot extend the deadline", () => {
  const s = lastSecondOffer(), counter = counterFor(s);
  const original = structuredClone(s);
  assert.equal(canPreviewTrade(s, alice.id, directOffer, s.trade.createdAt), false);
  assert.equal(canPreviewTrade(s, bob.id, counter, s.trade.endsAt - 1), true);
  assert.equal(canPreviewTrade(s, bob.id, counter, s.trade.endsAt), false);
  assert.deepEqual(s, original);
});

test("counteroffers switch sides and only the latest terms can transfer assets", () => {
  const s = lastSecondOffer();
  const sent = s.trade.endsAt - 1;
  const reply = applyMonopolyCommand(s, counterFor(s), bob, { now: sent });
  assert.equal(reply.turnIndex, s.turnIndex);
  assert.equal(reply.trade.createdAt, sent);
  assert.equal(reply.trade.endsAt, sent + TRADE_MS);
  assert.notEqual(reply.trade.id, s.trade.id);
  assert.deepEqual([reply.trade.fromId, reply.trade.toId], [bob.id, alice.id]);
  assert.deepEqual(reply.properties, s.properties);
  assert.deepEqual(reply.players, s.players);
  assert.equal(tickMonopoly(reply, s.trade.endsAt), reply);
  const accept = { action: "accept_trade", tradeId: reply.trade.id };
  const now = reply.trade.endsAt - 1;
  assert.throws(() => applyMonopolyCommand(reply, accept, bob, { now }), /Not your/);
  for (const action of ["accept_trade","decline_trade","counter_trade"]) {
    assert.throws(() => applyMonopolyCommand(reply, { ...counterFor(s), action }, bob, { now }), /expired/);
  }
  const done = applyMonopolyCommand(reply, accept, alice, { now });
  assert.deepEqual(done.players.map(p => p.cash), [1375,1625]);
  assert.deepEqual([1,3,16].map(i => done.properties[i].ownerId), [alice.id,bob.id,alice.id]);
  assert.equal(done.trade, null);
  assert.equal(done.turnStartedAt + TURN_MS - now, 1000);
});

test("countering requires an unexpired offer, its recipient, original sender and valid assets", () => {
  const s = lastSecondOffer();
  const third = { ...s.players[0], id: "u3", name: "Charlie" };
  s.players.push(third);
  const now = s.trade.createdAt + 10;
  const counter = (patch, who = bob) => applyMonopolyCommand(s, { ...counterFor(s), ...patch }, who, { now });
  assert.throws(() => counter({}, third), /recipient/);
  assert.throws(() => counter({ toId: bob.id }, alice), /recipient/);
  assert.throws(() => counter({ toId: third.id }), /recipient/);
  assert.throws(() => counter({ offerProps: [1] }), /own/);
  assert.throws(() => counter({ requestProps: [16] }), /Partner/);
  assert.throws(() => counter({ offerCash: 1501 }), /cash/);
  assert.throws(() => counter({ requestCash: 1501 }), /cash/);
  assert.throws(() => applyMonopolyCommand(s, counterFor(s), bob, { now:s.trade.endsAt }), /expired/);
});

test("repeated counters pause the same turn and timeout or rejection restores the exact remainder", () => {
  const s = lastSecondOffer();
  const first = applyMonopolyCommand(s, counterFor(s), bob, { now:s.trade.createdAt + 23000 });
  const next = applyMonopolyCommand(first, {
    ...directOffer, action:"counter_trade", tradeId:first.trade.id, offerCash:80,
  }, alice, { now:first.trade.createdAt + 21000 });
  assert.equal(next.trade.endsAt - next.trade.createdAt, TRADE_MS);
  const declined = applyMonopolyCommand(next, { action:"decline_trade", tradeId:next.trade.id }, bob,
    { now:next.trade.createdAt + 3000 });
  assert.equal(declined.turnStartedAt + TURN_MS, next.trade.createdAt + 4000);
  const expired = tickMonopoly(next, next.trade.endsAt);
  assert.equal(expired.trade, null);
  assert.deepEqual(expired.players, s.players);
  assert.deepEqual(expired.properties, s.properties);
  assert.equal(expired.turnStartedAt + TURN_MS, next.trade.endsAt + 1000);
  assert.equal(tickMonopoly(expired, next.trade.endsAt + 1000).turnIndex, 1);
});

test("an unanswered trade pauses the turn for exactly 30 seconds, including on a late poll", () => {
  const s = lastSecondOffer();
  const { createdAt, endsAt, id } = s.trade;
  assert.equal(endsAt - createdAt, 30_000);
  assert.equal(tickMonopoly(s, endsAt - 1), s);
  for (const action of ["accept_trade", "decline_trade"]) {
    assert.throws(() => applyMonopolyCommand(s, { action, tradeId: id }, bob, { now: endsAt }), /expired/);
  }
  const resumed = tickMonopoly(s, endsAt + 500);
  assert.equal(resumed.trade, null);
  assert.equal(resumed.turnIndex, 0);
  assert.equal(resumed.turnStartedAt + TURN_MS, endsAt + 1000);
  assert.deepEqual(resumed.players, s.players);
  assert.deepEqual(resumed.properties, s.properties);
  assert.match(resumed.log[0].en, /declined automatically/);
  assert.equal(tickMonopoly(resumed, endsAt + 999), resumed);
  assert.equal(tickMonopoly(resumed, endsAt + 1000).turnIndex, 1);
  assert.equal(tickMonopoly(s, endsAt + 1000).turnIndex, 1);
});

test("acceptance, rejection and withdrawal each restore the exact time left at submission", () => {
  const s = lastSecondOffer();
  const now = s.trade.endsAt - 1;
  for (const [action, actor] of [["accept_trade",bob],["decline_trade",bob],["decline_trade",alice]]) {
    const resumed = applyMonopolyCommand(s, { action, tradeId: s.trade.id }, actor, { now });
    assert.equal(resumed.trade, null);
    assert.equal(resumed.turnStartedAt + TURN_MS - now, 1000);
    assert.equal(resumed.properties[16].ownerId, action === "accept_trade" ? alice.id : bob.id);
    assert.equal(tickMonopoly(resumed, now + 1000).turnIndex, 1);
  }
});

test("the recipient leaving resumes the turn without granting the full 30 seconds", () => {
  const s = lastSecondOffer();
  s.players.push({ ...s.players[1], id: "u3", name: "Charlie" });
  const now = s.trade.createdAt + 5000;
  const resumed = applyMonopolyCommand(s, { action: "leave" }, bob, { now });
  assert.equal(resumed.trade, null);
  assert.equal(resumed.turnIndex, 0);
  assert.equal(resumed.turnStartedAt + TURN_MS - now, 1000);
});

function saleTable() {
  const s = tradingTable();
  s.hasRolled = true;
  s.properties[16].ownerId = alice.id;
  s.properties[1].ownerId = s.properties[3].ownerId = bob.id;
  return s;
}
const sale = { ...directOffer, offerCash: 0, offerProps: [16], requestCash: 24, requestProps: [1,3] };

test("a seller requests several buyer properties and cash, all transferred only after acceptance", () => {
  const s = saleTable();
  const submit = changes => applyMonopolyCommand(s, { ...sale, ...changes }, alice, { now: 2000 });
  assert.throws(() => submit({ requestCash: 1501 }), /cash/);
  assert.throws(() => submit({ requestProps: [16] }), /Partner/);
  const pending = submit();
  assert.deepEqual(pending.players, s.players);
  assert.deepEqual(pending.properties, s.properties);
  const reply = action => applyMonopolyCommand(pending, { action, tradeId: pending.trade.id }, bob, { now: 7000 });
  const declined = reply("decline_trade");
  assert.deepEqual(declined.properties, s.properties);
  assert.deepEqual(declined.players, s.players);
  const bought = reply("accept_trade");
  assert.deepEqual([16,1,3].map(id => bought.properties[id].ownerId), [bob.id,alice.id,alice.id]);
  assert.deepEqual(bought.players.map(p => p.cash), [1524,1476]);
  assert.equal(bought.turnStartedAt, s.turnStartedAt + 5000);
  assert.equal(bought.trade, null);
});

test("bot purchases count cash and requested cards together and account for mortgages", () => {
  const s = saleTable();
  s.players[1].isBot = true;
  const ask = (requestCash, requestProps = []) =>
    applyMonopolyCommand(s, { ...sale, requestCash, requestProps }, alice, { now: 2000 });
  assert.equal(ask(25,[1,3]).properties[16].ownerId, alice.id);
  assert.equal(ask(24,[1,3]).properties[16].ownerId, bob.id);
  assert.equal(ask(0,[1,3]).properties[16].ownerId, bob.id);
  assert.equal(ask(144).players[0].cash, 1644);
  assert.equal(ask(145).players[0].cash, 1500);
  assert.equal(ask(145).trade, null);
  s.properties[16].mortgaged = true;
  assert.equal(ask(65).properties[16].ownerId, alice.id);
  assert.equal(ask(64).properties[16].ownerId, bob.id);
});

test("a bot values distinct cards once, rejects low bids and accepts the threshold", () => {
  const s = tradingTable();
  s.players[1].isBot = s.hasRolled = true;
  const bid = offerCash => applyMonopolyCommand(s, { ...directOffer, offerProps: [1,1,3], offerCash }, alice, { now: 2000 });
  assert.equal(bid(104).properties[16].ownerId, bob.id);
  assert.equal(bid(105).properties[16].ownerId, alice.id);
  assert.equal(bid(105).trade, null);
  assert.equal(bid(105).turnStartedAt, s.turnStartedAt);
  assert.equal(bid(104).turnStartedAt, s.turnStartedAt);
});

test("timeout rolls once and preserves an unbought property's auction before advancing", () => {
  const s = setupStarted();
  const deadline = s.turnStartedAt + TURN_MS;
  const timedOut = tickMonopoly(s, deadline, diceRng(1,2));
  assert.equal(timedOut.players[0].position, 3);
  assert.equal(timedOut.auction.tileId, 3);
  assert.equal(tickMonopoly(timedOut, timedOut.auction.endsAt - 1), timedOut);
  const next = tickMonopoly(timedOut, timedOut.auction.endsAt);
  assert.equal(next.auction, null);
  assert.equal(next.turnIndex, 1);
  assert.equal(next.hasRolled, false);
  assert.equal(next.turnStartedAt, timedOut.auction.endsAt);
});

test("auction time does not consume the active player's remaining time", () => {
  let s = setupStarted();
  const start = s.turnStartedAt;
  s = applyMonopolyCommand(s, { action: "roll" }, alice, { now: start + 2000, rng: diceRng(1,2) });
  s = applyMonopolyCommand(s, { action: "decline" }, alice, { now: start + 5000 });
  const end = s.auction.endsAt;
  s = tickMonopoly(s, end);
  assert.equal(s.turnIndex, 0);
  assert.equal(s.turnStartedAt + TURN_MS - end, TURN_MS - 5000);
});

test("neither the host nor an admin can reset an occupied lobby or live match", () => {
  const lobby = applyMonopolyCommand(initialMonopoly(alice), { action: "join" }, bob);
  const game = applyMonopolyCommand(lobby, { action: "start" }, alice);
  for (const state of [lobby, game]) {
    assert.throws(() => applyMonopolyCommand(state, { action: "reset" }, alice), /not finished/);
    assert.throws(() => applyMonopolyCommand(state, { action: "reset" }, bob, { isAdmin: true }), /not finished/);
  }
  const finished = applyMonopolyCommand(game, { action: "leave" }, alice);
  assert.equal(finished.phase, "finished");
  assert.equal(finished.hostId, bob.id);
  assert.deepEqual(getHumanPlayers(finished).map(p => p.id), [bob.id]);
  assert.throws(() => applyMonopolyCommand(finished, { action: "reset" }, alice), /Only the host/);
  assert.equal(getHumanPlayers(applyMonopolyCommand(finished, { action: "leave" }, bob)).length, 0);
});

test("bots never keep a lobby or live game occupied", () => {
  let lobby = initialMonopoly(alice);
  for (let i = 0; i < 2; i++) lobby = applyMonopolyCommand(lobby, { action: "add_bot" }, alice);
  const game = applyMonopolyCommand(lobby, { action: "start" }, alice);
  for (const state of [lobby, game]) {
    assert.deepEqual(getHumanPlayers(state).map(p => p.id), [alice.id]);
    const left = applyMonopolyCommand(state, { action: "leave" }, alice);
    assert.equal(left.players.filter(p => p.isBot).length, 2);
    assert.equal(getHumanPlayers(left).length, 0);
  }
  assert.equal(getHumanPlayers(applyMonopolyCommand(game, { action: "bankrupt" }, alice)).length, 0);
});

test("a departing host passes control to a human, never to a bot", () => {
  let s = initialMonopoly(alice);
  s = applyMonopolyCommand(s, { action: "add_bot" }, alice);
  s = applyMonopolyCommand(s, { action: "join" }, bob);
  s = applyMonopolyCommand(s, { action: "start" }, alice);
  s = applyMonopolyCommand(s, { action: "leave" }, alice);
  assert.equal(s.hostId, bob.id);
  assert.deepEqual(getHumanPlayers(s).map(p => p.id), [bob.id]);
  assert.equal(s.turnIndex, 1);
  assert.throws(() => applyMonopolyCommand(s, { action: "reset" }, alice), MonopolyError);
  assert.equal(s.phase, "playing");
  assert.equal(getHumanPlayers(applyMonopolyCommand(s, { action: "leave" }, bob)).length, 0);
});
