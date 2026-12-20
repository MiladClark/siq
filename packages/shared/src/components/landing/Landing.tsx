"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowDownToLine, ArrowLeft, ChevronDown, LogIn, Menu, MonitorDown, Smartphone, X } from "lucide-react";
import { AuthView, type AuthViewProps } from "../auth/AuthView";
import { MobileInstall } from "../ui/MobileInstall";
import { markAppReady } from "../ui/SplashScreen";
import { registerPwaServiceWorker } from "../../lib/pwa-voice";
import { CallPreview } from "./CallPreview";
import { useSmoothScroll } from "./useSmoothScroll";
import { JoinRoom, Microphone, MobileChat, Network, ShareScreen, StudioConsole, WindowsTray } from "./Scenes";
import { Chat, Music, Profile } from "./Extras";
import s from "./landing.module.css";

function Wordmark() {
  return <span className="siq-mark" dir="ltr" role="img" aria-label="siqord">
    {Array.from("siqord", c => <span key={c} className={"siq-mark-" + c}/>)}
  </span>;
}

function Signal() {
  return <svg className={s.signal} aria-hidden viewBox="0 0 1600 580" preserveAspectRatio="none" fill="none">
    <defs>
      <linearGradient id="voice-light">
        <stop stopColor="#7986cb"/><stop offset=".24" stopColor="#c5cae9"/>
        <stop offset=".6" stopColor="#7986cb"/><stop offset=".89" stopColor="#9fa8da"/>
        <stop offset="1" stopColor="#c5cae9"/>
      </linearGradient>
    </defs>
    {Array.from({ length: 42 }, (_, i) =>
      <path key={i} d={`M-100 ${128+i*4} C190 ${592-i*14} 240 ${-218+i*19} 595 305 S982 ${420-i*9} 1140 404 S1430 ${760-i*13} 1710 ${136+i*9}`}
        stroke="url(#voice-light)" strokeWidth={i === 17 ? 1.8 : .9} opacity={i === 17 ? .74 : .075 + i*.005}/>
    )}
  </svg>;
}

const links = [["voice","تماس گروهی"],["noise","حذف نویز"],["screen","اشتراک صفحه"],["music","موسیقی"],["downloads","نسخه‌ها"]];
const apk = "/downloads/siqord.apk";
const setup = (version: string) => "/api/desktop/download?format=installer&version=" + encodeURIComponent(version);

