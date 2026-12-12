import { expect, it, vi } from "vitest";
vi.mock("@nolsaf/native-ui",()=>({AppText:"AppText",apiRequest:vi.fn()}));
vi.mock("react/jsx-runtime",()=>({jsx:(type:any,props:any)=>({type,props}),jsxs:(type:any,props:any)=>({type,props})}));
vi.mock("react-native",()=>({Pressable:"Pressable",View:"View",StyleSheet:{create:(s:any)=>s,hairlineWidth:0.5,absoluteFillObject:{position:"absolute"}}}));
vi.mock("react-native-svg",()=>({default:"Svg",Circle:"Circle"}));
vi.mock("lucide-react-native",()=>Object.fromEntries(["CalendarRange","Check","ChevronRight","Coins","FileText","Image","MapPin","Pencil","Sparkles"].map(n=>[n,n])));
import { ListingHealth } from "./ListingHealth";
import { normalizePropertyDetails } from "../../ownerPropertyDetails";
function nodes(node:any):any[]{if(!node||typeof node!=="object")return[];if(Array.isArray(node))return node.flatMap(nodes);return[node,...nodes(node.props?.children??null)];}
function texts(node:any):string{if(typeof node==="string"||typeof node==="number")return String(node);if(!node||typeof node!=="object")return"";if(Array.isArray(node))return node.map(texts).join(" ");return texts(node.props?.children);}
it("renders a data-driven progress ring and connects the improve action",()=>{
 const improve=vi.fn(),property=normalizePropertyDetails({id:1,rentalMode:"NIGHTLY"});const tree=ListingHealth({property,onImprove:improve});
 const progress=nodes(tree).find(n=>n.props?.accessibilityRole==="progressbar");expect(progress.props.accessibilityValue.now).toBe(0);expect(nodes(tree).some(n=>n.type==="Svg")).toBe(true);
 nodes(tree).find(n=>n.props?.accessibilityLabel==="Improve listing details").props.onPress();expect(improve).toHaveBeenCalledOnce();
 expect(texts(tree)).not.toMatch(/inspection/i);
});
it("explains inspection separately only for long-stay homes",()=>{
 const tree=ListingHealth({property:normalizePropertyDetails({id:1,rentalMode:"LONG_STAY"}),onImprove:vi.fn()});expect(texts(tree)).toContain("Home inspection is assessed separately for long stays");expect(texts(tree)).toContain("Lease terms");
});
