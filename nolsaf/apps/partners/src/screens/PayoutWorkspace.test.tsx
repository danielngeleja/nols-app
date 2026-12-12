import { expect,it,vi } from "vitest";
vi.mock("@nolsaf/native-ui",()=>({AppText:"AppText",apiRequest:vi.fn()}));
vi.mock("react/jsx-runtime",()=>({jsx:(type:any,props:any)=>({type,props}),jsxs:(type:any,props:any)=>({type,props})}));
vi.mock("react-native",()=>({Platform:{OS:"android"},Text:"Text",Pressable:"Pressable",View:"View",StyleSheet:{create:(s:any)=>s,hairlineWidth:0.5}}));
vi.mock("lucide-react-native",()=>Object.fromEntries(["CalendarRange","ChevronRight","Clock3","ExternalLink","FileText","Landmark","RefreshCw","ShieldCheck","Wallet"].map(n=>[n,n])));
import { PayoutAccountRow,PayoutOverview,PayoutSupportLinks,payoutMoney } from "./PayoutWorkspace";
import { PartnerGreetingTitle } from "./PartnerGreetingTitle";
function nodes(node:any):any[]{if(!node||typeof node!=="object")return[];if(Array.isArray(node))return node.flatMap(nodes);return[node,...nodes(node.props?.children??null)];}
function text(node:any):string{if(typeof node==="string"||typeof node==="number")return String(node);if(!node||typeof node!=="object")return"";if(Array.isArray(node))return node.map(text).join(" ");return text(node.props?.children);}
it("renders the saved name as a separate uppercase italic white text element",()=>{
 const tree=PartnerGreetingTitle({salutation:"Good evening",firstName:"Agrey"});const name=nodes(tree).find(n=>n.type==="Text"&&n.props.children==="AGREY");
 expect(name).toBeDefined();expect(name.props.style).toMatchObject({color:"#FFFFFF",fontStyle:"italic",fontFamily:"sans-serif",fontSize:22});expect(tree.props.accessibilityLabel).toBe("Good evening, AGREY");
});
it("omits the comma if the account genuinely has no name",()=>{const tree=PartnerGreetingTitle({salutation:"Good evening",firstName:""});expect(text(tree).trim()).toBe("Good evening");});
it("does not invent a zero balance or ready funds when tracking is disabled",()=>{
 const tree=PayoutOverview({ledger:{enabled:false,releases:[]},loading:false});const amount=nodes(tree).find(n=>n.props?.accessibilityLabel==="Available payout amount");expect(amount.props.children).toBe("—");expect(text(tree)).toContain("Tracking unavailable");expect(text(tree)).not.toContain("TZS 0");expect(text(tree)).not.toContain("Ready funds");
});
it("uses the actual ready funds, deductions and daily cap",()=>{
 const ledger={enabled:true,releases:[{stage:"READY",amount:100000}],dailyRemaining:50000,recoveryDue:20000} as Parameters<typeof PayoutOverview>[0]["ledger"];
 const tree=PayoutOverview({ledger,loading:false});expect(nodes(tree).find(n=>n.props?.accessibilityLabel==="Available payout amount").props.children).toBe("TZS 50,000");expect(text(tree)).toContain("TZS 100,000");
});
it("distinguishes an unknown daily limit from a recorded zero",()=>{
 const unknown=PayoutOverview({ledger:{enabled:true,releases:[]},loading:false});expect(text(unknown)).toContain("Limit unavailable");expect(nodes(unknown).find(n=>n.props?.accessibilityLabel==="Available payout amount").props.children).toBe("—");
 const zero=PayoutOverview({ledger:{enabled:true,releases:[],dailyRemaining:0},loading:false});expect(nodes(zero).find(n=>n.props?.accessibilityLabel==="Available payout amount").props.children).toBe("TZS 0");
 for(const value of [null,undefined,"",false,"invalid",Infinity])expect(payoutMoney(value)).toBe("—");
});
it("uses retry instead of an add-account action when account loading failed",()=>{
 const edit=vi.fn(),retry=vi.fn();const tree=PayoutAccountRow({destination:null,unavailable:true,disabled:false,onEdit:edit,onRetry:retry});nodes(tree).find(n=>n.props?.accessibilityLabel==="Retry payout account").props.onPress();expect(retry).toHaveBeenCalledOnce();expect(edit).not.toHaveBeenCalled();
});
it("keeps payout-account and statement tools connected to their callbacks",()=>{
 const edit=vi.fn(),statements=vi.fn(),longStays=vi.fn();const account=PayoutAccountRow({destination:"M-Pesa •••370",unavailable:false,disabled:false,onEdit:edit,onRetry:vi.fn()});nodes(account).find(n=>n.props?.accessibilityLabel==="Manage payout account").props.onPress();expect(edit).toHaveBeenCalledOnce();expect(text(account)).toContain("M-Pesa •••370");
 const tools=PayoutSupportLinks({onStatements:statements,onLongStays:longStays,disabled:false});nodes(tools).find(n=>n.props?.accessibilityLabel==="Open older payout statements").props.onPress();nodes(tools).find(n=>n.props?.accessibilityLabel==="Open long stay tracking").props.onPress();expect(statements).toHaveBeenCalledOnce();expect(longStays).toHaveBeenCalledOnce();
});
