import { beforeEach,expect,it,vi } from "vitest";
const h=vi.hoisted(()=>({states:[] as any[],refs:[] as any[],deps:[] as any[],effects:[] as any[],cleanups:[] as any[],si:0,ri:0,ei:0,read:vi.fn(),save:vi.fn(),print:vi.fn(),share:vi.fn(),browser:vi.fn(),close:vi.fn()}));
vi.mock("react",()=>({useState:(initial:any)=>{const i=h.si++;if(!(i in h.states))h.states[i]=typeof initial==="function"?initial():initial;return[h.states[i],(v:any)=>{h.states[i]=typeof v==="function"?v(h.states[i]):v;}];},useRef:(v:any)=>h.refs[h.ri++]??={current:v},useMemo:(fn:any)=>fn(),useEffect:(fn:any,deps:any[])=>{const i=h.ei++;if(!h.deps[i]||deps.some((v,n)=>v!==h.deps[i][n])){h.deps[i]=deps;h.effects.push(()=>{h.cleanups[i]?.();h.cleanups[i]=fn();});}}}));
vi.mock("react/jsx-runtime",()=>({jsx:(type:any,props:any)=>({type,props}),jsxs:(type:any,props:any)=>({type,props})}));
vi.mock("@nolsaf/native-ui",()=>({AppText:"AppText",apiRequest:vi.fn()}));
vi.mock("react-native",()=>({ActivityIndicator:"ActivityIndicator",Modal:"Modal",Pressable:"Pressable",ScrollView:"ScrollView",Share:{share:h.share},Linking:{openURL:h.browser},StyleSheet:{create:(s:any)=>s},View:"View"}));
vi.mock("react-native-safe-area-context",()=>({SafeAreaView:"SafeAreaView"}));
vi.mock("react-native-svg",()=>({SvgXml:"SvgXml"}));
vi.mock("lucide-react-native",()=>Object.fromEntries(["ArrowLeft","Download","MapPin","Printer","RefreshCw","Share2"].map(n=>[n,n])));
vi.mock("../auth",()=>({useAuth:()=>({token:"session"})}));
vi.mock("../bookingSticker",async original=>({...await original<typeof import("../bookingSticker")>(),fetchBookingSticker:h.read}));
vi.mock("../lib/bookingStickerFiles",()=>({saveBookingSticker:h.save,printBookingSticker:h.print,stickerPrintAvailable:()=>false}));
import { BookingStickerSheet } from "./BookingStickerSheet";
const sticker={title:"Saved property",place:"Dar es Salaam",rentalMode:"NIGHTLY",url:"https://www.nolsaf.com/public/properties/saved-key?src=qr&qr=sticker",qrSvg:'<svg viewBox="0 0 21 21"><path d="M0 0h21v21H0z"/></svg>'};
let tree:any;
function render(){h.si=h.ri=h.ei=0;tree=BookingStickerSheet({propertyId:7,onClose:h.close});h.effects.splice(0).forEach(fn=>fn());}
function nodes(node=tree):any[]{if(!node||typeof node!=="object")return[];if(Array.isArray(node))return node.flatMap(n=>nodes(n));return[node,...nodes(node.props?.children??null)];}
function control(label:string){return nodes().find(n=>n.props?.accessibilityLabel===label)?.props;}
async function settle(){render();await Promise.resolve();await Promise.resolve();render();}
beforeEach(()=>{h.states=[];h.refs=[];h.deps=[];h.effects=[];h.cleanups=[];h.read.mockReset();h.read.mockResolvedValue(sticker);h.save.mockReset();h.save.mockResolvedValue(true);h.print.mockReset();h.share.mockReset();h.browser.mockReset();});
it("shows the sticker in the native sheet without launching a website",async()=>{await settle();expect(h.read).toHaveBeenCalledWith("session",7);expect(nodes().some(n=>n.type==="SvgXml")).toBe(true);expect(h.browser).not.toHaveBeenCalled();expect(control("Print booking sticker")).toBeUndefined();});
it("saves the loaded sticker and shares its actual QR booking link",async()=>{await settle();control("Save booking sticker").onPress();await Promise.resolve();await Promise.resolve();render();expect(h.save).toHaveBeenCalledWith(sticker);control("Share property booking link").onPress();await Promise.resolve();expect(h.share).toHaveBeenCalledWith({message:`${sticker.title}\n${sticker.url}`,title:"NoLSAF booking link"});expect(h.browser).not.toHaveBeenCalled();});
it("keeps server errors in the app with a retry action",async()=>{h.read.mockRejectedValue(new Error("Property is not approved"));await settle();expect(control("Retry booking sticker")).toBeDefined();expect(nodes().some(n=>n.type==="SvgXml")).toBe(false);expect(h.browser).not.toHaveBeenCalled();});
