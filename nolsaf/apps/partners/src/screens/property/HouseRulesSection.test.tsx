import { expect,it,vi } from "vitest";
vi.mock("@nolsaf/native-ui",()=>({AppText:"AppText",apiRequest:vi.fn()}));
vi.mock("react/jsx-runtime",()=>({jsx:(type:any,props:any)=>({type,props}),jsxs:(type:any,props:any)=>({type,props})}));
vi.mock("react-native",()=>({Pressable:"Pressable",View:"View",StyleSheet:{create:(s:any)=>s,hairlineWidth:0.5}}));
vi.mock("lucide-react-native",()=>Object.fromEntries(["Banknote","ChevronRight","Clock","DoorOpen","LogIn","LogOut","Moon","PawPrint","Pencil","Plus","RefreshCw","ShieldCheck","Cigarette","Zap"].map(n=>[n,n])));
import { HouseRulesSection } from "./HouseRulesSection";
import { normalizePropertyDetails } from "../../ownerPropertyDetails";
function nodes(node:any):any[]{if(!node||typeof node!=="object")return[];if(Array.isArray(node))return node.flatMap(nodes);return[node,...nodes(node.props?.children??null)];}
it("connects both the section action and missing rule entries to the native editor",()=>{
 const onEdit=vi.fn(),tree=HouseRulesSection({property:normalizePropertyDetails({id:7}),onEdit});const all=nodes(tree);
 all.find(n=>n.props?.accessibilityLabel==="Edit house rules").props.onPress();all.find(n=>n.props?.accessibilityLabel==="Add pets rule").props.onPress();expect(onEdit).toHaveBeenCalledTimes(2);
 expect(all.some(n=>n.props?.children==="Not specified")).toBe(false);
});
