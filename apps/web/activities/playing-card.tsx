import { memo } from "react";
import * as deck from "@letele/playing-cards";
export const rank=["2","3","4","5","6","7","8","9","10","J","Q","K","A"];
export const Face=memo(function Face({id}:{id:number}){
  const Art=deck["SHCD"[Math.floor(id/13)]+rank[id%13].toLowerCase()];
  return <span className="paper" aria-hidden="true">
    <span className="front"><Art width="100%" height="100%"/></span>
    <span className="back"/>
  </span>;
});
