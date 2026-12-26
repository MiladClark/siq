"use client";

import { useEffect, useRef, useState } from "react";
import {
  ArrowUp, ArrowUpRight, AudioLines, ChevronDown, Download, Expand, Globe2, Menu,
  MonitorDown, Music2, PanelsTopLeft, ScreenShare, Smartphone, X,
} from "lucide-react";
import { AuthView, type AuthViewProps } from "../auth/AuthView";
import { SiqordWordmark, markAppReady } from "../ui/SplashScreen";
import { TrackCard } from "../music/TrackCard";
import { GameActivityBadge } from "../plugins/GameActivityBadge";
import { registerPwaServiceWorker } from "../../lib/pwa-voice";
import { latestSetup, useDesktopRelease } from "../../lib/use-desktop-release";
import s from "./landing.module.css";

const sizes = {
  chat: [1150, 720], mobile: [390, 766], lounge: [390, 610], voice: [604, 364],
  share: [650, 558], ultra: [650, 558], roles: [835, 667], profile: [821, 667], appearance: [584, 277],
};
type Screen = keyof typeof sizes;
type Preview = { screen: Screen; alt: string };

function Capture({ screen, alt, eager }: Preview & { eager?: boolean }) {
  const [width, height] = sizes[screen];
  return <span className={s.capture}>
    {(["dark", "light"] as const).map(mode =>
      // Original WebP captures, served directly in both the app and the enlarged viewer.
      // eslint-disable-next-line @next/next/no-img-element
      <img key={mode} data-scheme={mode} alt={alt} src={`/previews/${screen}-${mode}.webp`}
        width={width} height={height} loading={eager ? "eager" : "lazy"} decoding="async" />
    )}
  </span>;
}

function Waves() {
  return <svg className={s.waves} viewBox="0 0 720 760" preserveAspectRatio="none" aria-hidden="true">
    {Array.from({ length: 46 }, (_, i) => <path key={i} fill="none" stroke="currentColor"
      strokeWidth={i % 11 ? 1 : 2} opacity={.14 + i * .011}
      d={`M-50 ${400 + 6 * i} C200 ${590 - i * 14} 250 ${-220 + i * 8} 460 ${148 + i * 2} S720 ${200 + i * 12} 830 24`} />)}
  </svg>;
}

