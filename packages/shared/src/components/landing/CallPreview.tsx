import { AudioLines, Mic, Music2, Signal } from "lucide-react";
import { Workspace } from "./Workspace";
import s from "./preview.module.css";

const shape = [2,3,1,7,5,8,2,12,16,10,19,12,6,9,3,2,4,8,15,12,19,16,10,7,11,6,3,4,2,1,6,8,4,2];

export function CallPreview() {
  return <div dir="ltr" className={s.stage}>
    <div className={s.chrome}>
      <span><AudioLines/>siqord</span>
      <span><Signal/> Voice Connected</span>
      <span>—　 □　 ×</span>
    </div>
    <Workspace hero/>
    <div className={s.monitor}>
      <div><Mic/><strong>SIQ AI</strong><small>Ultra</small></div>
      <div className={s.wave}>
        {shape.map((height, index) => <i key={index} style={{height: height * 5 + "%", animationDelay: -index * .13 + "s"}}/>)}
      </div>
    </div>
    <div className={s.sound}>
      <div className={s.art}><AudioLines/></div>
      <div>
        <span><Music2/> Siqotify</span>
        <strong>Tehran Nights</strong>
        <div className={s.progress}/>
      </div>
    </div>
  </div>;
}
