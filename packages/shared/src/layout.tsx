import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import { SplashScreen } from "./components/ui/SplashScreen";
import { DEFAULT_APP_THEME } from "./lib/preferences";
import "./globals.css";

/* 100% Local Self-Hosted Fonts — Zero External API Requests */

/**
 * Milad — the single Persian/Arabic-script typeface for the whole app.
 * Scoped with unicode-range so it renders every Persian glyph (letters, Persian digits,
 * ZWNJ, punctuation) while Latin text keeps flowing through the selected English preset.
 */
const milad = localFont({
  src: [
    { path: "./fonts/Milad-Thin.woff2", weight: "100", style: "normal" },
    { path: "./fonts/Milad-Light.woff2", weight: "300", style: "normal" },
    { path: "./fonts/Milad-Regular.woff2", weight: "400", style: "normal" },
    { path: "./fonts/Milad-Medium.woff2", weight: "500", style: "normal" },
    { path: "./fonts/Milad-Bold.woff2", weight: "700", style: "normal" },
    { path: "./fonts/Milad-ExtraBold.woff2", weight: "800", style: "normal" },
    { path: "./fonts/Milad-Black.woff2", weight: "900", style: "normal" },
    { path: "./fonts/Milad-ExtraBlack.woff2", weight: "950", style: "normal" },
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

const geistSans = localFont({
  src: "./fonts/Geist-Variable.woff2",
  variable: "--font-geist-sans",
  weight: "100 900",
  display: "swap",
});

const geistMono = localFont({
  src: "./fonts/GeistMono-Variable.woff2",
  variable: "--font-geist-mono",
  weight: "100 900",
  display: "swap",
});

const ibmPlexSans = localFont({
  src: [
    { path: "./fonts/IBMPlexSans-400.woff2", weight: "400", style: "normal" },
    { path: "./fonts/IBMPlexSans-500.woff2", weight: "500", style: "normal" },
    { path: "./fonts/IBMPlexSans-600.woff2", weight: "600", style: "normal" },
    { path: "./fonts/IBMPlexSans-700.woff2", weight: "700", style: "normal" },
  ],
  variable: "--font-ibm-plex",
  display: "swap",
});

const manrope = localFont({
  src: "./fonts/Manrope-Variable.woff2",
  variable: "--font-manrope",
  weight: "200 800",
  display: "swap",
});

const rubik = localFont({
  src: "./fonts/Rubik-Latin-Variable.woff2",
  variable: "--font-rubik",
  weight: "300 900",
  display: "swap",
});

const ALL_FONT_VARS = [
  milad.variable,
  geistSans.variable,
  geistMono.variable,
  ibmPlexSans.variable,
  manrope.variable,
  rubik.variable,
].join(" ");

const APPEARANCE_BOOTSTRAP_SCRIPT = `
(function(){
  try {
    var raw = localStorage.getItem("siq_app_prefs_v1");
    if (!raw) return;
    var p = JSON.parse(raw);
    var r = document.documentElement;
    var mode = p && p.colorMode === "light" ? "light" : "dark";
    r.dataset.mode = mode;
    r.dataset.motion = p && p.reduceMotion === true ? "reduced" : "full";
    r.classList.toggle("dark", mode === "dark");
    r.classList.toggle("light", mode === "light");
    if (p && typeof p.fontPreset === "string") {
      r.dataset.font = p.fontPreset;
    }
    if (p && typeof p.theme === "string") {
      var legacyMap = { cyan: "teal", forest: "emerald", crimson: "rose", mocha: "amber", indigo: "cobalt", violet: "cobalt", slate: "cobalt" };
      r.dataset.theme = legacyMap[p.theme] || p.theme;
    }
    var parse = function(hx){
      if (typeof hx !== "string" || !/^#[0-9a-fA-F]{6}$/.test(hx)) return null;
      var h = hx.slice(1);
      return [parseInt(h.slice(0,2),16), parseInt(h.slice(2,4),16), parseInt(h.slice(4,6),16)];
    };
    var mix = function(a,b,w){
      var c = function(x,y){ return Math.round(x*(1-w)+y*w).toString(16).padStart(2,"0"); };
      return "#" + c(a[0],b[0]) + c(a[1],b[1]) + c(a[2],b[2]);
    };
    var lum = function(rgb){
      var f = function(v){ var c=v/255; return c<=0.03928 ? c/12.92 : Math.pow((c+0.055)/1.055,2.4); };
      return 0.2126*f(rgb[0]) + 0.7152*f(rgb[1]) + 0.0722*f(rgb[2]);
    };
    var aRgb = parse(p && p.customAccentHex);
    var bRgb = parse(p && p.customBgHex);
    var st = Math.max(0, Math.min(100, typeof p.surfaceTintStrength === "number" ? p.surfaceTintStrength : 55)) / 100;
    if (aRgb) {
      r.style.setProperty("--color-emerald-200", mix(aRgb,[255,255,255],0.62));
      r.style.setProperty("--color-emerald-300", mix(aRgb,[255,255,255],0.42));
      r.style.setProperty("--color-emerald-400", mix(aRgb,[255,255,255],0.22));
      r.style.setProperty("--color-emerald-500", p.customAccentHex);
      r.style.setProperty("--color-emerald-600", mix(aRgb,[0,0,0],0.18));
      r.style.setProperty("--siq-accent-rgb", aRgb[0] + " " + aRgb[1] + " " + aRgb[2]);
      r.style.setProperty("--siq-accent-fg", lum(aRgb) > 0.42 ? "#09090b" : "#ffffff");
    }
    if (bRgb) {
      if (mode === "light") {
        var lb = lum(bRgb) < 0.45 ? [Math.round(246*(1-0.16*st)+bRgb[0]*0.16*st), Math.round(248*(1-0.16*st)+bRgb[1]*0.16*st), Math.round(251*(1-0.16*st)+bRgb[2]*0.16*st)] : bRgb;
        r.style.setProperty("--siq-frame", mix(lb,[15,23,42],0.06));
        r.style.setProperty("--siq-sidebar", mix(lb,[15,23,42],0.025));
        r.style.setProperty("--siq-content", mix(lb,[255,255,255],0.55));
        r.style.setProperty("--siq-raised", mix(lb,[255,255,255],0.85));
        r.style.setProperty("--siq-sunken", mix(lb,[15,23,42],0.09));
      } else {
        var db = lum(bRgb) > 0.12 ? [Math.round(13*(1-0.24*st)+bRgb[0]*0.24*st), Math.round(14*(1-0.24*st)+bRgb[1]*0.24*st), Math.round(18*(1-0.24*st)+bRgb[2]*0.24*st)] : bRgb;
        r.style.setProperty("--siq-frame", mix(db,[0,0,0],0.28));
        r.style.setProperty("--siq-sidebar", mix(db,[255,255,255],0.02));
        r.style.setProperty("--siq-content", mix(db,[255,255,255],0.055));
        r.style.setProperty("--siq-raised", mix(db,[255,255,255],0.105));
        r.style.setProperty("--siq-sunken", mix(db,[0,0,0],0.18));
      }
    } else if (aRgb) {
      if (mode === "light") {
        r.style.setProperty("--siq-frame", mix([236,239,244],aRgb,0.18*st));
        r.style.setProperty("--siq-sidebar", mix([244,246,250],aRgb,0.12*st));
        r.style.setProperty("--siq-content", mix([252,253,255],aRgb,0.05*st));
        r.style.setProperty("--siq-raised", mix([255,255,255],aRgb,0.02*st));
        r.style.setProperty("--siq-sunken", mix([230,234,241],aRgb,0.15*st));
      } else {
        r.style.setProperty("--siq-frame", mix([9,10,13],aRgb,0.11*st));
        r.style.setProperty("--siq-sidebar", mix([15,16,21],aRgb,0.13*st));
        r.style.setProperty("--siq-content", mix([19,21,26],aRgb,0.13*st));
        r.style.setProperty("--siq-raised", mix([26,28,35],aRgb,0.16*st));
        r.style.setProperty("--siq-sunken", mix([11,12,16],aRgb,0.11*st));
      }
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
      data-font="geist"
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
