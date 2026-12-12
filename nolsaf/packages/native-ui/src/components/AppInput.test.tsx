import { expect, it, vi } from "vitest";
vi.mock("react",()=>({useState:()=>[false,vi.fn()]}));
vi.mock("react/jsx-runtime",()=>({jsx:(type:any,props:any)=>({type,props}),jsxs:(type:any,props:any)=>({type,props})}));
vi.mock("react-native",()=>({Platform:{OS:"ios",select:(options:any)=>options.ios??options.default},TextInput:"TextInput",View:"View",StyleSheet:{create:(styles:any)=>styles}}));
vi.mock("./AppText",()=>({AppText:"Text"}));
import { AppInput } from "./AppInput";
function rawViewText(node:any):string[]{if(!node||typeof node!=="object")return[];if(Array.isArray(node))return node.flatMap(rawViewText);const children=Array.isArray(node.props?.children)?node.props.children:[node.props?.children];return [...(node.type==="View"?children.filter((v:any)=>typeof v==="string"||typeof v==="number").map(String):[]),...children.flatMap(rawViewText)];}
it("wraps the mobile-money helper text and keeps it below the input",()=>{const hint="Enter your wallet number, starting with 06, 07 or +255.";const view=AppInput({label:"Mobile money number",hint});expect(rawViewText(view)).toEqual([]);const children=view.props.children;expect(children[1].type).toBe("TextInput");expect(children[2].type).toBe("Text");expect(children[2].props.children).toBe(hint);});
it("handles numeric hints including zero without rendering a raw View child",()=>{const view=AppInput({label:"Example",hint:0});expect(rawViewText(view)).toEqual([]);expect(view.props.children[2].props.children).toBe(0);});
it("preserves custom label adornments and prioritizes field errors over helper text",()=>{const badge={type:"Text",props:{children:"Verified"}} as any;const view=AppInput({label:"Phone",hint:badge});expect(view.props.children[0].props.children[1]).toBe(badge);const invalid=AppInput({label:"Phone",hint:"Helper",error:"Invalid number"});expect(invalid.props.children[2]).toBeNull();expect(invalid.props.children[3].props.children).toBe("Invalid number");expect(rawViewText(invalid)).toEqual([]);});
