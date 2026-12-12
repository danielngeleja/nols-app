import { useCallback,useEffect,useRef,useState } from "react";
import { AppState } from "react-native";
import { actOnLongStay,fetchLongStay,fetchLongStays,isStayRef,type StayAction,type StayDetail,type StayItem,type StayScope } from "./ownerLongStays";
export function useOwnerLongStays(token:string|null,initialRef?:string){
 const [scope,setScope]=useState<StayScope>("open"),[selected,setSelected]=useState<string|null>(initialRef&&isStayRef(initialRef)?initialRef:null);
 const [items,setItems]=useState<StayItem[]>([]),[detail,setDetail]=useState<StayDetail|null>(null),[loading,setLoading]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(""),[needsRefresh,setNeedsRefresh]=useState(false);
 const revision=useRef(0),mutating=useRef(false),fetching=useRef(false);
 const load=useCallback(async(background=false)=>{
  if(!token||mutating.current||(background&&fetching.current))return;
  const request=++revision.current;fetching.current=true;if(!background)setLoading(true);
  try{if(selected){const value=await fetchLongStay(token,selected);if(request===revision.current)setDetail(value);}else{const value=await fetchLongStays(token,scope);if(request===revision.current)setItems(value);}
   if(request===revision.current){setError("");setNeedsRefresh(false);}
  }catch(cause){if(request===revision.current)setError(cause instanceof Error?cause.message:"Could not load long stays.");}
  finally{if(request===revision.current){setLoading(false);fetching.current=false;}}
 },[token,scope,selected]);
 useEffect(()=>{mutating.current=false;setBusy(false);setSelected(initialRef&&isStayRef(initialRef)?initialRef:null);},[token,initialRef]);
 useEffect(()=>{++revision.current;setItems([]);setDetail(null);setError("");setNeedsRefresh(false);void load();return()=>{++revision.current;fetching.current=false;};},[load]);
 useEffect(()=>{
  if(!token)return;let active=AppState.currentState!=="background"&&AppState.currentState!=="inactive";
  const subscription=AppState.addEventListener("change",state=>{active=state==="active";if(active)void load(true);});
  const timer=setInterval(()=>{if(active)void load(true);},20000);
  return()=>{clearInterval(timer);subscription.remove();};
 },[token,load]);
 const perform=async(action:StayAction,body:Record<string,unknown>={})=>{
  if(!token||!detail||mutating.current||needsRefresh)return false;
  mutating.current=true;fetching.current=false;const request=++revision.current;setLoading(false);setBusy(true);setError("");
  try{
   await actOnLongStay(token,detail,action,body);
   if(request!==revision.current)return false;
   setNeedsRefresh(true);
   const updated=await fetchLongStay(token,detail.ref);
   if(request!==revision.current)return false;
   setDetail(updated);setNeedsRefresh(false);return true;
  }catch(cause){if(request===revision.current){setError(cause instanceof Error?cause.message:"The update could not be confirmed. Refresh before retrying.");if((cause as any)?.requiresRefresh)setNeedsRefresh(true);}return false;}
  finally{if(request===revision.current){mutating.current=false;setBusy(false);}}
 };
 return{scope,setScope,selected,open:(ref:string)=>{if(!mutating.current&&isStayRef(ref))setSelected(ref);},back:()=>{if(!mutating.current)setSelected(null);},items,detail,loading,busy,error,setError,needsRefresh,load,perform};
}
