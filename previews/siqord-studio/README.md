# Siqord Studio

Studio is an isolated preview of the Siqord redesign. Its browser entry point is
`Studio.jsx`. The build reads the shared workspace and API sources from this
checkout. Web, Windows and the preview use the same workspace components and
`packages/shared/src/studio.css`. The preview adds sample account artwork,
local test data and a loopback media transport. Production clients do not import
the preview. For an existing profile choose **Settings → Appearance → Siqord Studio**
to see the orange palette. The previous workspace is available at Git revision
`2250688` and the isolated preview at `a0585cc`.

## Run locally

Use Node.js 24, the pnpm version pinned at the repository root and PostgreSQL 17
for Windows. If PostgreSQL is installed elsewhere, set `STUDIO_PG_BIN` to the
directory containing `pg_ctl.exe` and `initdb.exe`.

Run these commands from the repository root in PowerShell.

```powershell
pnpm install --frozen-lockfile
Set-Location previews/siqord-studio
node compile.mjs
node serve.mjs
```

Open [Studio](http://127.0.0.1:4178/). The first visit signs in to the local
sample account. Keep this development service on loopback. It creates a private
PostgreSQL cluster on port 55487. Local database files, the generated password
and test uploads stay in the ignored repository directory `build/siqord-studio`
so previous preview data remains available. Stop the browser and desktop
services before using `node database.mjs --stop` to stop that cluster.

Rebuild with `node compile.mjs --ui` after frontend changes. For API changes
run `node compile.mjs --api` and restart the service. Compiled output is local
to this preview's ignored `build/` directory.

## Windows preview

After installing the repository dependencies, run the following from the
repository root. The build uses the Tauri CLI from the desktop workspace,
Rust for Windows MSVC, Visual Studio C++ Build Tools, WebView2 and NSIS.

```powershell
Set-Location previews/siqord-studio/desktop
npm run build
```

The installer is under `src-tauri/target/release/bundle/nsis/`. The desktop
preview has a separate application ID, starts a local service on port 4189
and shares the Studio test database. It expects this checkout at its build
location, Node at `C:\Program Files\nodejs\node.exe` and local PostgreSQL.
Build it again after relocating the checkout. It is intended for local review.

See [PARITY.md](PARITY.md) for what uses production source code and which
media streams, users and services are simulated.
