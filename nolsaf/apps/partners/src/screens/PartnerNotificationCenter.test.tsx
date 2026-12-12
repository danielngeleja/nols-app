import { beforeEach, expect, it, vi } from "vitest";
const h=vi.hoisted(()=>({states:[] as any[],deps:[] as any[],effects:[] as any[],si:0,ei:0,inbox:{} as any,close:vi.fn(),count:vi.fn(),open:vi.fn()}));
vi.mock("react",()=>({useState:(initial:any)=>{const i=h.si++;if(!(i in h.states))h.states[i]=initial;return[h.states[i],(value:any)=>{h.states[i]=typeof value==="function"?value(h.states[i]):value;}];},useEffect:(fn:any,deps:any[])=>{const i=h.ei++;if(!h.deps[i]||deps.some((v,n)=>v!==h.deps[i][n])){h.deps[i]=deps;h.effects.push(fn);}}}));
vi.mock("react/jsx-runtime",()=>({jsx:(type:any,props:any)=>({type,props}),jsxs:(type:any,props:any)=>({type,props})}));
vi.mock("react-native",()=>({ActivityIndicator:"ActivityIndicator",Linking:{openURL:h.open},Modal:"Modal",Platform:{OS:"android"},Pressable:"Pressable",ScrollView:"ScrollView",RefreshControl:"RefreshControl",StyleSheet:{create:(s:any)=>s},Text:"Text",TextInput:"TextInput",View:"View"}));
vi.mock("react-native-safe-area-context",()=>({SafeAreaView:"SafeAreaView"}));
vi.mock("lucide-react-native",()=>Object.fromEntries(["ArrowLeft","ArrowUpRight","Bell","Building2","CalendarCheck","CalendarRange","PartyPopper","Check","CheckCheck","ChevronRight","Layers","RefreshCw","Search","Trash2","Wallet","X"].map(n=>[n,n])));
vi.mock("@nolsaf/native-ui",()=>({apiRequest:vi.fn()}));
vi.mock("../auth",()=>({useAuth:()=>({token:"session"})}));
vi.mock("../lib/env",()=>({env:{apiUrl:"http://localhost:4000",webUrl:"http://localhost:3000"}}));
vi.mock("../usePartnerInbox",()=>({usePartnerInbox:()=>h.inbox}));
vi.mock("./OwnerManageSheet",()=>({OwnerManageSheet:"OwnerManageSheet"}));
vi.mock("./property/PropertyWizardScreen",()=>({PropertyWizardScreen:"PropertyWizardScreen"}));
vi.mock("./OwnerLongStaysScreen",()=>({OwnerLongStaysScreen:"OwnerLongStaysScreen"}));
vi.mock("./OperatorNotificationClaim",()=>({OperatorNotificationClaim:"OperatorNotificationClaim"}));
import { PartnerNotificationCenter } from "./PartnerNotificationCenter";
const note={id:"7",title:"Listing approved",body:"Your listing is ready.",createdAt:"2026-12-11T12:00:00Z",unread:true,meta:{kind:"property_approved",propertyId:17}};
let tree:any;
let role: "agent" | "owner" = "owner";
function render(){h.si=h.ei=0;tree=PartnerNotificationCenter({visible:true,onClose:h.close,onCount:h.count,role});h.effects.splice(0).forEach(fn=>fn());}
function nodes(node=tree):any[]{if(!node||typeof node!=="object")return[];if(Array.isArray(node))return node.flatMap(value=>nodes(value));return[node,...nodes(node.props?.children??null)];}
function control(label:string){return nodes().find(n=>n.props?.accessibilityLabel===label)?.props;}
beforeEach(()=>{role="owner";h.states=[];h.deps=[];h.effects=[];h.close.mockReset();h.open.mockReset();h.open.mockResolvedValue(undefined);h.inbox={tab:"unread",setTab:vi.fn(),items:[note],total:1,unread:1,page:1,loading:false,busy:false,error:null,setError:vi.fn(),syncedAt:note.createdAt,load:vi.fn(),mutate:vi.fn().mockResolvedValue(true)};render();render();});
it("opens the full update without silently changing its read state",()=>{
 control("Open notification: Listing approved").onPress();render();expect(control("Mark this update as read")).toBeDefined();expect(h.inbox.mutate).not.toHaveBeenCalled();expect(control("Delete read update")).toBeUndefined();
});
it("opens the notification's exact property inside the app without a browser",async()=>{
 control("Open notification: Listing approved").onPress();render();await control("View property").onPress();
 await Promise.resolve();render();expect(h.open).not.toHaveBeenCalled();expect(h.inbox.mutate).toHaveBeenCalledWith("read",note);
 const property=nodes().find(n=>n.type==="OwnerManageSheet").props;expect(property.visible).toBe(true);expect(property.propertyId).toBe(17);
 expect(nodes().some(n=>typeof n.props?.children==="string"&&n.props.children.includes("You may need to sign in"))).toBe(false);
 property.onEdit(17);render();expect(nodes().find(n=>n.type==="PropertyWizardScreen").props.propertyId).toBe(17);
});
it("requires confirmation before deleting a read update",async()=>{
 h.inbox.items=[{...note,unread:false}];h.inbox.tab="viewed";render();render();control("Open notification: Listing approved").onPress();render();control("Delete read update").onPress();render();expect(h.inbox.mutate).not.toHaveBeenCalled();await control("Confirm delete notification").onPress();await Promise.resolve();expect(h.inbox.mutate).toHaveBeenCalledWith("delete",expect.objectContaining({id:"7",unread:false}));
});
it("keeps pagination reachable when a local search has no matches",()=>{
 h.inbox.total=65;render();control("Search loaded notifications").onChangeText("nothing");render();expect(control("Load more notifications")).toBeDefined();control("Load more notifications").onPress();expect(h.inbox.load).toHaveBeenCalledWith(2);
});
it("does not mark a record as read when opening the website fails",async()=>{
 h.inbox.items=[{...note,meta:{kind:"owner_payout_disbursed",actionUrl:"/owner/revenue/receipts/42"}}];render();h.open.mockRejectedValue(new Error("Cannot open"));control("Open notification: Listing approved").onPress();render();await control("View receipt").onPress();await Promise.resolve();expect(h.inbox.mutate).not.toHaveBeenCalled();expect(h.inbox.setError).toHaveBeenCalledWith(expect.stringContaining("Could not open"));
});

