# siq

Private voice channels, screen sharing, text chat and multiplayer games for friends.
Built with Next.js (App Router), Tailwind CSS v4, Drizzle ORM (Neon or standard Postgres), Vercel Blob (with local upload fallback), and LiveKit.

## Play with friends

On a server running SiqGames, open **Plugins**, find **SiqGames** and select **Install**. Select **Play** to choose a game.

- **Host a table** — Select **Create table** and invite friends from your server to join. You can also practice with bots.
- **Join a friend** — Choose the same game and select their open table. You can play without joining a voice channel and switch channels without losing your seat.

![SiqGames showing the four game cards in the English interface](docs/siqgames.png)

| Game | Players | How to play |
| --- | --- | --- |
| Siqopoly | 2–8 | Buy cities, build hotels and negotiate trades. |
| Siqte | 2 | Play backgammon with a friend or a bot. |
| SiqHokm | 4 | Pick trumps and win tricks with your partner. |
| SiqPoker | 2–6 | Choose Hold’em, Omaha, Turbo or Master Poker. |

Every winning player earns **100 SiqCoin**, including both teammates in SiqHokm. A poker hand counts as a win when you make a net profit. Your balance follows you across servers. You can spend it on virtual Master Poker chips at 10 chips per coin. Neither coins nor chips have cash value.

Each game supports four tables per server. Only the selected game runs. Choose **All games** to return to the selector or **Exit game** to close it. The table closes when the last human player leaves.

For self-hosting, see [how the server delivers games and manages seats](docs/channel-games.md).

## Quick Start (Local Development with Docker)

1. **Install dependencies**
   ```bash
   pnpm install
   ```

2. **Start local Postgres and LiveKit**
   ```bash
   docker compose up -d postgres livekit
   ```

3. **Configure environment variables**
   Copy `.env.example` to `.env.local` (the defaults work directly with the local Docker stack):
   ```bash
   cp .env.example .env.local
   ```

4. **Push the Postgres schema**
   ```bash
   pnpm db:push
   ```