export function Landing({ stable, language = "fa", ...auth }: AuthViewProps & { stable: string }) {
  const [lang, setLang] = useState(language);
  const fa = lang === "fa";
  const t = (ir: string, en: string) => fa ? ir : en;
  const [menu, setMenu] = useState(false);
  const [signingIn, setSigningIn] = useState(Boolean(auth.googleError || auth.linkEmail));
  const [viewer, setViewer] = useState<Preview | null>(null);
  const [tab, setTab] = useState(0);
  const gallery = useRef<HTMLElement>(null);
  const [ultra, setUltra] = useState(true);
  const [liked, setLiked] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const picture = useRef<HTMLDialogElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const release = useDesktopRelease();
  const links = [
    ["voice", t("صدای گروهی", "Voice")], ["screen", t("اشتراک صفحه", "Screen sharing")],
    ["space", t("سرور و پروفایل", "Servers & profiles")], ["plugins", t("افزونه‌ها", "Plugins")],
    ["downloads", t("دانلود", "Downloads")],
  ];
  const chapters = [
    { screen: "chat", label: t("چت", "Chat"), title: t("هر بحثی کانال خودش رو داره", "A channel for every conversation"),
      text: t("کلیپ‌های بازی رو از برنامه‌ریزی آخر هفته جدا کن. روی پیام‌ها جواب بده و ساعت بازی بعدی رو سنجاق کن.", "Keep game clips separate from weekend plans. Reply to a message or pin the time of your next match.") },
    { screen: "roles", label: t("نقش‌ها", "Roles"), title: t("کلید هر اتاق دست کیه؟", "Who gets the keys?"),
      text: t("با نقش‌ها مشخص کن کی می‌تونه وارد کانال خصوصی بشه، صفحه‌اش رو به اشتراک بذاره یا اعضا رو بین اتاق‌ها جابه‌جا کنه.", "Choose who can enter private rooms, share a screen or move members between voice channels.") },
    { screen: "profile", label: t("پروفایل", "Profile"), title: t("از روی قاب عکست می‌شناسنت", "A familiar face in the sidebar"),
      text: t("برای عکست قاب انتخاب کن، اسم نمایشی‌ات رو با استایل دلخواه بنویس و قبل از ذخیره، کارت پروفایلت رو ببین.", "Pick an avatar frame and a name style. See how your profile looks in the member list before saving it.") },
    { screen: "appearance", label: t("ظاهر", "Themes"), title: t("از نارنجی استودیو تا مشکی خالص", "From Studio orange to pure black"),
      text: t("سیکورد با تم دستگاهت هماهنگ می‌شه. می‌تونی رنگ اصلی و هر دو سر گرادیان رو هم خودت انتخاب کنی.", "Siqord follows your system theme. Pick your own accent and gradient colors, or go all black.") },
  ] as const;
  const chapter = chapters[tab];
  const steps = chapters.length - 1;

  // Only pin on roomy screens. Clicks and keyboard navigation work independently
  // of scrolling on touch screens and when reduced motion is requested.
  useEffect(() => {
    const section = gallery.current;
    if (!section) return;
    const sync = () => {
      const stage = section.firstElementChild;
      if (!stage || getComputedStyle(stage).position !== "sticky") return;
      const { top, height } = section.getBoundingClientRect();
      const distance = height - stage.clientHeight;
      if (distance > 0 && top < innerHeight && top > -height) {
        setTab(Math.round(Math.min(1, Math.max(0, -top / distance)) * steps));
      }
    };
    sync();
    window.addEventListener("scroll", sync, { passive: true });
    window.addEventListener("resize", sync);
    return () => {
      window.removeEventListener("scroll", sync);
      window.removeEventListener("resize", sync);
    };
  }, [steps]);

  function chooseChapter(index: number) {
    setTab(index);
    const section = gallery.current;
    const stage = section?.firstElementChild;
    if (!section || !stage || getComputedStyle(stage).position !== "sticky") return;
    const { top, height } = section.getBoundingClientRect();
    window.scrollBy({ top: top + (height - stage.clientHeight) * index / steps, behavior: "instant" });
  }

  useEffect(() => {
    markAppReady();
    void registerPwaServiceWorker();
  }, []);
  useEffect(() => {
    const root = document.documentElement;
    const previous = root.lang;
    root.lang = lang;
    root.dataset.type = "software";
    document.cookie = `siq_lang=${lang}; Max-Age=31536000; Path=/; SameSite=Lax`;
    return () => { root.lang = previous; delete root.dataset.type; };
  }, [lang]);
  useEffect(() => {
    if (signingIn) dialog.current?.showModal();
    if (viewer) picture.current?.showModal();
  }, [signingIn, viewer]);

  function switchLanguage() {
    setMenu(false);
    const next = fa ? "en" : "fa";
    setLang(next);
    const url = new URL(location.href);
    url.searchParams.set("lang", next);
    history.replaceState(history.state, "", url);
  }
  function enter() {
    setMenu(false);
    setSigningIn(true);
  }
  function show(screen: Screen, alt: string, className = s.shot, eager = false) {
    return <button type="button" className={className} onClick={() => setViewer({ screen, alt })}
      aria-label={t("بزرگ‌نمایی ", "Enlarge ") + alt}>
      <Capture screen={screen} alt={alt} eager={eager} />
      <span className={s.expand}><Expand size={16} /></span>
    </button>;
  }
  const version = release && release.version !== stable && <bdi dir="ltr" className={s.version}>v{release.version}{release.prerelease && " Beta"}</bdi>;
  const setup = <a className={s.primary} href={latestSetup} download><MonitorDown size={19} />{t("دانلود برای ویندوز", "Download for Windows")}</a>;
  const web = <button className={s.secondary} onClick={enter}>{t("ورود از مرورگر", "Open in browser")}<ArrowUpRight size={18} /></button>;
  const close = t("بستن", "Close");
  const chatTitle = t("چت و کانال‌های سیکورد", "Siqord chat and channels");

  return <div className={s.page} lang={lang} dir={fa ? "rtl" : "ltr"} id="top">
    <a className={s.skip} href="#intro">{t("رفتن به محتوا", "Skip to content")}</a>
    <header className={s.header} data-open={menu} onKeyDown={e => {
      if (e.key === "Escape") { setMenu(false); trigger.current?.focus(); }
    }}>
      <div className={s.bar}>
        <a href="#top" className={s.brand} onClick={() => setMenu(false)}><SiqordWordmark /></a>
        <nav id="site-nav" aria-label={t("منوی اصلی", "Main navigation")}>
          {links.map(([id, label]) => <a key={id} href={"#" + id} onClick={() => setMenu(false)}>{label}</a>)}
        </nav>
        <div className={s.tools}>
          <button className={s.lang} onClick={switchLanguage} lang={fa ? "en" : "fa"}><Globe2 size={16} />{fa ? "English" : "فارسی"}</button>
          <button className={s.sign} onClick={enter}>{t("ورود", "Sign in")}<ArrowUpRight size={16} /></button>
          <button ref={trigger} className={s.menu} aria-label={menu ? close : t("فهرست", "Menu")} aria-controls="site-nav"
            aria-expanded={menu} onClick={() => setMenu(!menu)}>{menu ? <X /> : <Menu />}</button>
        </div>
      </div>
    </header>
    <main>
      <section className={s.hero} id="intro" data-enter="">
        <div className={s.intro}>
          <a className={s.release} href="#downloads"><AudioLines size={17} />Siqord {version}<ChevronDown size={14} /></a>
          <h1>{t("چت صوتی برای", "Voice chat for")}<br /><em>{t("رفقای همیشگی", "your people.")}</em></h1>
          <p>{t("بازی تموم شده، ولی هنوز کسی از تماس نرفته. توی سیکورد برای رفقات سرور بساز، با هم آهنگ گوش بدین و صفحه‌ات رو تا 4K به اشتراک بذار.", "The match ended an hour ago. Everyone’s still on the call. Make a server for your friends, share your screen in 4K and listen to music together.")}</p>
          <div className={s.ctas}>{setup}{web}</div>
        </div>
        <div className={s.collage} dir="ltr">
          <Waves />
          {show("chat", chatTitle, s.desktop, true)}
          {show("lounge", t("اتاق صوتی موبایل", "Mobile voice room"), s.phone, true)}
        </div>
      </section>
      <section id="voice" className={s.feature}>
        <div className={s.copy}>
          <AudioLines />
          <h2>{t("صدای رفیقت رو بشنو، حتی وسط شلوغی", "Hear the call over the clatter")}</h2>
          <p>{t("صدای فن و کلیدهای کیبورد رو روی دستگاه خودت کم کن. توی تست میکروفون، صدای خام رو با خروجی فیلتر مقایسه کن.", "Cut fan noise and keyboard clicks on your own device. Use the mic test to compare your raw voice with the filtered signal.")}</p>
          <p>{t("برای بازی سنگین، فیلتر سبک RNNoise رو انتخاب کن. اگه اتاق شلوغه، روی ویندوز حالت Ultra رو امتحان کن.", "Try RNNoise when a game needs the extra processing power. For a busy room, try Ultra on Windows.")}</p>
        </div>
        <div className={s.stage}>{show("voice", t("تنظیمات حذف نویز", "Noise cancellation settings"))}</div>
      </section>
      <section id="screen" className={s.feature}>
        <div className={s.copy}>
          <ScreenShare />
          <h2>{t("لحظهٔ آخر بازی رو با هم ببینین", "Watch the last round together")}</h2>
          <p>{t("یک پنجره یا کل صفحه رو با صدا به اشتراک بذار. کیفیت پخش رو با سرعت اینترنتت تنظیم کن، تا ۶۰ فریم در ثانیه روی دستگاه‌های سازگار.", "Share a window or your whole screen with sound. Match the quality to your connection, up to 60 frames per second on supported devices.")}</p>
          <div className={s.tabs} dir="ltr" role="group" aria-label={t("پیش‌نمایش کیفیت پخش", "Quality preview")}>
            {["1080p", "4K"].map((label, i) => <button key={label} aria-pressed={ultra === !!i} onClick={() => setUltra(!!i)}>{label}</button>)}
          </div>
        </div>
        <div className={s.stage}>{show(ultra ? "ultra" : "share", t("تنظیمات اشتراک صفحه", "Screen sharing settings"))}</div>
      </section>
      <section id="space" ref={gallery} className={s.gallery}>
        <div className={s.pinned}>
          <div className={s.galleryHead}>
            <h2><PanelsTopLeft size={25} />{t("سرور خودتون", "Your own server")}</h2>
            <div className={s.tabs} role="group" aria-label={t("بخش‌های اپ", "App features")}>
              {chapters.map(({ label }, i) => <button key={i} aria-pressed={tab === i} onClick={() => chooseChapter(i)}>{label}</button>)}
            </div>
          </div>
          <div className={s.chapters}>
            <div aria-live="polite"><h3>{chapter.title}</h3><p>{chapter.text}</p></div>
            <div className={s.preview}>{show(chapter.screen, chapter.title)}</div>
          </div>
        </div>
      </section>
      <section id="plugins" className={s.feature}>
        <div className={s.copy}>
          <Music2 />
          <h2>{t("امشب نوبت کیه آهنگ بذاره؟", "Whose turn is it to pick a song?")}</h2>
          <p>{t("با افزونهٔ سیکوتیفای، آهنگ‌ها رو به صف مشترک اتاق اضافه کنین و توی تماس با هم گوش بدین.", "Add Siqotify to queue tracks in your voice room. Everyone on the call can listen together.")}</p>
          <p>{t("با افزونهٔ Game Activity در ویندوز می‌تونی به رفقات نشون بدی مشغول چه بازی‌ای هستی. نمایش بازی دست خودته.", "With Game Activity for Windows, friends can see what you’re playing. Turn sharing off whenever you want.")}</p>
        </div>
        <div className={s.stage}>
          <div className={s.player} dir="ltr">
            <TrackCard title="Tehran Nights" by="Nika" liked={liked} onLike={() => setLiked(!liked)} />
            <GameActivityBadge variant="card" activity={{ gameId: "", gameName: "Rocket League", startedAt: "" }} />
          </div>
        </div>
      </section>
      <section id="downloads" className={s.downloads}>
        <div className={s.copy}>
          <Download />
          <h2>{t("هر جا هستی، بیا توی تماس", "Join the call from anywhere")}</h2>
          <p>{t("سیکورد رو برای ویندوز یا اندروید بگیر، یا همین حالا از مرورگر وارد شو.", "Get Siqord on Windows or Android, or join from your browser.")}</p>
          <div className={s.ctas}>{setup}<a className={s.secondary} href="/downloads/siqord.apk" download><Smartphone size={18} />{t("دانلود اندروید", "Get Android APK")}</a></div>
          <div className={s.info} dir="ltr">{version}{release?.sizeBytes ? <span key={release.sizeBytes} className={s.bytes}>{(release.sizeBytes / 1048576).toFixed(1)} MB</span> : null}</div>
          {web}
          {release?.version !== stable && <a className={s.legacy} href={latestSetup + "&version=" + stable} download>
            {t("دانلود نسخهٔ قدیمی ویندوز", "Legacy Windows installer")} <bdi>v{stable}</bdi>
          </a>}
        </div>
        <div className={s.mobile}>{show("mobile", t("چت سیکورد روی گوشی", "Mobile chat"))}</div>
      </section>
    </main>
    <footer className={s.footer}><SiqordWordmark /><span dir="ltr">Designed by Clark</span><a href="#top">{t("بالای صفحه", "Back to top")}<ArrowUp size={16} /></a></footer>
    <dialog ref={dialog} className={s.modal} aria-labelledby="siq-auth-title"
      onClose={() => setSigningIn(false)} onClick={e => { if (e.target === e.currentTarget) e.currentTarget.close(); }}>
      <button className={s.close} aria-label={close} onClick={() => dialog.current?.close()}><X size={19} /></button>
      {signingIn && <AuthView {...auth} language={lang} embedded />}
    </dialog>
    <dialog ref={picture} className={s.viewer} aria-label={viewer?.alt}
      onClose={() => setViewer(null)} onClick={e => { if (e.target === e.currentTarget) e.currentTarget.close(); }}>
      <button className={s.close} aria-label={close} onClick={() => picture.current?.close()}><X size={19} /></button>
      {viewer && <Capture {...viewer} />}
    </dialog>
  </div>;
}
