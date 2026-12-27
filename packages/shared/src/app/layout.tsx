import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import { SplashScreen } from "../components/ui/SplashScreen";
import { DEFAULT_APP_THEME } from "../lib/preferences";
import "../globals.css";
import "../studio.css";

/* 100% Local Self-Hosted Fonts — Zero External API Requests */

/**
 * Milad — the single Persian/Arabic-script typeface for the whole app.
 * Scoped with unicode-range so it renders every Persian glyph (letters, Persian digits,
 * ZWNJ, punctuation) while Latin text keeps flowing through the selected English preset.
 */
const milad = localFont({
  src: [
    { path: "../fonts/Milad-Regular.woff2", weight: "400", style: "normal" },
    { path: "../fonts/Milad-Bold.woff2", weight: "700", style: "normal" },
  ],
  variable: "--font-milad",
  display: "swap",
  adjustFontFallback: false,
  declarations: [
    {
      prop: "unicode-range",
      value:
        "U+0600-06FF, U+0750-077F, U+08A0-08FF, U+200C-200F, U+2066-2069, U+FB50-FDFF, U+FE70-FEFF",
    },
  ],
});

const manrope = localFont({
  src: "../fonts/Manrope-Variable.woff2",
  variable: "--font-manrope",
  weight: "200 800",
  display: "swap",
});

const ALL_FONT_VARS = [milad.variable, manrope.variable].join(" ");

const APPEARANCE_BOOTSTRAP_SCRIPT = `
(function(){
  try {
    var p = {};
    try { p = JSON.parse(localStorage.getItem("siq_app_prefs_v1")) || {}; } catch {}
    var r = document.documentElement;
    var mode = p.colorMode === "light" || p.colorMode === "dark" ? p.colorMode :
      window.matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark";
    r.dataset.mode = mode;
    r.dataset.motion = p && p.reduceMotion === true ? "reduced" : "full";
    r.classList.toggle("dark", mode === "dark");
    r.classList.toggle("light", mode === "light");
    if (p && typeof p.theme === "string") {
      var legacyMap = {
        emerald: "forest",
        cyan: "ocean",
        teal: "ocean",
        rose: "crimson",
        mocha: "sunset",
        amber: "sunset",
        coral: "sunset",
        silver: "onyx",
        indigo: "chroma",
        violet: "chroma",
        slate: "raincloud"
      };
      r.dataset.theme = legacyMap[p.theme] || p.theme;
    }
  } catch (e) {}
})();
`;

export const metadata: Metadata = {
  title: "siqord",
  description: "Lightweight, private voice channels, screen sharing, and chat for friends.",
  applicationName: "siqord",
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: "siqord",
  },
  icons: {
    icon: [
      { url: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { url: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
    apple: [{ url: "/icons/apple-touch-icon.png", sizes: "180x180", type: "image/png" }],
  },
};

export const viewport: Viewport = {
  themeColor: "#09090b",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  interactiveWidget: "resizes-content",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      data-mode="dark"
      data-theme={DEFAULT_APP_THEME}
      suppressHydrationWarning
      className={`${ALL_FONT_VARS} dark`}
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: APPEARANCE_BOOTSTRAP_SCRIPT }} />
        {/* Android uses the APK download even when Chrome offers web installation. */}
        <script dangerouslySetInnerHTML={{ __html: `
          window.addEventListener("beforeinstallprompt", function (event) {
            if (/Android/i.test(navigator.userAgent)) event.preventDefault();
          });
        ` }} />
      </head>
      <body className="flex min-h-[100dvh] flex-col bg-[var(--siq-frame)] text-zinc-100 antialiased">
        <SplashScreen />
        {children}
      </body>
    </html>
  );
}
