import { afterEach, beforeEach, expect, it, vi } from "vitest";
const h=vi.hoisted(()=>({states:[] as any[],refs:[] as any[],callbacks:[] as any[],deps:[] as any[],effects:[] as any[],cleanups:[] as any[],si:0,ri:0,ci:0,ei:0,read:vi.fn(),write:vi.fn(),count:vi.fn(),listeners:{} as Record<string,()=>void>,app:undefined as any,disconnect:vi.fn(),connect:vi.fn()}));
vi.mock("react",()=>({useState:(initial:any)=>{const i=h.si++;if(!(i in h.states))h.states[i]=typeof initial==="function"?initial():initial;return[h.states[i],(value:any)=>{h.states[i]=typeof value==="function"?value(h.states[i]):value;}];},useRef:(initial:any)=>h.refs[h.ri++]??={current:initial},useCallback:(fn:any,deps:any[])=>{const i=h.ci++;if(!h.callbacks[i]||deps.some((v,n)=>v!==h.callbacks[i].deps[n]))h.callbacks[i]={fn,deps};return h.callbacks[i].fn;},useEffect:(fn:any,deps:any[])=>{const i=h.ei++;if(!h.deps[i]||deps.some((v,n)=>v!==h.deps[i][n])){h.deps[i]=deps;h.effects.push(()=>{h.cleanups[i]?.();h.cleanups[i]=fn();});}}}));
vi.mock("react-native",()=>({AppState:{currentState:"active",addEventListener:(_event:string,cb:any)=>{h.app=cb;return{remove:vi.fn()};}},Platform:{OS:"android"}}));
vi.mock("socket.io-client",()=>({io:()=>({on:(event:string,callback:any)=>{h.listeners[event]=callback;},disconnect:h.disconnect,connect:h.connect})}));
vi.mock("./lib/env",()=>({env:{apiUrl:"http://localhost:4000"}}));
vi.mock("./partnerNotifications",async original=>({...await original<typeof import("./partnerNotifications")>(),fetchInbox:h.read,changeInbox:h.write}));
vi.mock("@nolsaf/native-ui",()=>({apiRequest:vi.fn()}));
import { usePartnerInbox, PartnerInbox } from "./usePartnerInbox";
const note={id:"7",title:"Booking",body:"Received",createdAt:"2026-12-11T12:00:00Z",unread:true,meta:{}};
let inbox:PartnerInbox,visible=true,token="session";
function render(){h.si=h.ri=h.ci=h.ei=0;inbox=usePartnerInbox(token,"owner",visible,h.count);h.effects.splice(0).forEach(fn=>fn());}
async function settle(){render();await Promise.resolve();await Promise.resolve();render();}
beforeEach(()=>{h.states=[];h.refs=[];h.callbacks=[];h.deps=[];h.effects=[];h.cleanups=[];h.listeners={};h.read.mockReset();h.write.mockReset();h.count.mockReset();h.disconnect.mockClear();h.connect.mockClear();h.read.mockResolvedValue({items:[note],total:1,totalUnread:1});h.write.mockResolvedValue({ok:true});visible=true;token="session";});
afterEach(()=>{h.cleanups.forEach(fn=>fn?.());vi.useRealTimers();});
it("loads a lightweight badge while closed, and the full inbox when opened",async()=>{
 visible=false;await settle();expect(h.read).toHaveBeenLastCalledWith("session","owner","unread",1,1);expect(h.count).toHaveBeenLastCalledWith(1);
 visible=true;await settle();expect(inbox.items).toEqual([note]);expect(inbox.unread).toBe(1);
});
it("discards an older unread response after switching to read",async()=>{
 let resolve:any;h.read.mockImplementationOnce(()=>new Promise(r=>{resolve=r;}));render();inbox.setTab("viewed");await settle();
 resolve({items:[{...note,id:"99"}],total:9,totalUnread:9});await settle();expect(inbox.tab).toBe("viewed");expect(inbox.items[0].id).toBe("7");expect(inbox.total).toBe(1);
});
it("keeps saved updates on refresh failure and makes an unknown badge explicit",async()=>{
 await settle();h.read.mockRejectedValue(new Error("Offline"));await inbox.load();render();expect(inbox.items).toEqual([note]);expect(inbox.error).toBe("Offline");expect(h.count).toHaveBeenLastCalledWith(null);
});
it("does not remove an unread update if the server rejects marking it read",async()=>{
 await settle();h.write.mockRejectedValue(new Error("Not saved"));h.read.mockRejectedValue(new Error("Offline"));expect(await inbox.mutate("read",note)).toBe(false);await settle();expect(inbox.items).toEqual([note]);
});
it("refreshes on realtime messages and resumes after foregrounding",async()=>{
 vi.useFakeTimers();await settle();const first=h.read.mock.calls.length;h.listeners["notification:new"]();h.listeners["notification:new"]();await vi.advanceTimersByTimeAsync(400);render();expect(h.read.mock.calls.length).toBe(first+1);
 h.app("background");h.listeners["notification:new"]();await vi.advanceTimersByTimeAsync(60000);expect(h.read.mock.calls.length).toBe(first+1);expect(h.disconnect).toHaveBeenCalled();
 h.app("active");await vi.advanceTimersByTimeAsync(400);expect(h.connect).toHaveBeenCalled();expect(h.read.mock.calls.length).toBe(first+2);
});
it("does not publish a completed write into a different login session",async()=>{
 await settle();let resolve:any;h.write.mockImplementationOnce(()=>new Promise(r=>{resolve=r;}));const pending=inbox.mutate("read",note);token="another-session";await settle();h.count.mockClear();resolve({ok:true});expect(await pending).toBe(false);expect(h.count).not.toHaveBeenCalledWith(0);
});
