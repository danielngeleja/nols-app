import { beforeEach,expect,it,vi } from "vitest";
const h=vi.hoisted(()=>({states:[] as any[],refs:[] as any[],callbacks:[] as any[],deps:[] as any[],effects:[] as any[],cleanups:[] as any[],si:0,ri:0,ci:0,ei:0,read:vi.fn(),properties:vi.fn(),print:vi.fn()}));
vi.mock("react",()=>({useState:(initial:any)=>{const i=h.si++;if(!(i in h.states))h.states[i]=typeof initial==="function"?initial():initial;return[h.states[i],(value:any)=>{h.states[i]=typeof value==="function"?value(h.states[i]):value;}];},useRef:(initial:any)=>h.refs[h.ri++]??={current:initial},useMemo:(fn:any)=>fn(),useCallback:(fn:any,deps:any[])=>{const i=h.ci++;if(!h.callbacks[i]||deps.some((v,n)=>v!==h.callbacks[i].deps[n]))h.callbacks[i]={fn,deps};return h.callbacks[i].fn;},useEffect:(fn:any,deps:any[])=>{const i=h.ei++;if(!h.deps[i]||deps.some((v,n)=>v!==h.deps[i][n])){h.deps[i]=deps;h.effects.push(()=>{h.cleanups[i]?.();h.cleanups[i]=fn();});}}}));
vi.mock("react/jsx-runtime",()=>({jsx:(type:any,props:any)=>({type,props}),jsxs:(type:any,props:any)=>({type,props}),Fragment:"Fragment"}));
vi.mock("@nolsaf/native-ui",()=>({AppButton:"AppButton",AppText:"AppText",MiniTrendChart:"MiniTrendChart",StateView:"StateView",StatCard:"StatCard",StatusBadge:"StatusBadge",apiRequest:vi.fn(),colors:{accent:{},brand:{},chart:{}},radius:{},spacing:{}}));
vi.mock("react-native",()=>({ActivityIndicator:"ActivityIndicator",Linking:{openURL:vi.fn()},Modal:"Modal",Platform:{OS:"android"},Pressable:"Pressable",ScrollView:"ScrollView",StyleSheet:{create:(value:any)=>value,hairlineWidth:0.5},TextInput:"TextInput",View:"View"}));
vi.mock("lucide-react-native",()=>Object.fromEntries(["ArrowLeft","BarChart3","BedDouble","Building2","CalendarDays","ChevronLeft","ChevronRight","Coins","Check","X","Download","Printer","RefreshCw","SlidersHorizontal","TrendingUp","Users"].map(n=>[n,n])));
vi.mock("../auth",()=>({useAuth:()=>({token:"session"})}));
vi.mock("../lib/env",()=>({env:{apiUrl:"http://localhost:4000",webUrl:""}}));
vi.mock("../lib/saveReportCsv",()=>({saveReportCsv:vi.fn()}));
vi.mock("./ExternalStayReview",()=>({externalSourceLabel:String}));
vi.mock("../ownerReports",async original=>({...await original<typeof import("../ownerReports")>(),fetchOwnerReportProperties:h.properties,fetchOwnerReportPrintToken:h.print}));
vi.mock("../reportWorkspace",async original=>({...await original<typeof import("../reportWorkspace")>(),readReportTab:h.read}));
import { OwnerReportsScreen } from "./OwnerReportsScreen";
let tree:any;
function render(){h.si=h.ri=h.ci=h.ei=0;tree=OwnerReportsScreen({});h.effects.splice(0).forEach(fn=>fn());}
function nodes(node=tree):any[]{if(!node||typeof node!=="object")return[];if(Array.isArray(node))return node.flatMap(value=>nodes(value));return[node,...nodes(node.props?.children??null)];}
function control(label:string){return nodes().find(node=>node.props?.accessibilityLabel===label)?.props;}
async function settle(){render();await new Promise(resolve=>setImmediate(resolve));render();}
beforeEach(()=>{h.states=[];h.refs=[];h.callbacks=[];h.deps=[];h.effects=[];h.cleanups=[];h.read.mockReset();h.properties.mockReset();h.properties.mockResolvedValue([{id:7,title:"Hotel"}]);h.read.mockImplementation((_token:string,tab:string)=>Promise.resolve(tab==="overview"?{kpis:{gross:0,net:0,bookings:0,nights:0,adr:0},series:[],status:[],topProperties:[]}:{series:[],byProperty:[],table:[]}));});
it("loads only the active section and reuses a cached report",async()=>{
  await settle();expect(h.read).toHaveBeenCalledTimes(1);expect(h.read.mock.calls[0][1]).toBe("overview");
  control("Revenue report").onPress();await settle();expect(h.read).toHaveBeenCalledTimes(2);
  control("Overview report").onPress();await settle();expect(h.read).toHaveBeenCalledTimes(2);
});
it("applies draft filter changes only after Apply filters",async()=>{
  await settle();control("Change report filters").onPress();render();
  control("Group report by week").onPress();render();
  expect(h.read).toHaveBeenCalledTimes(1);
  nodes().find(node=>node.type==="AppButton"&&node.props.title==="Apply filters").props.onPress();await settle();
  expect(h.read).toHaveBeenCalledTimes(2);expect(h.read.mock.calls[1][2].groupBy).toBe("week");
});
it("keeps a failed section separate from a previously loaded overview",async()=>{
  await settle();h.read.mockRejectedValueOnce(new Error("Revenue offline"));control("Revenue report").onPress();await settle();
  expect(nodes().some(node=>node.type==="StateView"&&node.props.message==="Revenue offline")).toBe(true);
  control("Overview report").onPress();await settle();
  expect(nodes().some(node=>node.type==="StateView"&&node.props.message==="Revenue offline")).toBe(false);
  expect(h.read).toHaveBeenCalledTimes(2);
});
