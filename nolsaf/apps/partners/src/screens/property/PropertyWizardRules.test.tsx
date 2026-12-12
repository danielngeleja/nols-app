import { afterEach,beforeEach,expect,it,vi } from "vitest";
const h=vi.hoisted(()=>({states:[] as any[],refs:[] as any[],callbacks:[] as any[],deps:[] as any[],effects:[] as any[],cleanups:[] as any[],si:0,ri:0,ci:0,ei:0,read:vi.fn(),save:vi.fn(),close:vi.fn(),alert:vi.fn()}));
vi.mock("react",()=>({useState:(initial:any)=>{const i=h.si++;if(!(i in h.states))h.states[i]=typeof initial==="function"?initial():initial;return[h.states[i],(v:any)=>{h.states[i]=typeof v==="function"?v(h.states[i]):v;}];},useRef:(v:any)=>h.refs[h.ri++]??={current:v},useCallback:(fn:any,deps:any[])=>{const i=h.ci++;if(!h.callbacks[i]||deps.some((v,n)=>v!==h.callbacks[i].deps[n]))h.callbacks[i]={fn,deps};return h.callbacks[i].fn;},useEffect:(fn:any,deps:any[])=>{const i=h.ei++;if(!h.deps[i]||deps.some((v,n)=>v!==h.deps[i][n])){h.deps[i]=deps;h.effects.push(()=>{h.cleanups[i]?.();h.cleanups[i]=fn();});}}}));
vi.mock("react/jsx-runtime",()=>({jsx:(type:any,props:any)=>({type,props}),jsxs:(type:any,props:any)=>({type,props})}));
vi.mock("@nolsaf/native-ui",()=>({AppButton:"AppButton",AppText:"AppText",apiRequest:h.read,colors:{brand:{}},radius:{},spacing:{},getErrorMessage:(e:any)=>e.message}));
vi.mock("react-native",()=>({ActivityIndicator:"ActivityIndicator",Alert:{alert:h.alert},AppState:{addEventListener:()=>({remove:vi.fn()})},KeyboardAvoidingView:"KeyboardAvoidingView",Linking:{openURL:vi.fn()},Modal:"Modal",Platform:{OS:"android"},Pressable:"Pressable",ScrollView:"ScrollView",StyleSheet:{create:(v:any)=>v},View:"View"}));
vi.mock("react-native-safe-area-context",()=>({SafeAreaView:"SafeAreaView"}));
vi.mock("lucide-react-native",()=>Object.fromEntries(["ArrowLeft","Check","ExternalLink","Save","X"].map(n=>[n,n])));
vi.mock("../../auth",()=>({useAuth:()=>({token:"session",user:{id:7}})}));
vi.mock("../../lib/env",()=>({env:{apiUrl:"http://localhost:4000",webUrl:""}}));
vi.mock("./propertyDraftStore",()=>({clearPropertyDraft:vi.fn(),loadPropertyDraft:vi.fn(),storePropertyDraft:vi.fn().mockResolvedValue(undefined)}));
vi.mock("./propertyApi",()=>({saveProperty:vi.fn(),submitProperty:vi.fn()}));
vi.mock("./saveHouseRules",()=>({saveHouseRules:h.save}));
vi.mock("./SavedPropertyDraftPicker",()=>({SavedPropertyDraftPicker:"SavedPropertyDraftPicker"}));
vi.mock("./steps/BasicsStep",()=>({BasicsStep:"BasicsStep"}));
vi.mock("./steps/ListingSetupStep",()=>({ListingSetupStep:"ListingSetupStep"}));
vi.mock("./steps/RoomsStep",()=>({RoomsStep:"RoomsStep"}));
vi.mock("./steps/ServicesStep",()=>({ServicesStep:"ServicesStep"}));
vi.mock("./steps/TotalsStep",()=>({TotalsStep:"TotalsStep"}));
vi.mock("./steps/PhotosStep",()=>({PhotosStep:"PhotosStep"}));
vi.mock("./steps/EventHireStep",()=>({EventHireStep:"EventHireStep"}));
vi.mock("./steps/ReviewStep",()=>({ReviewStep:"ReviewStep"}));
import { PropertyWizardScreen } from "./PropertyWizardScreen";
let tree:any;
function render(){h.si=h.ri=h.ci=h.ei=0;tree=PropertyWizardScreen({visible:true,propertyId:7,initialSection:"rules",onClose:h.close});h.effects.splice(0).forEach(fn=>fn());}
function nodes(node=tree):any[]{if(!node||typeof node!=="object")return[];if(Array.isArray(node))return node.flatMap(n=>nodes(n));return[node,...nodes(node.props?.children??null)];}
async function settle(){render();await Promise.resolve();await Promise.resolve();render();}
beforeEach(()=>{h.states=[];h.refs=[];h.callbacks=[];h.deps=[];h.effects=[];h.cleanups=[];h.read.mockReset();h.save.mockReset();h.close.mockReset();h.alert.mockReset();h.read.mockResolvedValue({id:7,title:"Saved hotel",type:"HOTEL",totalBathrooms:0});h.save.mockResolvedValue(7);});
afterEach(()=>{h.cleanups.forEach(fn=>fn?.());vi.useRealTimers();});
it("opens directly into the rules editor and saves explicitly without unrelated bathroom validation",async()=>{
 vi.useFakeTimers();await settle();const editor=nodes().find(n=>n.type==="TotalsStep").props;expect(editor.rulesOnly).toBe(true);expect(nodes().some(n=>n.type==="BasicsStep")).toBe(false);
 editor.setDraft({...editor.draft,houseRules:{...editor.draft.houseRules,checkInFrom:"14:00"}});render();await vi.advanceTimersByTimeAsync(4000);expect(h.save).not.toHaveBeenCalled();
 const updated=nodes().find(n=>n.type==="TotalsStep").props;await updated.onNext(updated.draft);expect(h.save).toHaveBeenCalledWith("session",7,expect.objectContaining({houseRules:expect.objectContaining({checkInFrom:"14:00"})}),expect.objectContaining({title:"Saved hotel"}));expect(h.close).toHaveBeenCalledOnce();
});
it("keeps the editor open if rules fail validation or saving fails",async()=>{
 await settle();let editor=nodes().find(n=>n.type==="TotalsStep").props;await editor.onNext({...editor.draft,houseRules:{...editor.draft.houseRules,quietFrom:"26:00"}});expect(h.save).not.toHaveBeenCalled();expect(h.close).not.toHaveBeenCalled();
 h.save.mockRejectedValue(new Error("Offline"));await editor.onNext(editor.draft);expect(h.close).not.toHaveBeenCalled();expect(h.alert).toHaveBeenCalledWith("Could not continue","Offline");
});
