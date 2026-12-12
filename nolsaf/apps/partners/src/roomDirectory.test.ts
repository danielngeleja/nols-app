import { expect, it } from "vitest";
import { roomDirectory } from "./roomDirectory";
it("groups saved apartment units and suppresses repeated name-as-code labels", () => {
  const groups=roomDirectory([{name:"3-bedroom apartment 1",code:"3-bedroom apartment-1"},{name:"3-bedroom apartment 2",code:"3-bedroom apartment-2"},{name:"2-bedroom apartment 1",code:"APT-201"}]);
  expect(groups.map(group=>group.title)).toEqual(["3-bedroom apartment","2-bedroom apartment"]);
  expect(groups[0].rooms[0]).toMatchObject({label:"Unit 1",identifier:"1",showCode:false});
  expect(groups[1].rooms[0].showCode).toBe(true);
});
it("preserves custom room names without making up a unit number",()=>{
  expect(roomDirectory([{name:"Garden residence",code:"GDN"}])[0].rooms[0]).toMatchObject({label:"Garden residence",identifier:null,showCode:true});
});
