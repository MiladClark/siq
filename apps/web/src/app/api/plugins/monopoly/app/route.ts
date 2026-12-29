import { BOARD_TILES, GROUP_COLORS, MAX_PLAYERS, TURN_MS, AUCTION_MS } from "@siq/shared/lib/monopoly-engine";

export function GET() {
  const config = JSON.stringify({ TILES: BOARD_TILES, GROUP_COLORS, MAX_PLAYERS, TURN_MS, AUCTION_MS }).replaceAll("<", "\\u003c");
  return new Response(`<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>siqopoly</title>
<link rel="stylesheet" href="/activities/siqopoly/game.css">
</head>
<body>
<main id="root"></main>
<dialog id="sheet" aria-labelledby="sheet-title"></dialog>
<div id="toast" role="alert" hidden></div>
<script id="config" type="application/json">${config}</script>
<script src="/activities/siqopoly/dice.js"></script>
<script src="/activities/siqopoly/game.js"></script>
</body></html>`, {
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
      "Content-Security-Policy": "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self' https://*.public.blob.vercel-storage.com https://cdn.discordapp.com https://media.discordapp.net; frame-ancestors 'self' https://tauri.localhost; base-uri 'none'; form-action 'none'",
    },
  });
}
