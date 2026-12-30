<a name="top"></a>
<p align="center">
  <strong>English</strong> · <a href="README.fa.md" lang="fa">فارسی</a>
</p>

# ![Siqord](docs/siqord.svg)

<p align="center">
  <strong>A private server for your friends, from the first voice call to the last hand of Hokm.</strong><br>
  Chat, share a screen and queue music together. Available on the web, Windows and Android.
</p>

<p align="center">
  <a href="https://involved.ir/login?lang=en"><strong>Open Siqord</strong></a> ·
  <a href="https://involved.ir/?lang=en#downloads">Downloads</a> ·
  <a href="#quick-start">Quick start</a> ·
  <a href="#game-night">Games</a> ·
  <a href="#deployment">Self-hosting</a> ·
  <a href="#development">Development</a>
</p>

![The Night Shift demo server with chat in general, three friends in Lounge and the member list](docs/workspace.png)

**Start a server** and use **Invite people** to share a link. Set up roles, restrict channels, pin messages or send a friend a direct message. In a voice channel, choose **Join voice** to talk or share your screen.

**Open Plugins** to add [SiqGames](#game-night) or listen together with **Siqotify**. The music widget needs a configured catalog service. On Windows, you can also show game activity or let a friend control a shared screen with your permission.

## Quick start

Run the web app on your machine. Docker runs PostgreSQL 17 and LiveKit. Use **Node.js 24**, **pnpm 11.24.0** (pinned in [package.json](package.json)) and **Docker Compose v2**. Run commands from the repository root.

```sh
git clone https://github.com/MiladClark/siq.git
cd siq
pnpm install --frozen-lockfile
docker compose up -d postgres livekit
```

If you don't have a root `.env.local`, copy [`.env.example`](.env.example) with `cp .env.example .env.local` or use `Copy-Item .env.example .env.local` in PowerShell. Generate a secret and paste the output into `AUTH_SECRET` in the new file.

```sh
node -p "require('node:crypto').randomBytes(32).toString('hex')"
```

Check that `DATABASE_URL` points to your **local development database** on port `5439` before applying the schema. Wait for `postgres` to report `healthy` in `docker compose ps`.

```sh
pnpm db:push
pnpm dev
```

1. Open [localhost:3100/login](http://localhost:3100/login?lang=en) and register with a password. **The first account becomes the administrator.** It gets a server with `#general`, `#clips`, `Lounge` and `Gaming`.
2. Select **Invite people** next to the server name. Open the link in a private browser window and register a second account. Accounts created without an invite start with an empty server list.
3. Send a message in `#general`, then join `Lounge` from both windows. Allow microphone access and mute one window to avoid feedback.

Stop the dev server with **Ctrl+C**. Run `docker compose stop postgres livekit` to stop the services and keep the database.

## Game night

Open **Plugins → SiqGames → Install → Play** on a server that offers games. Choose a game and select **Create table**, or open the same game as a friend and pick their table. You can practice with bots.

<p align="center">
  <img src="docs/siqgames.png" width="640" alt="SiqGames menu with Poker, Siqopoly, Hokm and backgammon">
</p>

| Game | Players | At the table |
| --- | :---: | --- |
| SiqPoker | 2–6 | Play Hold’em, Omaha, Turbo or Master Poker. |
| Siqopoly | 2–8 | Buy cities, build hotels and negotiate trades. |
| SiqHokm | 4 | Choose trumps and win seven tricks with your partner. |
| Siqte | 2 | Play backgammon against a friend or the server bot. |

Each game has four tables per server. Voice is optional. Switching channels on the same server keeps your seat. **All games** returns to the selector and **Exit game** closes the plugin. Both release your seat. The last human leaving closes the table.

Each human winner earns **100 SiqCoin**, including both winning Hokm partners. In poker, a hand counts when you finish with a net profit. Your balance follows you across servers. One coin buys ten virtual Master Poker chips. Neither has cash value.

See [game rules, seat management and the plugin protocol](docs/channel-games.md) to run or extend the games.

## Clients

| Platform | Get started |
| --- | --- |
| Web | [Open the app](https://involved.ir/login?lang=en). On iPhone or iPad, use **Share → Add to Home Screen** in Safari and enable **Open as Web App** if offered. |
| Windows | Choose [Stable or Beta](https://involved.ir/?lang=en#downloads). Stable is pinned to the pre-plugin 0.9.1 installer. Choose Beta for plugins. [Release history](https://github.com/MiladClark/siq/releases) |
| Android 8+ | Install the [test APK](https://involved.ir/downloads/siqord.apk). Keep Android System WebView updated and grant microphone and notification permissions when prompted. |

<details>
<summary><strong>Mobile calls, screen sharing and background limits</strong></summary>

- **Android app.** An active call uses a foreground service with mute, deafen and leave controls. Removing the task ends the call. For incoming alerts while the app is hidden, sign in with **Remember me** and enable **Settings → Notifications & Audio → Calls when closed**. The service checks every six seconds, uses extra battery and data, and can be delayed by Doze or network loss. Reopen after a reboot or force stop. Message alerts still need a live client.
- **Android screen sharing.** Approve the capture prompt. The app shares the picture at up to 15 fps with a 1280-pixel long edge. Device playback audio is excluded. The microphone stays independent. Stop in the app or from the sharing notification.
- **Mobile web.** A suspended or closed page cannot guarantee a call or incoming alerts. The call bar works without notifications. On devices with two action slots, **More** exposes **Deafen** and **Disconnect**. If audio drops in the background, try Standard noise suppression and 100% input and output gain.
- **Before release.** Test with two people on physical devices. Check Bluetooth, screen lock, network changes, interruptions, mute and deafen, answering and declining calls, stopping a share and signing out. Verify notification actions affect only the active call and disappear on exit.

</details>

<details>
<summary><strong>Build the Windows installer or Android APK</strong></summary>

Both clients bundle the shared interface and default to `https://involved.ir`. To use your own server, set `SIQ_API_ORIGIN` **before building** to its HTTPS origin without a path. Match the server's `AUTH_URL`. Run `pnpm install --frozen-lockfile` first.

**Windows** uses Tauri 2, Rust (MSVC), WebView2 and Visual Studio C++ Build Tools. Fetch the DeepFilterNet and RNNoise assets on a fresh checkout.

```sh
node apps/desktop-native/scripts/fetch-ai-models.mjs
pnpm desktop:dev
```

Use `pnpm desktop:ui` for the static interface alone or `pnpm desktop:build` for the NSIS installer. See the [release workflow](.github/workflows/release.yml) for staging and version checks.

**Android** requires JDK 17, Android SDK Platform 36 and Build Tools 36.0.0. Set `JAVA_HOME` and `ANDROID_HOME`, then run `pnpm android:build`. The [build script](apps/android/build.mjs) writes `release/android/siqord-debug.apk` and keeps the test key in `build/android-tools/debug.keystore`.

For distribution, set `SIQ_ANDROID_KEYSTORE`, `SIQ_ANDROID_ALIAS`, `SIQ_ANDROID_STORE_PASS` and `SIQ_ANDROID_KEY_PASS`. Back up the signing key and increment the [manifest version code](apps/android/AndroidManifest.xml). Changing keys requires uninstalling the old build and clears its local data. Update the source and SHA-256 in [android-release.mjs](apps/web/src/lib/android-release.mjs) before redeploying the download mirror.

</details>

## Configuration

The web scripts load `.env.local` from the repository root. Start with [the example file](.env.example). Keep secrets on the server and restart after changes.

| Settings | What they control |
| --- | --- |
| `DATABASE_URL` | PostgreSQL or Neon. The local Compose database is `postgresql://siq:siq@localhost:5439/siq`. |
| `AUTH_SECRET` · `AUTH_URL` | Session signing secret and public site origin. Use a unique random secret of at least 32 characters. Keep it stable across deployments. |
| `NEXT_PUBLIC_LIVEKIT_URL` | Client WebSocket endpoint. Use `ws://localhost:7880` locally and a reachable `wss://` origin in production. |
| `LIVEKIT_API_KEY` · `LIVEKIT_API_SECRET` | Server credentials for the same LiveKit instance. `LIVEKIT_HTTP_URL` optionally overrides the internal HTTP endpoint. |
| `BLOB_READ_WRITE_TOKEN` · `LOCAL_STORAGE` | Development falls back to `.local-uploads/` without a Blob token. In production use Vercel Blob or set `LOCAL_STORAGE=true` with persistent storage. |
| `AUTH_GOOGLE_ID` · `AUTH_GOOGLE_SECRET` | Optional Google web client credentials. |
| `SIQOTIFY_URL` · `SIQOTIFY_API_KEY` | Optional external music catalog and playlist service. Leave both empty to run without it. |

<details>
<summary><strong>Enable Google sign-in</strong></summary>

1. Create the administrator with a password. Create a **Web application** client in [Google Cloud](https://console.cloud.google.com/auth/clients), configure consent and add test users where needed.
2. Register the exact callback for each origin, such as `http://localhost:3100/api/auth/callback/google` or `https://involved.ir/api/auth/callback/google`.
3. Set `AUTH_URL` to the origin users open, add both Google credentials, retain `AUTH_SECRET` and restart. The sign-in button needs a configured database and credentials.

A matching existing email requires the original password once. New Google accounts are members. They can set a password under **My Account → Password & Security** on the website within ten minutes of signing in. Invite links resume after sign-in.

Installed clients open the website in the browser. Verify the username and choose **Open desktop app** (also shown on Android). Windows uses a single-use return ticket bound to the requesting app. It expires after five minutes. See [Google token handling](apps/web/src/lib/google-auth.ts) and [its tests](apps/web/scripts/google-auth.test.mjs) for validation and the key endpoint's HTTP 403 fallback.

</details>

## Deployment

Use HTTPS for the app and WSS for LiveKit. Set `NEXT_PUBLIC_LIVEKIT_URL` at build time and runtime. Keep the local Compose development credentials off public servers. Create the first admin before opening registration to others.

<details>
<summary><strong>Coolify with PostgreSQL and LiveKit</strong></summary>

Use this file in Coolify. Standard Docker Compose rejects the `exclude_from_hc` field on the `migrate` service. For local development, use the default [docker-compose.yml](docker-compose.yml).

1. Deploy [docker-compose.coolify.yml](docker-compose.coolify.yml) from the repository root. Set `POSTGRES_PASSWORD`, `AUTH_SECRET`, `AUTH_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET`, `NEXT_PUBLIC_LIVEKIT_URL` and the server's public IPv4 in `LIVEKIT_NODE_IP`.
2. Route the app domain to port `3100` and the LiveKit domain to `7880`. Allow WebRTC traffic on `7881/tcp` and `7882/udp`.
3. Check the `migrate` job and the app's `/login` health check. The job bootstraps an empty database and skips it once `public.users` exists. Back up both `postgres-data` and `uploads`.

</details>

<details>
<summary><strong>Vercel with Neon, Blob and LiveKit Cloud</strong></summary>

1. Set the project root to `apps/web` and include source files outside that directory. Use `npx --yes pnpm@11.24.0 install --frozen-lockfile` to install and `pnpm run build` to build.
2. Connect Neon and Vercel Blob. Verify `DATABASE_URL` and `BLOB_READ_WRITE_TOKEN`, then configure the auth and LiveKit variables above.
3. From the repository root, verify the target database and run `pnpm db:push` against the new Neon database. Review any proposed changes before applying them to an existing database.

</details>

For the PWA, keep `/manifest.webmanifest`, `/sw.js`, `/offline.html` and `/icons/*` public. Forward `Host` and `X-Forwarded-Proto` through the reverse proxy. Check sign-in, an upload and a two-person call from different networks.

## Development

| Location | Contents |
| --- | --- |
| [apps/web](apps/web) | Next.js App Router, API routes, Drizzle schema, LiveKit tokens and game logic |
| [packages/shared](packages/shared) | React components, Tailwind CSS, types, fonts, sounds and audio worklets |
| [apps/desktop-native](apps/desktop-native) | Windows shell, WASAPI audio, native LiveKit and Windows Graphics Capture |
| [apps/android](apps/android) | WebView host, session storage, call and screen capture services |
| [tests](tests) · [web scripts](apps/web/scripts) | Game rules, permissions, media, sign-in, downloads and PWA checks |
| [Studio preview](previews/siqord-studio/README.md) | Separate local demo with sample accounts and simulated media |

```sh
pnpm lint
pnpm typecheck
node --test "tests/*.test.mjs" "apps/web/scripts/*.test.mjs"
```

Use `SIQ_TEST_DATABASE_URL` with a separate local PostgreSQL test database for the poker wallet test. Set `SIQ_TEST_ORIGIN` to a running production build for the APK and manifest checks. Build and serve the web app with `pnpm build` followed by `pnpm start`. For database work, `pnpm db:studio` opens Drizzle Studio and `pnpm db:generate` generates migrations.

### Troubleshooting

| Symptom | Check |
| --- | --- |
| Database connection refused | Run `docker compose ps` and `docker compose logs postgres`. The host uses `localhost:5439`. Containers use `postgres:5432`. |
| Chat works but voice fails | Check microphone access, the public LiveKit URL, matching API keys and the media ports. On a phone, `localhost` means the phone itself. |
| First startup takes a while | The web scripts build game assets and the preview, then check GitHub for Windows and Android downloads before starting Next.js. |
| Poker opens but cannot save | The first request needs database permissions to create a table, function and trigger. See [wallet setup](docs/channel-games.md#siqpoker). |

[Back to top](#top) · [راهنمای فارسی](README.fa.md)
