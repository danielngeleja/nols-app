import { getErrorMessage } from "@nolsaf/native-ui";
import { useCallback, useEffect, useRef, useState } from "react";
import { AppState } from "react-native";
import { configureOperatorPush, listenOperatorPush, type PushState } from "./operatorPush";
export function useOperatorPush(token:string|null,onOpen:(id:number)=>void){
 const [status,setStatus]=useState<PushState>("checking"),[error,setError]=useState<string|null>(null),[busy,setBusy]=useState(false);
 const revision=useRef(0),callback=useRef(onOpen),working=useRef(false);callback.current=onOpen;
 const refresh=useCallback(async(ask=false)=>{if(!token||working.current)return;const current=revision.current;working.current=true;setBusy(true);setError(null);try{const next=await configureOperatorPush(token,ask,()=>revision.current===current);if(current===revision.current)setStatus(next);}catch(failure){if(current===revision.current)setError(getErrorMessage(failure,"Device notifications could not connect. Retry when your connection returns."));}finally{if(current===revision.current){working.current=false;setBusy(false);}}},[token]);
 useEffect(()=>{++revision.current;working.current=false;setStatus("checking");void refresh();const stop=listenOperatorPush(id=>callback.current(id));const sub=AppState.addEventListener("change",state=>{if(state==="active")void refresh();});return()=>{++revision.current;working.current=false;stop();sub.remove();};},[refresh]);
 return{status,error,busy,enable:()=>void refresh(true),refresh:()=>void refresh()};
}
