"use client";

import { useEffect, useRef, useState } from "react";
import {
  AppWindowMac, ArrowUp, ArrowUpRight, AudioLines, ChevronDown, Download, Globe2, Menu,
  Music2, PanelsTopLeft, ScreenShare, Smartphone, X,
} from "lucide-react";
import { motion, useReducedMotion } from "motion/react";
import { SiqordWordmark, markAppReady } from "../ui/SplashScreen";
import { AppFrame } from "./AppFrame";
import { ServerPreview } from "./FeaturePreviews";
import { registerPwaServiceWorker } from "../../lib/pwa-voice";
import { latestSetup, useDesktopRelease } from "../../lib/use-desktop-release";
import s from "./landing.module.css";

function Waves() {
  return <svg className={s.waves} viewBox="0 0 720 760" preserveAspectRatio="none" aria-hidden="true">
    {Array.from({ length: 46 }, (_, i) => <path key={i} fill="none" stroke="currentColor"
      strokeWidth={i % 11 ? 1 : 2} opacity={.14 + i * .011}
      d={`M-50 ${400 + 6 * i} C200 ${590 - i * 14} 250 ${-220 + i * 8} 460 ${148 + i * 2} S720 ${200 + i * 12} 830 24`} />)}
  </svg>;
}

export function Landing({ stable, language }: { stable: string; language: "fa" | "en" }) {
  const [lang, setLang] = useState(language);
  const fa = lang === "fa";
  const t = (ir: string, en: string) => fa ? ir : en;
  const [menu, setMenu] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const [tab, setTab] = useState(0);
  const [active, setActive] = useState("intro");
  const [scrolled, setScrolled] = useState(false);
  const reduced = useReducedMotion();
  useEffect(() => {
    if (menu) document.querySelector<HTMLAnchorElement>("#site-nav a")?.focus({preventScroll: true});
  }, [menu]);
  const release = useDesktopRelease();
  const links = [
    ["intro", t("خانه", "Home")], ["voice", t("صدا", "Voice")], ["screen", t("اشتراک صفحه", "Screen sharing")],
    ["space", t("سرور", "Server")], ["plugins", t("افزونه‌ها", "Plugins")],
    ["downloads", t("دانلود", "Downloads")],
  ];
  const chapters = [
    { label: t("چت", "Chat"), title: t("هر بحثی چنل خودش رو داره", "A channel for every conversation"),
      text: t("کلیپ‌های بازی رو از برنامه‌ریزی آخر هفته جدا کن. روی پیام‌ها جواب بده و ساعت بازی بعدی رو سنجاق کن.", "Keep game clips separate from weekend plans. Reply to a message or pin the time of your next match.") },
    { label: t("نقش‌ها", "Roles"), title: t("کی می‌تونه وارد چنل بشه؟", "Who gets the keys?"),
      text: t("با نقش‌ها مشخص کن کی می‌تونه وارد چنل خصوصی بشه، صفحه‌اش رو به اشتراک بذاره یا اعضا رو بین چنل‌ها جابه‌جا کنه.", "Choose who can enter private channels, share a screen or move members between voice channels.") },
    { label: t("پروفایل", "Profile"), title: t("از روی قاب عکست می‌شناسنت", "A familiar face in the sidebar"),
      text: t("برای عکست قاب انتخاب کن، اسم نمایشی‌ات رو با استایل دلخواه بنویس و قبل از ذخیره، کارت پروفایلت رو ببین.", "Pick an avatar frame and a name style. See how your profile looks in the member list before saving it.") },
    { label: t("ظاهر", "Themes"), title: t("از نارنجی استودیو تا مشکی خالص", "From Studio orange to pure black"),
      text: t("سیکورد با تم دستگاهت هماهنگ می‌شه. می‌تونی رنگ اصلی و هر دو سر گرادیان رو هم خودت انتخاب کنی.", "Siqord follows your system theme. Pick your own accent and gradient colors, or go all black.") },
  ] as const;
  const chapter = chapters[tab];

  useEffect(() => {
    const sections = Array.from(document.querySelectorAll<HTMLElement>("#top main > section[id]"));
    const update = () => {
      setScrolled(window.scrollY > 48);
      const current = sections.filter(section => section.getBoundingClientRect().top <= window.innerHeight * .42).pop();
      setActive(current?.id ?? "intro");
    };
    update();
    window.addEventListener("scroll", update, { passive: true });
    const resize = () => {
      if (window.innerWidth > 930) setMenu(false);
      update();
    };
    window.addEventListener("resize", resize);
    return () => {
      window.removeEventListener("scroll", update);
      window.removeEventListener("resize", resize);
    };
  }, []);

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


  function switchLanguage() {
    setMenu(false);
    const next = fa ? "en" : "fa";
    setLang(next);
    const url = new URL(location.href);
    url.searchParams.set("lang", next);
    history.replaceState(history.state, "", url);
  }
  const login = "/login?lang=" + lang;
  const version = release && release.version !== stable && <bdi dir="ltr" className={s.version}>v{release.version}{release.prerelease && " Beta"}</bdi>;
  const download = <>
    <a className={`${s.cta} ${s.desktopOnly}`} href={latestSetup} download>
      <svg width="16" height="16" viewBox="0 0 17 17" fill="currentColor" aria-hidden="true">
        <path d="M0 0h8v8H0zM9 0h8v8H9zM0 9h8v8H0zM9 9h8v8H9z" />
      </svg>
      {t("دانلود برای ویندوز", "Download for Windows")}
    </a>
    <a className={`${s.cta} ${s.phoneOnly}`} href="/downloads/siqord.apk" download>
      <Smartphone size={18} />{t("دانلود اندروید", "Get Android APK")}
    </a>
  </>;
  const close = t("بستن", "Close");

  return <div className={s.page} lang={lang} dir={fa ? "rtl" : "ltr"} id="top">
    <a className={s.skip} href="#intro">{t("رفتن به محتوا", "Skip to content")}</a>
    <header className={s.header} data-open={menu} data-scrolled={scrolled} onKeyDown={e => {
      if (e.key === "Escape") { setMenu(false); trigger.current?.focus(); }
    }}>
      <div className={s.bar}>
        <a href="#top" className={s.brand} onClick={() => setMenu(false)}><SiqordWordmark /></a>
        <nav id="site-nav" aria-label={t("منوی اصلی", "Main navigation")}>
          {links.map(([id, label]) => <a key={id} href={"#" + id} aria-current={active === id ? "location" : undefined} onClick={() => setMenu(false)}>
            {active === id && <motion.span aria-hidden className={s.highlight} layoutId="landing-highlight"
              transition={{ duration: reduced ? 0 : .24, ease: "easeOut" }} />}
            {id === "downloads" ? <>
              <span className={s.installerOnly}>{label}</span>
              <span className={s.tabletOnly}>{t("وب‌اپ", "Web app")}</span>
            </> : <span>{label}</span>}
          </a>)}
        </nav>
        <div className={s.tools}>
          <button className={s.lang} onClick={switchLanguage} lang={fa ? "en" : "fa"}><Globe2 size={16} />{fa ? "English" : "فارسی"}</button>
          <a className={s.sign} href={login}>{t("باز کردن اپ", "Open App")}<ArrowUpRight size={16} /></a>
          <button ref={trigger} className={s.menu} aria-label={menu ? close : t("فهرست", "Menu")} aria-controls="site-nav"
            aria-expanded={menu} onClick={() => setMenu(!menu)}>{menu ? <X /> : <Menu />}</button>
        </div>
      </div>
    </header>
    <main inert={menu}>
      <section className={s.hero} id="intro" data-enter="">
        <div className={s.intro}>
          <a className={s.release} href="#downloads"><AudioLines size={17} />Siqord {version}<ChevronDown size={14} /></a>
          <h1>{t("چت صوتی برای", "Voice chat for")}<br /><em>{t("رفقای همیشگی", "your people.")}</em></h1>
          <p>{t("بازی تموم شده، ولی هنوز کسی از تماس نرفته. توی سیکورد برای رفقات سرور بساز، با هم آهنگ گوش بدین و صفحه‌ات رو تا 4K به اشتراک بذار.", "The match ended an hour ago. Everyone’s still on the call. Make a server for your friends, share your screen in 4K and listen to music together.")}</p>
          <div className={s.actions}>
            {download}
            <a className={`${s.cta} ${s.browser}`} href={login}>
              <AppWindowMac size={19} aria-hidden="true" />
              {t("ورود از مرورگر", "Open in browser")}
            </a>
          </div>
        </div>
        <div className={s.collage}>
          <Waves />
          <AppFrame className={s.desktop} view="chat" width={1150} height={720} eager
            fa={fa} title={t("سیکورد دسکتاپ", "Siqord desktop")} />
          <AppFrame className={s.phone} view="lounge" width={390} height={610} eager
            fa={fa} title={t("چنل صوتی موبایل", "Mobile voice channel")} />
        </div>
      </section>
      <section id="voice" className={s.feature}>
        <div className={s.copy}>
          <AudioLines />
          <h2>{t("صدای رفیقت رو بشنو، حتی وسط شلوغی", "Hear the call over the clatter")}</h2>
          <p>{t("صدای فن و کلیدهای کیبورد رو روی دستگاه خودت کم کن. توی تست میکروفون، صدای خام رو با خروجی فیلتر مقایسه کن.", "Cut fan noise and keyboard clicks on your own device. Use the mic test to compare your raw voice with the filtered signal.")}</p>
          <p>{t("برای بازی سنگین، فیلتر سبک RNNoise رو انتخاب کن. برای محیط شلوغ، روی ویندوز حالت Ultra رو امتحان کن.", "Try RNNoise when a game needs the extra processing power. For a noisy space, try Ultra on Windows.")}</p>
        </div>
        <div className={s.stage}><AppFrame view="voice" width={1020} height={720} fa={fa} title={links[1][1]} /></div>
      </section>
      <section id="screen" className={s.feature}>
        <div className={s.copy}>
          <ScreenShare />
          <h2>{t("لحظهٔ آخر بازی رو با هم ببینین", "Watch the last round together")}</h2>
          <p>{t("یک پنجره یا کل صفحه رو با صدا به اشتراک بذار. کیفیت پخش رو با سرعت اینترنتت تنظیم کن، تا ۶۰ فریم در ثانیه روی دستگاه‌های سازگار.", "Share a window or your whole screen with sound. Match the quality to your connection, up to 60 frames per second on supported devices.")}</p>
        </div>
        <div className={s.stage}><AppFrame view="share" width={740} height={640} fa={fa} title={links[2][1]} /></div>
      </section>
      <section id="space" className={s.gallery}>
        <div className={s.pinned}>
          <div className={s.galleryHead}>
            <h2><PanelsTopLeft size={25} />{t("سرور خودتون", "Your own server")}</h2>
            <div className={s.tabs} role="group" aria-label={t("بخش‌های اپ", "App features")}>
              {chapters.map(({ label }, i) => <button key={i} aria-pressed={tab === i} onClick={() => setTab(i)}>{label}</button>)}
            </div>
          </div>
          <div className={s.chapters}>
            <div aria-live="polite"><h3>{chapter.title}</h3><p>{chapter.text}</p></div>
            <div className={s.preview}><ServerPreview tab={tab} title={chapter.label} fa={fa} /></div>
          </div>
        </div>
      </section>
      <section id="plugins" className={s.feature}>
        <div className={s.copy}>
          <Music2 />
          <h2>{t("امشب نوبت کیه آهنگ بذاره؟", "Whose turn is it to pick a song?")}</h2>
          <p>{t("با افزونهٔ سیکوتیفای، آهنگ‌ها رو به صف مشترک چنل اضافه کنین و توی تماس با هم گوش بدین.", "Add Siqotify to queue tracks in your voice channel. Everyone on the call can listen together.")}</p>
          <p>{t("با افزونهٔ Game Activity در ویندوز می‌تونی به رفقات نشون بدی مشغول چه بازی‌ای هستی. نمایش بازی دست خودته.", "With Game Activity for Windows, friends can see what you’re playing. Turn sharing off whenever you want.")}</p>
        </div>
        <div className={s.stage}>
          <AppFrame className={s.music} view="music" width={368} height={620} fa={fa} title="Siqotify" />
        </div>
      </section>
      <section id="downloads" className={s.downloads}>
        <div className={s.copy}>
          <Download className={s.installerOnly} />
          <PanelsTopLeft className={s.tabletOnly} />
          <h2>{t("هر جا هستی، بیا توی تماس", "Join the call from anywhere")}</h2>
          <p>
            <span className={s.desktopOnly}>{t("سیکورد رو روی ویندوز نصب کن و به چنل صوتی رفقات بپیوند.", "Install Siqord on Windows and join your friends in a voice channel.")}</span>
            <span className={s.phoneOnly}>{t("نسخهٔ اندروید سیکورد رو بگیر و از گوشی به چنل صوتی رفقات بپیوند.", "Get Siqord for Android and join your friends from your phone.")}</span>
            <span className={s.tabletOnly}>{t("روی تبلت، از بالای صفحه «باز کردن اپ» رو بزن و بدون نصب وارد سیکورد شو.", "Select Open App at the top of the page to use Siqord on your tablet without installing anything.")}</span>
          </p>
          {download}
          <div className={s.info} dir="ltr">{version}{release?.sizeBytes ? <span key={release.sizeBytes} className={s.bytes}>{(release.sizeBytes / 1048576).toFixed(1)} MB</span> : null}</div>
          {release?.version !== stable && <a className={s.legacy} href={latestSetup + "&version=" + stable} download>
            {t("دانلود نسخهٔ قدیمی ویندوز", "Legacy Windows installer")} <bdi>v{stable}</bdi>
          </a>}
        </div>
        <div className={s.mobile}><AppFrame view="chat" width={390} height={766} fa={fa} title={t("سیکورد موبایل", "Siqord mobile")} /></div>
      </section>
    </main>
    <footer inert={menu} className={s.footer}><SiqordWordmark /><span dir="ltr">Designed by Clark</span><a href="#top">{t("بالای صفحه", "Back to top")}<ArrowUp size={16} /></a></footer>
  </div>;
}
