import { beforeEach, expect, it, vi } from "vitest";
const h=vi.hoisted(()=>({states:[] as any[],index:0}));
vi.mock("react",()=>({useState:(initial:any)=>{const i=h.index++;if(!(i in h.states))h.states[i]=initial;return[h.states[i],(value:any)=>{h.states[i]=typeof value==="function"?value(h.states[i]):value;}];}}));
vi.mock("react/jsx-runtime",()=>({jsx:(type:any,props:any)=>({type,props}),jsxs:(type:any,props:any)=>({type,props})}));
vi.mock("react-native",()=>Object.fromEntries(["Modal","Pressable","ScrollView","View"].map(name=>[name,name])));
vi.mock("react-native-safe-area-context",()=>({SafeAreaView:"SafeAreaView"}));
vi.mock("@nolsaf/native-ui",()=>({AppText:"AppText",AppButton:"AppButton"}));
vi.mock("lucide-react-native",()=>Object.fromEntries(["Award","BadgeCheck","Check","Eye","Info","Route","Star","Wallet","X"].map(name=>[name,name])));
import { OperatorLevelGuide } from "./OperatorLevelGuide";
const tier=(level:string,tours:number)=>({level,requirements:{tours,revenue:3210,rating:4.1,reviews:10},benefits:{badge:`${level} API badge`,visibility:`${level} API visibility`,payout:`${level} API handling`}});
const profile={level:"BRONZE",levelProgress:{level:"SILVER"},levelGuide:{revenueCurrency:"USD",tiers:[tier("BRONZE",0),tier("SILVER",27),tier("GOLD",61),tier("PLATINUM",99)]}};
let tree:any;
function render(p:any=profile,onReload=vi.fn()){h.index=0;tree=OperatorLevelGuide({profile:p,onReload});}
function nodes(node=tree):any[]{if(!node||typeof node!=="object")return[];if(Array.isArray(node))return node.flatMap(nodes);return[node,...nodes(node.props?.children ?? null)];}
function text(node=tree):string{if(typeof node==="string"||typeof node==="number")return String(node);if(Array.isArray(node))return node.map(text).join(" ");return node?.props?text(node.props.children ?? null):"";}
beforeEach(()=>{h.states=[];render();});
it("opens beside the current level, defaults to the real next tier and shows API benefits",()=>{expect(nodes().find(n=>n.type==="Modal").props.visible).toBe(false);nodes().find(n=>n.props?.accessibilityLabel==="Partnership levels, requirements and benefits").props.onPress();render();expect(nodes().find(n=>n.type==="Modal").props.visible).toBe(true);expect(text()).toContain("27");expect(text()).toContain("SILVER API visibility");expect(text()).toContain("SILVER API handling");});
it("lets the partner inspect later levels and close the guide inside the app",()=>{nodes().find(n=>n.props?.accessibilityRole==="tab"&&text(n).trim()==="Gold").props.onPress();render();expect(text()).toContain("61");expect(text()).toContain("GOLD API badge");nodes().find(n=>n.props?.accessibilityLabel==="Close level guide").props.onPress();render();expect(nodes().find(n=>n.type==="Modal").props.visible).toBe(false);});
it("offers a real profile refresh instead of hardcoded requirements if the guide is unavailable",()=>{const reload=vi.fn();render({level:"BRONZE"},reload);nodes().find(n=>n.props?.title==="Refresh partnership details").props.onPress();expect(reload).toHaveBeenCalledOnce();expect(text()).not.toContain("SILVER API visibility");});
