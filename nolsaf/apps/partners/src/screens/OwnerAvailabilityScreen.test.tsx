import { beforeEach, expect, it, vi } from "vitest";
const h=vi.hoisted(()=>({states:[] as any[],refs:[] as any[],deps:[] as any[],callbacks:[] as any[],effects:[] as any[],cleanups:[] as any[],si:0,ri:0,ei:0,ci:0,api:vi.fn(),calendar:vi.fn(),summary:vi.fn()}));
vi.mock("react",()=>({useState:(initial:any)=>{const i=h.si++;if(!(i in h.states))h.states[i]=typeof initial==="function"?initial():initial;return[h.states[i],(v:any)=>{h.states[i]=typeof v==="function"?v(h.states[i]):v;}];},useRef:(initial:any)=>h.refs[h.ri++]??={current:initial},useMemo:(fn:any)=>fn(),useCallback:(fn:any,deps:any[])=>{const i=h.ci++;const old=h.callbacks[i];if(!old||deps.some((value,index)=>value!==old.deps[index]))h.callbacks[i]={fn,deps};return h.callbacks[i].fn;},useEffect:(fn:any,deps:any[])=>{const i=h.ei++;if(!h.deps[i]||deps.some((value,index)=>value!==h.deps[i][index])){h.deps[i]=deps;h.effects.push(()=>{h.cleanups[i]?.();h.cleanups[i]=fn();});}}}));
vi.mock("react/jsx-runtime",()=>({jsx:(type:any,props:any)=>({type,props}),jsxs:(type:any,props:any)=>({type,props}),Fragment:"Fragment"}));
vi.mock("@nolsaf/native-ui",()=>({AppText:"AppText",AppButton:"AppButton",StateView:"StateView",apiRequest:h.api,colors:{accent:{},brand:{}},spacing:{},radius:{}}));
vi.mock("react-native",()=>({ActivityIndicator:"ActivityIndicator",Alert:{alert:vi.fn()},Animated:{},Dimensions:{get:()=>({width:360,height:780})},Image:"Image",Modal:"Modal",Pressable:"Pressable",ScrollView:"ScrollView",TextInput:"TextInput",View:"View",StyleSheet:{create:(value:any)=>value,hairlineWidth:0.5}}));
vi.mock("lucide-react-native",()=>Object.fromEntries(["ChevronRight","ArrowLeft","BedDouble","Building2","CalendarDays","CalendarOff","Home","Layers","MoreHorizontal","Pencil","Plane","Plus","RefreshCw","Sparkles","Trash2","Umbrella","X"].map(name=>[name,name])));
vi.mock("../auth",()=>({useAuth:()=>({token:"session"})}));
vi.mock("./ExternalStayRecord",()=>({ExternalStayRecord:"ExternalStayRecord"}));
vi.mock("./ExternalStayReview",()=>({ExternalStayReview:"ExternalStayReview"}));
vi.mock("./ExternalBookingFields",()=>({ExternalBookingFields:"ExternalBookingFields"}));
vi.mock("../availabilityWorkspace",async original=>({...await original<typeof import("../availabilityWorkspace")>(),readAvailabilityCalendar:h.calendar,readAvailabilitySummary:h.summary}));
import { FloorPlanScreen, OwnerAvailabilityManageScreen } from "./OwnerAvailabilityScreen";
const property={id:7,title:"Hotel",status:"APPROVED",roomsSpec:[{roomType:"Double",roomCode:"DBL",roomsCount:3}]};
let tree:any;
function render(){h.si=h.ri=h.ei=h.ci=0;tree=OwnerAvailabilityManageScreen({property,token:"session",onBack:vi.fn()});h.effects.splice(0).forEach(fn=>fn());}
function nodes(node=tree):any[]{if(!node||typeof node!=="object")return[];if(Array.isArray(node))return node.flatMap(value=>nodes(value));return[node,...nodes(node.props?.children??null)];}
async function settle(){render();await new Promise(resolve=>setImmediate(resolve));render();}
beforeEach(()=>{h.states=[];h.refs=[];h.deps=[];h.callbacks=[];h.effects=[];h.cleanups=[];h.calendar.mockReset();h.summary.mockReset();h.calendar.mockResolvedValue({bookings:[],blocks:[]});h.summary.mockResolvedValue({summary:{totalRooms:3,totalBookedRooms:0,totalBlockedRooms:0,totalAvailableRooms:3},byRoomType:{}});});
it("refreshes inventory with the newly selected end date, not stale state",async()=>{
  await settle();const start=h.summary.mock.calls.at(-1)![2];
  const end=`${Number(start.slice(0,4))+1}-01-01`;
  nodes().find(node=>node.props?.title==="Select to date").props.onConfirm(end);
  await settle();expect(h.summary.mock.calls.at(-1)![3]).toBe(end);
});
it("uses the selected registered room code for inventory totals",async()=>{
  await settle();nodes().find(node=>node.props?.accessibilityLabel==="Scope: Double").props.onPress();await settle();
  expect(h.summary.mock.calls.at(-1)![4]).toBe("DBL");
});
it("keeps calendar failures distinct from an empty month",async()=>{
  h.calendar.mockRejectedValue(new Error("Calendar offline"));await settle();
  expect(JSON.stringify(tree)).toContain("Calendar offline");
  expect(JSON.stringify(tree)).not.toContain("No external records in this month and room scope.");
});

it("switches between saved floors without rebuilding the layout",async()=>{
  const room=(code:string)=>({id:code,code,name:code,amenities:[],capacity:{adults:2,children:0},pricePerNight:0,accessible:false});
  h.api.mockImplementation((path:string)=>Promise.resolve(path.endsWith("/layout")?{version:1,floors:[{id:"ground",label:"Ground",rooms:[room("G1")]},{id:"first",label:"First",rooms:[room("F1")]}]}:{rooms:[]}));
  const draw=()=>{h.si=h.ri=h.ei=h.ci=0;tree=FloorPlanScreen({property,token:"session",onBack:vi.fn()});h.effects.splice(0).forEach(fn=>fn());};
  draw();await new Promise(resolve=>setImmediate(resolve));draw();await new Promise(resolve=>setImmediate(resolve));draw();
  expect(nodes().some(node=>node.props?.accessibilityLabel==="Room G1, Not loaded")).toBe(true);
  nodes().find(node=>node.props?.accessibilityLabel==="Show First floor").props.onPress();draw();
  expect(nodes().some(node=>node.props?.accessibilityLabel==="Room F1, Not loaded")).toBe(true);
  expect(h.api.mock.calls.some(call=>call[1]?.method==="POST")).toBe(false);
});
