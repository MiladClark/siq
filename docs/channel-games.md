# Server games in siq 1.0.8

The desktop and web clients share a sandboxed activity host. Game rules and
presentation ship with the web server. A table belongs to one server and one
game ID. SiqGames is the single installable plugin. Changing channels within the server preserves the game and seat.
Moving home or to another server unmounts the activity.
The frame fills the available space. Provide exit and fullscreen controls
within the activity itself. Selecting the active plugin again leaves it open.

## Lobby and table selection

The workspace dock opens the SiqGames selector. Each card shows the number
of available or running tables. Selecting a game mounts one sandboxed frame
and forwards only that game's tables. The selector never joins a table.
Returning from a lobby removes the game frame. Leaving a table for the
selector also releases the seat and resets the host. Closing SiqGames
disposes both frames and stops the session and preview requests. Server membership is required for all reads
and commands. A voice channel can deliver a refresh hint but is optional.

The shared endpoint allocates slots 1–4 per server and game. A unique index
resolves concurrent creates and the caller can retry the next slot. The
creator hosts the table. Siqopoly allows eight seats including bots. Human
player counts exclude bots. Only open lobbies with free seats accept joins.
A seated player can resume their own table. The exit dialog offers a return
to the menu or closing the game. Both actions relinquish the seat.

## Table lifetime

The host removes the frame and stops session requests on exit. For games
with `participants`, return only active human players and support `leave`.
The host releases a seated user on close or unmount, waiting for any pending
command before sending the final request. Spectators do not occupy seats.
Each table has an `instanceId` so delayed exits cannot affect a replacement.

Siqopoly deletes the table when its last active human leaves or goes bankrupt.
The exit icon releases only the current seat. Hosts and administrators cannot
close the table or end a live match. A new match can start after a win.
Session requests renew human seats. Unexpected disconnects expire after
30 seconds (90 seconds in the background). The next session or activity-list
request removes expired seats. Listing activities never renews them and there
are no per-table server timers.

## Siqopoly turns and offers

Each player gets 90 seconds, including extra rolls. An auction pauses this
clock and has its own 30-second deadline. The server applies the optional
game `tick` on existing table requests. It saves changes once per revision
and sends the turn deadline and server time to the clients.

On timeout, a player who still owes a roll rolls automatically. Outstanding
debt triggers mortgages, then building sales, then bankruptcy if necessary.
An unresolved purchase goes to auction before the next turn begins.

The active player can offer a trade when End Turn is available. Sending
an offer pauses the turn and starts a separate 30-second response clock.
Acceptance, rejection, withdrawal or the recipient leaving resumes the
remaining turn. Unanswered offers are declined at the deadline, even if
the next poll arrives late. The server checks both sides' assets on
acceptance. Clicking one's own property starts a sale to a selected buyer.
The seller can request money, several of the buyer's properties or both.
Only the recipient can counter, and only to the previous sender. Editing
uses the current deadline. Each sent counteroffer replaces the previous ID
and gives the new recipient 30 seconds. The turn stays paused throughout.
Opening the editor makes Watch Trade available to other seated players.
They can follow card drags, prices and counteroffer edits before submission.
Only sent terms can be accepted. Leaving the editor discards the preview.
Drafts do not pause the turn, extend a response deadline or reserve assets.
Bots sell at 125% of net value and buy at up to 80%, counting cash and
properties together and deducting redemption costs on both sides.

## Siqte (سیکته نرد)

Siqte retains the `siqammon` plugin ID for existing installs and tables.
The plugin uses the same table protocol with two
seats and four slots of its own. The host can fill the second seat with
Arash, a server-controlled opponent. Only people renew seats. No bot job
or interval survives a request. The server advances one due bot action
per table refresh and discards a table when its last person leaves.

