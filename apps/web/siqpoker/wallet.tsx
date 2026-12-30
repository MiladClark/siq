import {useState} from "react";
import {Dialog} from "../activities/controls";
import {Chip} from "./chips";
import type {Command} from "../src/lib/games/siqpoker-engine";

type Entry={kind:"win"|"gift"|"exchange";amount:number;at:string;game?:string;name?:string};
export type Funds={coins:number;earned:number;exchangeNo:number;transactions:Entry[]};
export type Leader={name:string;earned:number};
type Props={wallet:Funds;available:number;leaders?:Leader[];busy:boolean;error:string;
  t:(en:string,fa:string)=>string;send:(cmd:Command)=>void;close:()=>void};
const fmt=(n:number)=>n.toLocaleString("en-US");
const games:Record<string,string>={monopoly:"Siqopoly",siqammon:"Siqte",siqhokm:"SiqHokm",siqpoker:"SiqPoker"};

export function Coin(){return <i className="siq-coin" aria-hidden="true">S</i>}

export function Shop({wallet:w,available,leaders,busy,error,t,send,close}:Props){
  const [tab,select]=useState(0);
  const [amount,set]=useState(Math.min(50,w.coins)||50);
  const [pending,track]=useState<number>();
  const valid=amount>0&&Number.isSafeInteger(amount)&&amount<=Math.min(1000000,w.coins);
  const receipt=pending!==undefined&&pending<w.exchangeNo&&w.transactions.find(e=>e.kind==="exchange");
  const labels=[t("Buy chips","خرید چیپ"),t("Activity","گردش حساب"),t("Top 5","برترین‌ها")];
  return <Dialog title={t("Game wallet","کیف پول بازی‌ها")} close={close}>
    <div className="balances">
      <div>SiqCoin<strong><Coin/>{fmt(w.coins)}</strong></div>
      <div>{t("Free chips","چیپ آزاد")}<strong><Chip color="gold"/>{fmt(available)}</strong></div>
    </div>
    <div className="shop-tabs">{labels.map((name,i)=><button key={i} aria-pressed={i===tab}
      disabled={busy} onClick={()=>{select(i);if(i===2)send({action:"standings"});}}>{name}</button>)}</div>
    {tab===0?<div className="shop">
      <label className="line">{t("Coins to spend","تعداد سکه")}<input aria-label="SiqCoin" type="number" min={1} max={Math.min(1000000,w.coins)} dir="ltr" value={amount||""}
        onChange={e=>{set(+e.target.value);track(undefined);}}/></label>
      <div className="presets">{[50,200,500,Math.min(w.coins,1000000)].map((n,i)=>
        <button type="button" key={i} disabled={!n||n>w.coins} onClick={()=>{set(n);track(undefined);}}>{i===3?t("Max","همه"):fmt(n)}</button>)}</div>
      <small>{t("1 SiqCoin buys 10 Master chips · One way · No cash value","هر سکه ۱۰ چیپ مستر می‌شه · تبدیل یک‌طرفه‌ست و ارزش پولی نداره")}</small>
      <button className="primary" disabled={busy||!valid} onClick={()=>{
        track(w.exchangeNo);send({action:"exchange",coins:amount,sequence:w.exchangeNo});
      }}>{t("Buy","خرید")} <bdi>{amount>0&&amount<=1000000?fmt(amount*10):0}</bdi> {t("Master chips","چیپ مستر")}</button>
      <div role="status">{receipt?<strong className="success">{t("Added to Master Poker","به مستر پوکر اضافه شد")} <bdi>+{fmt(receipt.amount*10)}</bdi></strong>:
        !valid&&<small>{t("Choose an amount within your balance","مبلغ رو متناسب با موجودی انتخاب کن")}</small>}</div>
      <section className="earn">
        <b>{t("100 SiqCoin per win in every game","هر برد در هر بازی ۱۰۰ سیک‌کوین")}</b>
        <small>{t("Every winning player gets the full reward, even against bots. In poker, each hand with a net profit counts as a win.","هر بازیکن برنده جایزهٔ کامل می‌گیره، حتی مقابل بات. در پوکر هر دست با سود خالص یک برد محسوب می‌شه")}</small>
        <small>{t("All games share your balance. For now, spend SiqCoin on Master Poker chips.","موجودی همهٔ بازی‌ها مشترکه. فعلاً با سیک‌کوین فقط می‌تونی چیپ مستر پوکر بخری")}</small>
      </section>
    </div>:tab===1?<div className="ledger">
      {!w.transactions.length&&<p>{t("Wins, exchanges and gifts will appear here.","بردها، خریدها و هدیه‌هات اینجا ثبت می‌شن")}</p>}
      {w.transactions.map((e,i)=><div key={i} className="line summary">
        <div>{e.kind==="gift"?<>{e.amount>0?t("From ","از "):t("To ","به ")}<bdi>{e.name}</bdi></>:e.kind==="win"?games[e.game!]:t("Chip purchase","خرید چیپ")}
          <small>{new Date(e.at).toLocaleString(t("en-US","fa-IR"),{month:"short",day:"numeric",hour:"2-digit",minute:"2-digit"})}</small></div>
        <bdi>{e.kind==="exchange"?<>−{fmt(e.amount)} <Coin/> → +{fmt(e.amount*10)} <Chip color="gold"/></>:
          <>{e.amount>0?"+":""}{fmt(e.amount)} {e.kind==="gift"?<Chip color="gold"/>:<Coin/>}</>}</bdi>
      </div>)}
    </div>:<>
      <small>{t("Server members ranked by lifetime coins won across all servers. Spending never lowers your rank.","رتبهٔ اعضای سرور بر اساس کل سکه‌های برد در همهٔ سرورهاست. خرید و هدیه رتبه رو عوض نمی‌کنه")}</small>
      {busy?<p>…</p>:leaders?.length?leaders.map((p,i)=><div className="line summary" key={i}>
        <bdi>{i+1} · {p.name}</bdi><bdi>{fmt(p.earned)} <Coin/></bdi></div>):<p>{t("No wins yet","هنوز بردی ثبت نشده")}</p>}
      <div className="line">{t("Your total","مجموع برد تو")}<bdi>{fmt(w.earned)} <Coin/></bdi></div>
    </>}
    {error&&<small role="alert">{t("Refresh your wallet and check your balance","کیف پول رو دوباره باز کن و موجودی رو بررسی کن")}</small>}
  </Dialog>;
}
