export function GET() {
  return new Response(`<!doctype html>
<html lang="fa" dir="rtl" class="dark">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Siqte</title>
<link rel="stylesheet" href="/activities/siqammon/dist/game.css">
<link rel="stylesheet" href="/activities/siqammon/game.css">
</head>
<body>
<main id="root"></main>
<script src="/activities/siqammon/dist/dice.js"></script>
<script src="/activities/siqammon/dist/game.js"></script>
</body></html>`, {
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
      "Content-Security-Policy": "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self' https://*.public.blob.vercel-storage.com https://cdn.discordapp.com https://media.discordapp.net; frame-ancestors 'self' https://tauri.localhost; base-uri 'none'; form-action 'none'",
    },
  });
}