export function Landing({ stable, ...auth }: AuthViewProps & { stable: string }) {
  const [beta, setBeta] = useState<string>();
  const [menu, setMenu] = useState(false);
  useSmoothScroll();
  const dialog = useRef<HTMLDialogElement>(null);
  const [signingIn, setSigningIn] = useState(Boolean(auth.googleError || auth.linkEmail));
  useEffect(() => {
    markAppReady();
    void registerPwaServiceWorker();
    const controller = new AbortController();
    fetch("/api/desktop/latest", { signal: controller.signal }).then(r => r.ok ? r.json() : null)
      .then(data => { if (data?.version && data.version !== stable) setBeta(data.version); })
      .catch(() => {});
    return () => controller.abort();
  }, [stable]);

  useEffect(() => {
    if (signingIn) dialog.current?.showModal();
  }, [signingIn]);

  function enter() {
    setMenu(false);
    setSigningIn(true);
  }

  return <div className={s.page} lang="fa" dir="rtl" id="top">
      <a className={s.skip} href="#intro">رفتن به معرفی سیکورد</a>
      <header className={s.header} onKeyDown={e => { if (e.key === "Escape") setMenu(false); }}>
        <div className={s.bar}>
          <a className={s.brand} href="#top" onClick={() => setMenu(false)}><Wordmark/></a>
          <nav id="site-nav" data-open={menu}>{links.map(([href, label]) =>
            <a key={href} href={"#" + href} onClick={() => setMenu(false)}>{label}</a>)}</nav>
          <div className={s.actions}>
            <button onClick={enter} className={s.sign} aria-label="ورود به حساب" title="ورود به حساب"><LogIn size={21}/></button>
            <div className={s.download}>
              <a href="/api/desktop/download?format=installer" download aria-label="دانلود آخرین نصب‌کنندهٔ ویندوز">
                <ArrowDownToLine/>دانلود <span>برای ویندوز</span>
              </a>
              <a href="#downloads" aria-label="نسخه‌های پایدار، بتا و اندروید"><ChevronDown/></a>
            </div>
            <button className={s.menu} aria-label="فهرست" aria-expanded={menu} aria-controls="site-nav" onClick={() => setMenu(!menu)}>{menu ? <X/> : <Menu/>}</button>
          </div>
        </div>
      </header>
      <main>
        <section className={s.hero} id="intro" data-enter="">
          <Signal/>
          <div className={s.heroGrid}>
            <div className={s.intro}>
              <div className={s.release} dir="ltr"><i/> SIQORD <bdi>{beta || "1.0.0"}</bdi></div>
              <h1>صدای شفاف،<br/><em>حتی وسط بازی</em></h1>
              <p>با سیکورد صدای هم‌تیمی‌هات رو بدون شلوغی پس‌زمینه بشنو، بازی‌ات رو تا <bdi>4K</bdi> به اشتراک بذار و با هم آهنگ گوش بدین.</p>
              <div className={s.install} dir="ltr"><MobileInstall/></div>
            </div>
            <div className={s.projection}>
              <div className={s.display} role="img" aria-label="تماس گروهی در سیکورد، همراه با حذف نویز میکروفون و پخش هم‌زمان موسیقی">
                <CallPreview/>
              </div>
            </div>
          </div>
        </section>

        <section className={s.split} id="voice">
          <div className={s.copy}>
            <span>VOICE CHANNELS</span>
            <h2>ببین کیا توی تماسن و بهشون بپیوند</h2>
            <p>برای گروهت یک سرور بساز و لینک دعوت رو بفرست. کانال بازی رو از گپ شبانه جدا کن و با نقش‌ها مشخص کن چه کسی کانال خصوصی رو می‌بینه یا می‌تونه واردش بشه.</p>
            <p>هر وقت خواستی دوربین رو روشن کن، صدای هر نفر رو جدا تنظیم کن یا با <bdi>Push to Talk</bdi> فقط وقتی کلید رو نگه می‌داری حرف بزن.</p>
          </div>
          <JoinRoom/>
        </section>

        <section className={s.sound} id="noise">
          <div className={s.copy}>
            <span>SIQ AI</span>
            <h2>صدای تو، بدون تق‌تق کیبورد</h2>
            <p>وقتی وسط بازی حرف می‌زنی، سیکورد روی دستگاه خودت صدای فن، کلیک موس و ضربه‌های کیبورد رو از گفتار جدا می‌کنه. توی تست میکروفون می‌تونی با هدفون بین صدای خام و خروجی فیلتر جابه‌جا بشی.</p>
          </div>
          <Microphone/>
          <div className={s.points}>
            <div><h3>فیلتر قوی‌تر</h3><p>حالت <bdi>Ultra</bdi> روی ویندوز با <bdi>DeepFilterNet 3</bdi> نویزهای پیوسته و ضربه‌های کوتاه رو کم می‌کنه.</p></div>
            <div><h3>فشار کمتر روی پردازنده</h3><p>برای بازی‌های سنگین، حالت <bdi>Fast</bdi> از مدل سبک‌تر <bdi>RNNoise</bdi> استفاده می‌کنه.</p></div>
            <div><h3>صدای هم‌سطح</h3><p>با تنظیم خودکار بلندی صدا و محدودکنندهٔ خروجی، هم زمزمه‌ات شنیده می‌شه و هم فریادهای ناگهانی ملایم‌تر می‌شن.</p></div>
          </div>
        </section>

        <section className={s.split}>
          <div className={s.copy}>
            <span>STUDIO CONSOLE</span>
            <h2>حساسیت میکروفون دست توئه</h2>
            <p>کنار کولر نشستی یا چند نفر پشت سرت صحبت می‌کنن؟ از تنظیمات آمادهٔ استودیو شروع کن و شدت حذف نویز و حساسیت به صداهای دور رو جدا تغییر بده.</p>
            <p>آستانهٔ باز شدن میکروفون رو به سیکورد بسپار یا دستی تنظیمش کن تا وقتی ساکتی، صدای محیط وارد مکالمه نشه.</p>
          </div>
          <StudioConsole/>
        </section>

        <section className={s.split} id="screen">
          <div className={s.copy}>
            <span>SCREEN SHARE</span>
            <h2>از ریزترین نوشته تا سریع‌ترین حرکت</h2>
            <p>روی ویندوز یک پنجره یا کل نمایشگر رو با صدا به اشتراک بذار. برای مرور کد، وضوح متن رو انتخاب کن. برای بازی، تصویر رو تا <bdi>4K</bdi> با ۶۰ فریم در ثانیه پخش کن.</p>
            <p>روی سخت‌افزار سازگار، کارت گرافیک فشرده‌سازی <bdi>H.264</bdi> رو انجام می‌ده. می‌تونی نرخ ارسال رو با سرعت اینترنتت تنظیم کنی و موقع چت، پخش رو توی پنجرهٔ شناور ببینی.</p>
          </div>
          <ShareScreen/>
        </section>

        <section className={s.split} id="chat">
          <div className={s.copy}>
            <span>CHAT & DIRECT MESSAGES</span>
            <h2>حرفی که وسط بازی جا موند</h2>
            <p>کلیپ دور آخر رو توی چت گروهی بفرست، روی همون پیام جواب بده و ساعت بازی بعدی رو سنجاق کن. با جست‌وجو و منشن‌ها، بین فایل‌ها، لینک‌ها و پیام‌های صوتی راحت‌تر چیزی رو که می‌خوای پیدا می‌کنی.</p>
            <p>برای گپ دونفره، از فهرست دوستان پیام خصوصی بفرست یا مستقیم تماس صوتی و تصویری بگیر.</p>
          </div>
          <Chat/>
        </section>

        <section className={s.split} id="music">
          <div className={s.copy}>
            <span>SIQOTIFY · BETA</span>
            <h2>یک آهنگ برای همهٔ کانال</h2>
            <p>افزونهٔ سیکوتیفای رو نصب کن، اسم آهنگ یا خواننده رو به فارسی یا انگلیسی جست‌وجو کن و قطعه رو به صف مشترک بفرست. هر کس دیرتر برسه، از همون جایی می‌شنوه که بقیه هستن.</p>
            <p>میزبان و مدیر پخش رو کنترل می‌کنن. تو می‌تونی فقط برای خودت صدا رو کم کنی، متن آهنگ رو بخونی و پلی‌لیست شخصی بسازی. با بستن پنل هم موسیقی ادامه داره.</p>
          </div>
          <Music/>
        </section>
        <section className={s.split}>
          <div className={s.copy}>
            <span>PROFILES & SOUNDS</span>
            <h2>رنگ و صدای خودت رو پیدا کن</h2>
            <p>برای پروفایلت بنر، قاب آواتار و افکت انتخاب کن. توی استودیوی گرادیان رنگ‌های محیط رو کنار هم بذار و نتیجه رو همون لحظه ببین.</p>
            <p>صداهای کوتاه گروهت رو به ساندبورد سرور اضافه کن و وسط تماس پخش کن. اینجا هم می‌تونی چند صدای خود سیکورد رو امتحان کنی.</p>
          </div>
          <Profile/>
        </section>
        <section className={s.split}>
          <div className={s.copy}>
            <span>VOICE NETWORK</span>
            <h2>وقتی اینترنت نوسان داره</h2>
            <p>از پنل اتصال، پینگ و میزان از دست رفتن بسته‌ها رو ببین. حالت <bdi>Low-Ping</bdi> صدای گفتار رو با ۳۲ کیلوبیت بر ثانیه می‌فرسته. برای جزئیات بیشتر، <bdi>High-Fidelity</bdi> تا ۹۶ کیلوبیت در اختیارت می‌ذاره.</p>
            <p>با فعال کردن <bdi>RED</bdi> بخشی از صدا دوباره همراه بستهٔ بعدی فرستاده می‌شه تا وقفه‌های کوتاه مکالمه کمتر بشن.</p>
          </div>
          <Network/>
        </section>
        <section className={s.split}>
          <div className={s.copy}>
            <span>WINDOWS</span>
            <h2>پنجره بسته می‌شه، تماس ادامه داره</h2>
            <p>با <bdi>Move to tray</bdi> پنجرهٔ سیکورد رو از جلوی بازی کنار ببر. موتور صدای ویندوز مستقل از رابط کاربری اجرا می‌شه و توی تماس می‌مونی.</p>
            <p>وقتی تماس یا دانلود به‌روزرسانی در جریان نیست، برنامه می‌تونه اجرای رابط کاربری رو تا برگشتنت متوقف کنه تا حافظهٔ کمتری اشغال بشه.</p>
          </div>
          <WindowsTray/>
        </section>
        <section className={s.split} id="mobile">
          <div className={s.copy}>
            <span>ANDROID & WEB</span>
            <h2>تماس توی جیبته</h2>
            <p>روی اندروید از نوار اعلان میکروفون رو ببند یا از تماس خارج شو. صفحهٔ گوشی رو با اجازهٔ خودت به اشتراک بذار و برای تماس‌های ورودی بعد از بستن برنامه، <bdi>Calls when closed</bdi> رو فعال کن.</p>
            <p>روی آیفون، سیکورد رو با سافاری باز کن و از منوی اشتراک‌گذاری، <bdi>Add to Home Screen</bdi> رو بزن.</p>
            <a className={s.secondary} href={apk} download><Smartphone/>دانلود اندروید</a>
          </div>
          <MobileChat/>
        </section>
        <section className={s.end} id="downloads">
          <div className={s.copy}>
            <span>SIQORD FOR WINDOWS</span>
            <h2>کدوم نسخه رو نصب می‌کنی؟</h2>
          </div>
          <div className={s.builds}>
            <div>
              <h3>نسخهٔ جدید <bdi>Beta v{beta || "1.0.0"}</bdi></h3>
              <p>برای امتحان کردن قابلیت‌های تازه مثل افزونه‌ها و پخش گروهی سیکوتیفای.</p>
              {beta ? <a className={s.primary} href={setup(beta)} download><MonitorDown/>دانلود نصب‌کنندهٔ بتا</a> :
                <span className={s.pending}>نصب‌کنندهٔ جدید هنوز منتشر نشده</span>}
            </div>
            <div>
              <h3>نسخهٔ قبلی <bdi>Stable v{stable}</bdi></h3>
              <p>نسخهٔ پایدار برای تماس، چت و اشتراک صفحه، بدون قابلیت‌های جدید بتا.</p>
              <a className={s.secondary} href={setup(stable)} download><MonitorDown/>دانلود نصب‌کنندهٔ پایدار</a>
            </div>
          </div>
          <button className={s.web} onClick={enter}>ادامه در مرورگر، بدون نصب<ArrowLeft/></button>
        </section>
        <footer className={s.footer}><a href="#top"><Wordmark/></a><span dir="ltr">Designed by Clark · 2026</span><a href="#top">بازگشت به بالا</a></footer>
      </main>
      <dialog ref={dialog} className={s.modal} dir="ltr" lang="en" aria-labelledby="siq-auth-title"
        onClose={() => setSigningIn(false)} onClick={e => { if (e.target === e.currentTarget) e.currentTarget.close(); }}>
        <button className={s.close} aria-label="Close" onClick={() => dialog.current?.close()}><X/></button>
        {signingIn && <AuthView {...auth} embedded/>}
      </dialog>
    </div>;
}
