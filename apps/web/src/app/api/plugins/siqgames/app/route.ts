import { GET as siqopoly } from "../../monopoly/app/route";
import { GET as siqte } from "../../siqammon/app/route";
import { GET as siqhokm } from "../../siqhokm/app/route";
import { GET as siqpoker } from "../../siqpoker/app/route";

// Only trusted, static entry documents go into the launcher. Scripts and
// styles are requested by the browser only when their frame is mounted.
const titles = [
  { id:"siqpoker", art:"siqpoker", name:"SiqPoker", fa:"پوکر", en:"Poker", players:"2–6", entry:siqpoker },
  { id:"monopoly", art:"siqopoly", name:"Siqopoly", fa:"سیکوپولی", en:"Property trading", players:"2–8", entry:siqopoly },
  { id:"siqhokm", art:"siqhokm", name:"SiqHokm", fa:"حکم", en:"Team Hokm", players:"4", entry:siqhokm },
  { id:"siqammon", art:"siqte", name:"Siqte", fa:"سیکته نرد", en:"Backgammon", players:"2", entry:siqte },
];

export async function GET() {
  const documents = await Promise.all(titles.map(async ({entry,...info}) => ({
    ...info, html: await entry().text(),
  })));
  return new Response(`<!doctype html>
<html lang="fa" dir="rtl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>SiqGames</title>
<link rel="stylesheet" href="/activities/siqgames/hub.css">
</head>
<body>
<main hidden>
  <header>
    <div class="identity"><h1 dir="ltr">Siq<span>Games</span></h1><bdi id="server"></bdi></div>
    <div class="tools">
      <span class="balance" dir="ltr"><i aria-hidden="true">S</i><b id="coins"></b> SiqCoin</span>
      <button id="language"><span aria-hidden="true"></span></button>
      <button id="expand"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9V4h5m6 0h5v5m0 6v5h-5m-6 0H4v-5"/></svg></button>
      <button id="exit"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M6 18 18 6"/></svg></button>
    </div>
  </header>
  <p id="error" role="alert" hidden></p>
  <section id="games"></section>
</main>
<div id="loading" hidden><span role="status"></span><button id="cancel"></button></div>
<template id="card">
  <button class="game">
    <span class="art"><img alt="" draggable="false" width="180" height="150"></span>
    <span class="title" dir="ltr"></span>
    <span class="meta"></span>
    <span class="foot"><span class="play"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 4v16l12-8z"/></svg><span></span></span><span class="tables"></span></span>
  </button>
</template>
<script id="entries" type="application/json">${JSON.stringify(documents).replaceAll("<","\\u003c")}</script>
<script src="/activities/siqgames/hub.js"></script>
</body></html>`, {headers:{
    "Content-Type":"text/html; charset=utf-8",
    "Cache-Control":"no-store",
    "Content-Security-Policy":"default-src 'none'; frame-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self' https://*.public.blob.vercel-storage.com https://cdn.discordapp.com https://media.discordapp.net; frame-ancestors 'self' https://tauri.localhost; base-uri 'none'; form-action 'none'",
  }});
}
