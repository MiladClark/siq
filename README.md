# siq

Lightweight, private voice channels, screen sharing, and text chat for friends.
Built with Next.js (App Router), Tailwind CSS v4, Drizzle ORM (Neon or standard Postgres), Vercel Blob (with local upload fallback), and LiveKit.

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

## Mobile installation and voice

Serve the app over HTTPS with a reachable LiveKit WSS endpoint. Keep `/manifest.webmanifest`, `/sw.js`, `/offline.html` and `/icons/*` public. Preserve the original Host and X-Forwarded-Proto headers at the reverse proxy.

- **Android** — Open the site in Chrome and use **Install siqord** on the login page or above the profile in the navigation drawer. Confirm **Install**. A Chrome shortcut can coexist with an installed app. Check the app drawer and launch from there.
- **iPhone or iPad** — Open in Safari, choose **Share → Add to Home Screen** and enable **Open as Web App** if offered. Launch from the new icon.
- **Voice** — Allow the microphone and, where available, notifications. The mobile call bar works without notification permission. With two notification slots, **More** opens **Deafen** and **Disconnect**. Available controls depend on the browser and OS.
- **Background audio** — New mobile profiles default to standard WebRTC suppression. For an existing profile, try Standard noise suppression and 100% input and output gain to avoid optional Web Audio processing. A suspended or terminated page cannot keep a call alive. Notifications here require a live client. There is no server push for incoming calls while the app is closed.

Run `node --test apps/web/scripts/pwa.test.mjs` from the repository root. Set `SIQ_TEST_ORIGIN` to a running local production build (for example `http://localhost:3100`) to include the manifest discovery regression test.

Before a mobile release, verify on physical Android and iOS devices with a second participant. Check both audio directions after switching apps, locking the screen, changing networks and returning from a phone call. Repeat while muted and deafened. Confirm mute stays on, notification actions reach only the active call, and leaving clears its notification. Record OS and browser versions for failures.

## Deployment on Vercel

1. Import the GitHub repository or update the existing Vercel project before deploying this layout. Set **Root Directory** to `apps/web` and enable **Include source files outside of the Root Directory in the Build Step** so the workspace dependencies are available. Set **Install Command** to `npx --yes pnpm@11.24.0 install --frozen-lockfile` and **Build Command** to `pnpm run build`.
2. In your Vercel project **Storage** tab, add **Neon Postgres** (sets `DATABASE_URL`) and **Vercel Blob** (sets `BLOB_READ_WRITE_TOKEN`).
3. Add `AUTH_SECRET` (any random 32+ character string) and your LiveKit Cloud keys (`NEXT_PUBLIC_LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET`) in **Settings → Environment Variables**.
4. Run `pnpm db:push` once against your Neon database.

## Workspace layout

- `apps/web` contains the Next.js web app, API, and database code. From the repository root, use `pnpm dev` for local development and `pnpm build` for a production build. The root `.env.local` and `.local-uploads` paths still apply.
- `apps/desktop-native` contains the native Rust Windows desktop app (WASAPI + LiveKit Rust SDK + native DeepFilterNet 3 & RNNoise v0.2 + WGC screen capture) and Tauri v2 shell. Use `pnpm desktop:ui` to build the static interface, `pnpm desktop:dev` to run the app, or `pnpm desktop:build` to build the Windows portable executable and NSIS installer.
- `packages/shared` contains the interface, fonts, sounds, audio worklets, and shared API types. Each app resolves `@/lib/client-api` and `@/lib/voice-controls` to its own implementation.

The desktop app connects to `https://involved.ir` (the self-hosted Coolify server) by default. Set
`SIQ_API_ORIGIN` before building to use another HTTPS deployment with the workspace
and sign-in API in this repository.