The creator can switch off move hints for both seats before creating a
table. This setting survives rematches. The opening pair breaks ties
automatically. Players drag or tap a checker and destination without
choosing a die. One gesture can use multiple dice if the same checker
can legally stop at every intermediate point. To specify a particular
route, play each leg separately. Undo restores the entire last gesture
before confirming the turn. The server checks bar entry,
blocked points, hits, maximum dice usage, higher-die precedence and bearing
off. At 90 seconds it finishes the turn using legal moves. Single wins,
gammons and backgammons score 1, 2 and 3, with no doubling cube. Rematches
preserve the score until a seat is released.

The web dev and build scripts bundle the MIT-licensed `backgammon-ui`
board and its license. Run `node apps/web/scripts/build-siqammon.mjs`
after changing the frame while the dev server is already running.
Run `node --test tests/siqammon.test.mjs` for the game rules.

## siqhokm

The four seats play in fixed pairs (0 and 2 against 1 and 3). Pick an
empty seat in the lobby. The host may add or remove bots and start with
four occupied seats. The initial Hakem is random. Only that player sees
five cards until they choose trump. Each seated player then receives only
their own hand via `publicState(state, userId)`. Never send the raw state
or cache a response across seats.

The server checks ownership, turn and suit, then scores a round when a
team wins seven tricks. A sweep scores two for the Hakem's side or three
for its opponents. Seven match points wins. Human turns time out after
30 seconds. Bots use their hand and visible plays. A bot replaces a
departing player mid-game until the last human leaves.

The frame uses the CC0 @letele/playing-cards React components. Run
`node apps/web/scripts/build-siqhokm.mjs` after editing the frame on
a running dev server. Run `node --test tests/siqhokm.test.mjs` for the rules.

## SiqPoker

`siqpoker` supports two to six players per table. Texas Hold’em, pot-limit
Omaha and Turbo are practice modes with optional bots and temporary chips.
Turbo shortens the normal decision time to 12 seconds and doubles blinds
every four hands up to 32 times the starting level. Master Poker is no-limit
Hold’em for friends, with a shared virtual bankroll per Siqord account.
Non-host players with chips must ready up for each hand. Tables accept
new players between hands. A timeout checks when free and folds otherwise.
All-in hands remain eligible after a player leaves.

