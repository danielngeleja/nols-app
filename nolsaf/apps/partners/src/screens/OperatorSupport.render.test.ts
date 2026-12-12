import { URL } from "node:url";
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import ts from "typescript";
function rawLayoutText(source: string) {
  const js=ts.transpileModule(source,{compilerOptions:{jsx:ts.JsxEmit.ReactJSX,module:ts.ModuleKind.ESNext}}).outputText;
  const tree=ts.createSourceFile("screen.js",js,ts.ScriptTarget.Latest,true,ts.ScriptKind.JS), found:string[]=[];
  function visit(node:ts.Node){
    if(ts.isCallExpression(node)&&node.arguments.length>=2){
      const [tag,props]=node.arguments;
      if(ts.isIdentifier(tag)&&["View","ScrollView","Pressable","Modal","SafeAreaView","KeyboardAvoidingView"].includes(tag.text)&&ts.isObjectLiteralExpression(props)){
        for(const property of props.properties){if(!ts.isPropertyAssignment(property)||property.name.getText(tree)!=="children")continue;
          const children=ts.isArrayLiteralExpression(property.initializer)?property.initializer.elements:[property.initializer];
          for(const child of children)if(ts.isStringLiteral(child)&&child.text.length)found.push(`${tag.text}: ${JSON.stringify(child.text)}`);
        }
      }
    }
    ts.forEachChild(node,visit);
  }
  visit(tree);return found;
}
it("detects the literal JSX space that causes native layout text errors",()=>{
 expect(rawLayoutText('<ScrollView> {confirm ? <View /> : null}</ScrollView>')).toEqual(['ScrollView: " "']);
});
it("keeps support forms and confirmation layouts free of bare text nodes",()=>{
 expect(rawLayoutText(readFileSync(new URL("./OperatorSupport.tsx",import.meta.url),"utf8"))).toEqual([]);
});