5. **Run the dev server**
   ```bash
   pnpm dev
   ```
   Open [http://localhost:3100](http://localhost:3100). The first account you register becomes the workspace admin and automatically creates starter channels (`#general`, `#clips`, `Lounge`, `Gaming`).

## Android APK

The Android client bundles the shared UI, fonts, sounds and LiveKit JS client in the APK. The WebView serves those files locally at the existing installed-client origin `https://tauri.localhost`. The server receives the same authenticated API requests as the Windows client. Keep Android System WebView up to date. Android 8 or newer is required.

Run `pnpm install`, then `pnpm android:build` from the root with JDK 17, Android SDK Platform 36 and Build Tools 36.0.0. Set `JAVA_HOME` and `ANDROID_HOME` to the JDK and SDK directories. The build uses SDK command-line tools directly. Override `SIQ_API_ORIGIN` to target a different HTTPS server. The default is `https://involved.ir`.

The installable test build is `release/android/siqord-debug.apk`. Its local test key lives in `build/android-tools/debug.keystore`. To sign a distribution build, set `SIQ_ANDROID_KEYSTORE`, `SIQ_ANDROID_ALIAS`, `SIQ_ANDROID_STORE_PASS` and `SIQ_ANDROID_KEY_PASS` in the build environment. Protect the key and use it for future updates. Increase the manifest version code for releases. Switching signing keys requires uninstalling the previous build, which clears its local data.

- Sign in with a password or use Google in the external browser. The existing website may label the return button **Open desktop app**. Remembered sessions are encrypted with an Android Keystore key.
- An active call uses a foreground service with mute, deafen and leave actions. Grant microphone and notification permissions when prompted. Leaving or removing the task ends the active call.
- For incoming calls after dismissing the app, sign in with **Remember me** and turn on **Settings → Notifications & Audio → Calls when closed**. This optional service checks the voice occupancy API every six seconds while the activity is hidden. The notification can answer with the microphone or decline. The service uses extra battery and data. Doze, network outages or process termination can delay or prevent alerts. Reopen the app after a reboot or force stop. Message notifications still depend on a live client.
- **Share screen** opens Android's capture consent prompt. Capture runs at up to 15 fps with a 1280-pixel long edge. It includes the selected picture and leaves microphone controls independent. Device playback audio is excluded. End capture in the app or from the sharing notification.

Before distribution, test a two-person call on physical devices. Check lock and unlock, a network switch, Bluetooth, mute and deafen persistence, Android's stop-sharing control, declining an incoming call after swiping away the task, and signing out. Confirm that stopping a share or call clears its corresponding foreground notification.

## Mobile web installation and voice

Serve the app over HTTPS with a reachable LiveKit WSS endpoint. Keep `/manifest.webmanifest`, `/sw.js`, `/offline.html` and `/icons/*` public. Preserve the original Host and X-Forwarded-Proto headers at the reverse proxy.

- **Android** — Choose **Download APK** on the login page or above the profile in the navigation drawer. The installed PWA uses the same [Android 0.1.1 test APK](https://involved.ir/downloads/siqord.apk). The web build verifies and mirrors the file. For future APKs, update the release source and SHA-256 in `apps/web/src/lib/android-release.mjs` and redeploy the site.
- **iPhone or iPad** — Open in Safari, choose **Share → Add to Home Screen** and enable **Open as Web App** if offered. Launch from the new icon.
- **Voice** — Allow the microphone and, where available, notifications. The mobile call bar works without notification permission. With two notification slots, **More** opens **Deafen** and **Disconnect**. Available controls depend on the browser and OS.
- **Background audio** — New mobile profiles default to standard WebRTC suppression. For an existing profile, try Standard noise suppression and 100% input and output gain to avoid optional Web Audio processing. A suspended or terminated page cannot keep a call alive. Notifications here require a live client. There is no server push for incoming calls while the app is closed.

Run `node --test apps/web/scripts/pwa.test.mjs` from the repository root. Set `SIQ_TEST_ORIGIN` to a running local production build (for example `http://localhost:3100`) to include the manifest discovery regression test.

Before a mobile release, verify on physical Android and iOS devices with a second participant. Check both audio directions after switching apps, locking the screen, changing networks and returning from a phone call. Repeat while muted and deafened. Confirm mute stays on, notification actions reach only the active call, and leaving clears its notification. Record OS and browser versions for failures.

## Google sign-in (web, installed PWA and Windows)

Create a **Web application** OAuth client in [Google Cloud](https://console.cloud.google.com/auth/clients) for siqord. Configure the consent screen for the intended users. During testing, add their Google accounts as test users.

Register the exact callback URI for each environment. The default Coolify host uses `https://involved.ir/api/auth/callback/google`. For local development use `http://localhost:3100/api/auth/callback/google`.

Set these server-side runtime variables in Coolify or the root `.env.local` and restart the app.

- `AUTH_URL` is the public site origin, e.g. `https://involved.ir`. The browser must use the same origin.
- `AUTH_GOOGLE_ID` and `AUTH_GOOGLE_SECRET` come from the web client. Keep the secret out of frontend variables.
- Keep the existing `AUTH_SECRET` for SIQ sessions. The Google flow also uses it to sign a short-lived cookie.

Create the initial administrator with a password. Google sign-in stays hidden until the database and credentials are ready. New Google users receive a member account and can optionally set a password in **My Account → Password & Security** on the website within ten minutes of Google sign-in. Matching an existing email requires the original password once. Later Google sign-ins use the Google subject ID. Invite links resume after sign-in.

Windows opens the SIQ website in the default browser. Sign in if needed, check the displayed username and choose **Open desktop app**. Windows 0.8.9+ registers the `siqord-login` URL handler for the current user when sign-in starts. The return link supplies a single-use ticket and only the original app holds the matching verifier. The request expires after five minutes. Older 0.8.8 clients can still enter their code. Only the website uses Google OAuth. The desktop build's `SIQ_API_ORIGIN` and the website's `AUTH_URL` must point at the same HTTPS origin.

SIQ normally checks Google's signature against the published keys. If the key endpoint specifically returns HTTP 403, SIQ accepts only the ID token delivered directly by Google's authenticated HTTPS token endpoint, following [OpenID Connect Core §3.1.3.7](https://openid.net/specs/openid-connect-core-1_0.html#IDTokenValidation). Invalid signatures and browser-supplied tokens cannot use this path.

## Deployment on Vercel

1. Import the GitHub repository or update the existing Vercel project before deploying this layout. Set **Root Directory** to `apps/web` and enable **Include source files outside of the Root Directory in the Build Step** so the workspace dependencies are available. Set **Install Command** to `npx --yes pnpm@11.24.0 install --frozen-lockfile` and **Build Command** to `pnpm run build`.
2. In your Vercel project **Storage** tab, add **Neon Postgres** (sets `DATABASE_URL`) and **Vercel Blob** (sets `BLOB_READ_WRITE_TOKEN`).
3. Add `AUTH_SECRET` (any random 32+ character string) and your LiveKit Cloud keys (`NEXT_PUBLIC_LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET`) in **Settings → Environment Variables**.
4. Run `pnpm db:push` once against your Neon database.

## Workspace layout

- `apps/web` contains the Next.js web app, API, and database code. From the repository root, use `pnpm dev` for local development and `pnpm build` for a production build. The root `.env.local` and `.local-uploads` paths still apply.
- `apps/android` contains the Android activity, call and screen capture services, session storage and APK build. The Android export of the installed UI goes to `apps/desktop-native/build/android-ui`.
- `apps/desktop-native` contains the native Rust Windows desktop app (WASAPI + LiveKit Rust SDK + native DeepFilterNet 3 & RNNoise v0.2 + WGC screen capture) and Tauri v2 shell. Use `pnpm desktop:ui` to build the static interface, `pnpm desktop:dev` to run the app, or `pnpm desktop:build` to build the Windows NSIS installer. The website pins Stable to the v0.9.1 setup. Beta and the header download follow the newest published Windows setup, starting at v1.0.0.
- `packages/shared` contains the interface, fonts, sounds, audio worklets, and shared API types. Each app resolves `@/lib/client-api` and `@/lib/voice-controls` to its own implementation.

The desktop app connects to `https://involved.ir` (the self-hosted Coolify server) by default. Set
`SIQ_API_ORIGIN` before building to use another HTTPS deployment with the workspace
and sign-in API in this repository.