The server deals with Node randomInt and scores with
[phe](https://github.com/thlorenz/phe) under the MIT license. Omaha evaluates
each legal two-hole, three-board combination. The client shares the card
renderer with Hokm. Only showdown hands still in contention become public.

The first authenticated poker request initializes `poker_profiles` and its
PostgreSQL trigger. The app database role needs permission to create a table,
function and trigger. A failed installation blocks poker writes. Table changes
and wallet changes commit together, including expiry and deletion. A player's
balance includes reserved chips. Each completed hand records the net result
and balance in a private rolling history of ten hands. Only positive net
results count as wins. Deleting an abandoned table releases reservations
and voids any unfinished hand.

Accounts start with 10,000 virtual chips. Buy-ins are 500, 2,000 or 5,000.
When the total falls below 500 and no chips are reserved, buying into a
500 table tops up to 500 at most once per 24 hours. Chips have no cash value.

Run `node apps/web/scripts/build-siqhokm.mjs siqpoker` to update a running
development server. Run `node --test tests/siqpoker*.test.mjs` to test the
rules. Set `SIQ_TEST_DATABASE_URL` to a local PostgreSQL test database to
include the wallet integration test. Its isolated schema is rolled back.

## Adding a game

1. Give the game a stable ID. Add a card in the `titles` list in
   `apps/web/src/app/api/plugins/siqgames/app/route.ts`. Supply the display
   name, localized labels, player counts, entry function, and the slug of an
   SVG in `apps/web/public/activities/catalog/`. Set the card colors in
   `activities/siqgames/hub.css`. Keep a single SiqGames catalog entry.
2. Return an HTML document from `apps/web/src/app/api/plugins/<id>/app/route.ts`.
   Keep assets under `apps/web/public/activities/<name>/`. The launcher
   embeds only static HTML as inert JSON. Use absolute paths from the web
   origin for scripts and styles. The selected frame inherits the launcher
   CSP and cannot access the host's DOM, credentials or storage.
3. Implement `Game` and register it under the game ID in
   `apps/web/src/lib/games/registry.ts`. Validate commands, check players and
   roles, supply seat photos, capacity and status in the summary, and remove secrets in `publicState`.
   Include `create` and `leave` in the validation schema. The shared session
   endpoint handles server access, creation, seat release,
   revision checks and storage. Use `closeAfter` for last-player cleanup.
   The active list groups registered games under `siqgames`.
4. Test with members in different channels and a non-member. Check duplicate actions,
   stale revisions, loss of channel access, leaving, reconnect and mobile.
   Redeploy the web service. The catalog refreshes on focus and in Plugins.

## Frame protocol

Post messages to `parent` with `source: "siq-plugin"` and a `type`. Validate
`event.source === parent` and `event.data.source === "siq-host"` on receipt.
The host checks the sending frame. Only the host makes authenticated API calls.

- Send `ready` on load. The host responds with `init` containing the public
  user, server, channel and preferences. An unscoped session read returns
  a `menu` event containing `limit` and `tables`. Send an `action` at revision 0
  with `{ action: "create" }` or `{ action: "join", instanceId }`. The host
  binds later requests to the selected instance. A `leave` action opens
  a clean menu frame after releasing the seat.
- `state` supplies `exists`, `instanceId`, `seated`, `revision`, `state`, `summary` and `serverTime`.
  Render the server response. Send `action` with that revision and a command
  object containing an `action` string. On conflicts the host refreshes the
  table. Handle `error` with a message and clear pending input.
- `sync` asks for fresh state. `preferences` stores a JSON preferences object
  up to 2048 characters for the plugin. Use the browser's visibility events
  to suspend effects in a background tab.
- Games with a server-side `preview` validator can post `preview` with the
  current revision and a snapshot or null. The host coalesces edits separately
  from commands. Other seats discover previews on their usual session reads.
  Send `watch_preview` with `enabled: true` while watching to receive faster
  snapshots, then disable it on close. The server keeps only the current
  snapshot per table. A revision change clears it and snapshots older than
  ten seconds are ignored if the editor disconnects.
- `fullscreen`, `close` and `notify` are host controls. Send `close` to exit
  the frame and release the current user's seat.

When init includes `hub: true`, send `back` from the game menu to return to
the selector. SiqGames validates the frame and sends its game ID on commands.
Polls and the 1.0.8 host's final leave can omit the game ID. The session
endpoint resolves it from the table instance after verifying membership.

The existing game key `monopoly` is retained for siqopoly to preserve
installed manifests and stored tables. New games using this protocol need no
installer changes. Native capabilities or a different host protocol require
a client release.

## Virtual game wallet

Each account has a shared SiqCoin balance across servers. Menus receive
`coins`. Only the SiqPoker menu receives the user's full wallet. The game
reward trigger in `apps/web/src/db/poker.ts` runs on the first transition to
the final phase, including a final move driven by server ticks. New games
must explicitly register award rules there. The returned state's `prizes`
maps winning account IDs to credits. Every human winner earns 100 SiqCoin
once per win, including games with bots. Bots receive no coins.

Siqte pays for bearing off. SiqHokm pays each member of the winning team.
Siqopoly pays the declared winner even if the opponent forfeits.
In every SiqPoker mode, each hand with positive net profit counts, including
wins by folds. Refunds and break-even hands earn nothing. Only Master Poker
chip purchases can spend the shared balance. The server leaderboard ranks
members by lifetime earnings across all servers.

SiqPoker accepts menu actions `standings` and `exchange`. An exchange spends
integer coins for ten Master chips each and must include the current
`wallet.exchangeNo` as `sequence`. At a table, `gift` takes a human seat ID
as `to` and an `amount` of 10, 50, 100 or 500. Only free Master chips move,
even at a practice table. The table revision protects against replay and
the transfer commits with the game update. The last 20 wallet events are
private. None of these units can be redeemed for cash.
