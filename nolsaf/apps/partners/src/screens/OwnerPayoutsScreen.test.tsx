import { afterEach,beforeEach,expect,it,vi } from "vitest";
const h=vi.hoisted(()=>({states:[] as any[],refs:[] as any[],callbacks:[] as any[],deps:[] as any[],effects:[] as any[],cleanups:[] as any[],si:0,ri:0,ci:0,ei:0,read:vi.fn(),ledger:vi.fn(),start:vi.fn(),confirm:vi.fn()}));
vi.mock("react",()=>({useState:(initial:any)=>{const i=h.si++;if(!(i in h.states))h.states[i]=typeof initial==="function"?initial():initial;return[h.states[i],(v:any)=>{h.states[i]=typeof v==="function"?v(h.states[i]):v;}];},useRef:(v:any)=>h.refs[h.ri++]??={current:v},useCallback:(fn:any,deps:any[])=>{const i=h.ci++;if(!h.callbacks[i]||deps.some((v,n)=>v!==h.callbacks[i].deps[n]))h.callbacks[i]={fn,deps};return h.callbacks[i].fn;},useEffect:(fn:any,deps:any[])=>{const i=h.ei++;if(!h.deps[i]||deps.some((v,n)=>v!==h.deps[i][n])){h.deps[i]=deps;h.effects.push(()=>{h.cleanups[i]?.();h.cleanups[i]=fn();});}}}));
vi.mock("react/jsx-runtime",()=>({jsx:(type:any,props:any)=>({type,props}),jsxs:(type:any,props:any)=>({type,props})}));
vi.mock("@nolsaf/native-ui",()=>({AppButton:"AppButton",AppInput:"AppInput",AppText:"AppText",colors:{brand:{},accent:{}},spacing:{},radius:{},getErrorMessage:(e:any)=>e.message,nativePasskeysSupported:()=>false,formatPasskeyError:(e:any)=>e.message,signInWithNativePasskey:vi.fn(),signNativePasskeyChallenge:vi.fn()}));
vi.mock("react-native",()=>({ActivityIndicator:"ActivityIndicator",Alert:{alert:vi.fn()},AppState:{currentState:"active",addEventListener:()=>({remove:vi.fn()})},Linking:{openURL:vi.fn()},Platform:{OS:"android"},Pressable:"Pressable",RefreshControl:"RefreshControl",ScrollView:"ScrollView",StyleSheet:{create:(v:any)=>v,hairlineWidth:0.5},View:"View"}));
vi.mock("lucide-react-native",()=>Object.fromEntries(["ArrowDownLeft","ArrowLeft","CalendarRange","ExternalLink","FileText","ArrowUpRight","Check","ChevronDown","ChevronRight","Clock3","Landmark","LockKeyhole","RefreshCw","ShieldCheck","Wallet"].map(n=>[n,n])));
vi.mock("../auth",()=>({useAuth:()=>({token:"session",user:{id:7},adoptSession:vi.fn(),signOut:vi.fn()})}));
vi.mock("../lib/env",()=>({env:{apiUrl:"http://localhost:4000",webUrl:""}}));
vi.mock("../ownerPayouts",async original=>({...await original<typeof import("../ownerPayouts")>(),loadOwnerPayouts:h.read,loadOwnerPayoutLedger:h.ledger,startWithdrawal:h.start,confirmWithdrawal:h.confirm}));
vi.mock("./PayoutWorkspace",()=>({PayoutOverview:"PayoutOverview",PayoutAccountRow:"PayoutAccountRow",PayoutSupportLinks:"PayoutSupportLinks",payoutMoney:(v:any)=>v==null?"—":`TZS ${v}`}));
vi.mock("./OwnerPayoutDestination",()=>({OwnerPayoutDestination:"OwnerPayoutDestination"}));
vi.mock("./OwnerPayoutDocuments",()=>({LegacyPayoutClaims:"LegacyPayoutClaims",PayoutDocumentViewer:"PayoutDocumentViewer"}));
vi.mock("./OwnerLongStaysScreen",()=>({OwnerLongStaysScreen:"OwnerLongStaysScreen"}));
import { OwnerPayoutsScreen } from "./OwnerPayoutsScreen";
let tree:any;
function render(){h.si=h.ri=h.ci=h.ei=0;tree=OwnerPayoutsScreen({onBack:vi.fn(),onSecurity:vi.fn()});h.effects.splice(0).forEach(fn=>fn());}
function nodes(node=tree):any[]{if(!node||typeof node!=="object")return[];if(Array.isArray(node))return node.flatMap(n=>nodes(n));return[node,...nodes(node.props?.children??null)];}
async function settle(){render();await Promise.resolve();await Promise.resolve();render();}
beforeEach(()=>{h.states=[];h.refs=[];h.callbacks=[];h.deps=[];h.effects=[];h.cleanups=[];h.read.mockReset();h.ledger.mockReset();h.start.mockReset();h.confirm.mockReset();h.read.mockResolvedValue({ledger:{enabled:false,releases:[]},destination:"M-Pesa •••370",previousDestinations:[],activeUsableFrom:null,accountUnavailable:false});});
afterEach(()=>{h.cleanups.forEach(fn=>fn?.());});
it("retains native payout account management while tracking is disabled",async()=>{
 await settle();expect(nodes().find(n=>n.type==="PayoutOverview").props.ledger.enabled).toBe(false);nodes().find(n=>n.type==="PayoutAccountRow").props.onEdit();render();expect(nodes().find(n=>n.type==="OwnerPayoutDestination").props.current).toBe("M-Pesa •••370");expect(h.start).not.toHaveBeenCalled();expect(h.confirm).not.toHaveBeenCalled();
});
it("opens completed legacy statements without showing an invented empty transfer list",async()=>{
 await settle();nodes().find(n=>n.type==="PayoutSupportLinks").props.onStatements();render();expect(nodes().find(n=>n.type==="LegacyPayoutClaims").props.finished).toBe(true);expect(nodes().some(n=>n.props?.children==="No completed transfers yet.")).toBe(false);
});
it("keeps API errors visible rather than treating them as a zero balance or missing account",async()=>{
 h.read.mockRejectedValue(new Error("Offline"));await settle();expect(nodes().find(n=>n.type==="PayoutOverview").props.error).toBe("Offline");expect(nodes().some(n=>n.type==="PayoutAccountRow")).toBe(false);expect(h.start).not.toHaveBeenCalled();
});

it("opens long-stay tracking as a native screen without starting a withdrawal",async()=>{
 await settle();nodes().find(n=>n.type==="PayoutSupportLinks").props.onLongStays();render();expect(nodes().some(n=>n.type==="OwnerLongStaysScreen")).toBe(true);expect(h.start).not.toHaveBeenCalled();expect(h.confirm).not.toHaveBeenCalled();
});

it("keeps long-stay tracking accessible when the separate nightly payout API fails",async()=>{
 h.read.mockRejectedValue(new Error("Nightly ledger unavailable"));await settle();nodes().find(n=>n.type==="PayoutSupportLinks").props.onLongStays();render();expect(nodes().some(n=>n.type==="OwnerLongStaysScreen")).toBe(true);
});
