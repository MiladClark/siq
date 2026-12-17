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
    var parse = function(hx){
      if (typeof hx !== "string" || !/^#[0-9a-fA-F]{6}$/.test(hx)) return null;
      var h = hx.slice(1);
      return [parseInt(h.slice(0,2),16), parseInt(h.slice(2,4),16), parseInt(h.slice(4,6),16)];
    };
    var mix = function(a,b,w){
      w = Math.max(0, Math.min(1, w));
      var c = function(x,y){ return Math.round(x*(1-w)+y*w).toString(16).padStart(2,"0"); };
      return "#" + c(a[0],b[0]) + c(a[1],b[1]) + c(a[2],b[2]);
    };
    var mixT = function(a,b,w){
      w = Math.max(0, Math.min(1, w));
      return [Math.round(a[0]*(1-w)+b[0]*w), Math.round(a[1]*(1-w)+b[1]*w), Math.round(a[2]*(1-w)+b[2]*w)];
    };
    var toHex = function(rgb){
      return "#" + rgb[0].toString(16).padStart(2,"0") + rgb[1].toString(16).padStart(2,"0") + rgb[2].toString(16).padStart(2,"0");
    };
    var lum = function(rgb){
      var f = function(v){ var c=v/255; return c<=0.03928 ? c/12.92 : Math.pow((c+0.055)/1.055,2.4); };
      return 0.2126*f(rgb[0]) + 0.7152*f(rgb[1]) + 0.0722*f(rgb[2]);
    };
    var aRgb = parse(p && p.customAccentHex);
    var bRgb = parse(p && p.customBgHex);
    var b2Rgb = parse(p && p.customBgSecondaryHex);
    var st = Math.max(0, Math.min(100, typeof p.surfaceTintStrength === "number" ? p.surfaceTintStrength : 65)) / 100;
    var ang = typeof p.customGradientAngle === "number" ? ((Math.round(p.customGradientAngle) % 360) + 360) % 360 : 135;
    if (aRgb) {
      r.style.setProperty("--color-emerald-200", mix(aRgb,[255,255,255],0.62));
      r.style.setProperty("--color-emerald-300", mix(aRgb,[255,255,255],0.42));
      r.style.setProperty("--color-emerald-400", mix(aRgb,[255,255,255],0.22));
      r.style.setProperty("--color-emerald-500", p.customAccentHex);
      r.style.setProperty("--color-emerald-600", mix(aRgb,[0,0,0],0.18));
      r.style.setProperty("--siq-accent-rgb", aRgb[0] + " " + aRgb[1] + " " + aRgb[2]);
      r.style.setProperty("--siq-accent-fg", lum(aRgb) > 0.42 ? "#09090b" : "#ffffff");
    }
    if (bRgb || b2Rgb || aRgb) {
      var rawA = bRgb || b2Rgb || aRgb;
      var rawB = b2Rgb || (bRgb ? mixT(bRgb, aRgb || [12,14,24], 0.35) : aRgb);
      var normS = function(rgb){
        var l = lum(rgb);
        if (mode === "light") {
          var t = l < 0.5 ? mixT(rgb, [246,248,252], 0.72) : rgb;
          return mixT([244,246,249], t, st);
        }
        var dt = l > 0.16 ? mixT(rgb, [11,12,17], 0.56) : rgb;
        return mixT([18,19,24], dt, st);
      };
      var sA = normS(rawA);
      var sB = normS(rawB);
      var mid = mixT(sA, sB, 0.5);
      if (mode === "light") {
        var lf = mixT(sA, [15,23,42], 0.045), lfe = mixT(sB, [15,23,42], 0.03);
        var ls = mixT(sA, [255,255,255], 0.28), lse = mixT(sB, [255,255,255], 0.38);
        var lc1 = mixT(sA, [255,255,255], 0.58), lc2 = mixT(mid, [255,255,255], 0.68), lc3 = mixT(sB, [255,255,255], 0.78);
        var lr = mixT(mid, [255,255,255], 0.9), lsu = mixT(sA, [15,23,42], 0.08);
        var ld1 = mixT(sA, aRgb || sB, 0.22 + 0.16 * st), ld2 = mixT(sB, [255,255,255], 0.35);
        r.style.setProperty("--siq-frame", toHex(lf));
        r.style.setProperty("--siq-sidebar", toHex(ls));
        r.style.setProperty("--siq-content", toHex(lc2));
        r.style.setProperty("--siq-raised", toHex(lr));
        r.style.setProperty("--siq-sunken", toHex(lsu));
        r.style.setProperty("--siq-dock", toHex(ld1));
        r.style.setProperty("--siq-frame-bg", "linear-gradient(180deg," + toHex(lf) + " 0%," + toHex(lfe) + " 100%)");
        r.style.setProperty("--siq-sidebar-bg", "linear-gradient(180deg," + toHex(ls) + " 0%," + toHex(lse) + " 100%)");
        r.style.setProperty("--siq-content-bg", "linear-gradient(" + ang + "deg," + toHex(lc1) + " 0%," + toHex(lc2) + " 52%," + toHex(lc3) + " 100%)");
        r.style.setProperty("--siq-dock-bg", "linear-gradient(135deg," + toHex(ld1) + " 0%," + toHex(ld2) + " 100%)");
      } else {
        var df = mixT(sA, [0,0,0], 0.28), dfe = mixT(sB, [0,0,0], 0.34);
        var ds = mixT(sA, [255,255,255], 0.035), dse = mixT(sB, [0,0,0], 0.12);
        var dc1 = mixT(sA, [255,255,255], 0.02), dc2 = mixT(mid, [255,255,255], 0.04), dc3 = mixT(sB, [0,0,0], 0.2);
        var dr = mixT(mid, [255,255,255], 0.1), dsu = mixT(sA, [0,0,0], 0.32);
        var dd1 = mixT(sA, aRgb || rawA, 0.26 * st + 0.12), dd2 = mixT(sB, [255,255,255], 0.04);
        var ga = (0.04 + 0.18 * st).toFixed(2), gr = aRgb || rawA;
        r.style.setProperty("--siq-frame", toHex(df));
        r.style.setProperty("--siq-sidebar", toHex(ds));
        r.style.setProperty("--siq-content", toHex(dc2));
        r.style.setProperty("--siq-raised", toHex(dr));
        r.style.setProperty("--siq-sunken", toHex(dsu));
        r.style.setProperty("--siq-dock", toHex(dd1));
        r.style.setProperty("--siq-frame-bg", "linear-gradient(180deg," + toHex(df) + " 0%," + toHex(dfe) + " 100%)");
        r.style.setProperty("--siq-sidebar-bg", "linear-gradient(180deg," + toHex(ds) + " 0%," + toHex(dse) + " 100%)");
        r.style.setProperty("--siq-content-bg", "radial-gradient(95% 85% at 85% 15%,rgb(" + gr[0] + " " + gr[1] + " " + gr[2] + " / " + ga + ") 0%,transparent 58%),linear-gradient(" + ang + "deg," + toHex(dc1) + " 0%," + toHex(dc2) + " 50%," + toHex(dc3) + " 100%)");
        r.style.setProperty("--siq-dock-bg", "linear-gradient(135deg," + toHex(dd1) + " 0%," + toHex(dd2) + " 100%)");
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
