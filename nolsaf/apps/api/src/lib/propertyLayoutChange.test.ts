import { expect,it } from "vitest";
import { shouldRegeneratePropertyLayout } from "./propertyLayoutChange";
const rooms=[{code:"DOUBLE_A",count:3,floors:[0,1],floorDistribution:{0:2,1:1},pricePerNight:90000}];
it("retains the saved floor plan when a rules save resends unchanged inventory",()=>{expect(shouldRegeneratePropertyLayout(rooms,structuredClone(rooms))).toBe(false);expect(shouldRegeneratePropertyLayout(JSON.stringify(rooms),[{pricePerNight:90000,floorDistribution:{1:1,0:2},floors:[0,1],count:3,code:"DOUBLE_A"}])).toBe(false);});
it("rebuilds when room quantities or floor allocation change",()=>{expect(shouldRegeneratePropertyLayout(rooms,[{...rooms[0],count:4}])).toBe(true);expect(shouldRegeneratePropertyLayout(rooms,[{...rooms[0],floors:[1,2]}])).toBe(true);});
it("honors an explicit regenerate request and inventory removal",()=>{expect(shouldRegeneratePropertyLayout(rooms,rooms,true)).toBe(true);expect(shouldRegeneratePropertyLayout(rooms,[])).toBe(true);expect(shouldRegeneratePropertyLayout([],[])).toBe(false);});