it("opens a long-stay update in the native reservation workspace",async()=>{
 h.inbox.items=[{...note,meta:{kind:"long_stay_reservation_received",tenancyRef:"tn_0123456789abcdefghijkl"}}];render();control("Open notification: Listing approved").onPress();render();await control("Review reservation").onPress();await Promise.resolve();render();expect(h.open).not.toHaveBeenCalled();expect(nodes().find(n=>n.type==="OwnerLongStaysScreen").props.initialRef).toBe("tn_0123456789abcdefghijkl");
});

it.each(["agent_payout_approved", "agent_payout_rejected", "agent_payout_disbursed"])("opens %s inside the app and retains the exact balance target", async kind => {
 role="agent";h.inbox.items=[{...note,meta:{notificationKind:kind,tourBookingId:12,bookingCode:"TOUR-12"}}];render();
 control("Open notification: Listing approved").onPress();render();await control("View payout claim").onPress();render();
 expect(h.open).not.toHaveBeenCalled();expect(h.inbox.mutate).toHaveBeenCalledWith("read",h.inbox.items[0]);
 const view=nodes().find(n=>n.type==="OperatorNotificationClaim");expect(view.props.target).toMatchObject({kind:"balance",tourBookingId:12,bookingCode:"TOUR-12"});
 expect(nodes().some(n=>typeof n.props?.children==="string"&&n.props.children.includes("You may need to sign in"))).toBe(false);
 view.props.onBack();render();expect(nodes().some(n=>n.type==="OperatorNotificationClaim")).toBe(false);expect(control("View payout claim")).toBeDefined();
});
it("opens a paid advance using its transaction id rather than the trip balance",async()=>{
 role="agent";h.inbox.items=[{...note,meta:{kind:"agent_payout_disbursed",tourBookingId:12,bookingCode:"TOUR-12",tranche:"ADVANCE",advanceId:32}}];render();control("Open notification: Listing approved").onPress();render();await control("View advance claim").onPress();render();expect(h.open).not.toHaveBeenCalled();expect(nodes().find(n=>n.type==="OperatorNotificationClaim").props.target).toMatchObject({kind:"advance",tourBookingId:12,advanceId:32});
});
