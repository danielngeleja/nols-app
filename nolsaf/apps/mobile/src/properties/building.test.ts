import { describe, expect, it } from "vitest";

import { building, sheetTab, sheetWords } from "./building";

const room = (roomType: string, roomsCount: number, floorDistribution?: Record<string, number>) => ({ roomType, roomsCount, floorDistribution }) as never;

describe("the building", () => {
  it("puts each room on its floor, from the ground up", () => {
    const hotel = building({ style: "ROOM", totalFloors: 4, bathrooms: 20, buildingType: "multi_storey", rooms: [
      room("Junior Suite", 4, { 1: 2, 2: 2 }), room("Studio", 6, { 0: 3, 3: 3 }), room("Quadruple", 11, { 0: 4, 1: 2, 2: 3, 3: 2 })] })!;
    expect([hotel.title, hotel.detail]).toEqual(["21 rooms on 4 floors", "20 bathrooms"]);
    expect(hotel.sheets.map((sheet) => sheet.total)).toEqual([7, 4, 5, 5]);
    expect(hotel.sheets[1].kinds).toEqual([{ name: "Junior Suite", count: 2 }, { name: "Quadruple", count: 2 }]);
    expect(sheetWords(hotel.sheets[1], "room")).toBe("4 rooms on floor 1");
  });
  it("names the ground only when it is known", () => {
    const rooms = [room("Single", 4), room("Double", 5)];
    const flat = building({ style: "ROOM", rooms, buildingType: "single_storey", bathrooms: 8 })!;
    expect([flat.title, flat.detail, sheetTab(flat.sheets[0])]).toEqual(["9 rooms, all on the ground floor", "8 bathrooms", "Ground"]);
    const unsaid = building({ style: "ROOM", rooms, buildingType: "multi_storey", totalFloors: 3 })!;
    expect([unsaid.title, unsaid.detail, sheetTab(unsaid.sheets[0])]).toEqual(["9 rooms", "3 floors in the building", ""]);
    expect(building({ style: "ROOM", rooms: [room("Single", 3), room("Double", 2, { 0: 2 })] })).toMatchObject({ title: "5 rooms", detail: "3 rooms with no floor given", ground: false });
  });
  it("keeps a tall hotel to five sheets and loses no room", () => {
    const tall = building({ style: "ROOM", rooms: [room("Family", 20, { 0: 5, 3: 5, 4: 5, 9: 5 }), room("Suite", 17, { 0: 5, 9: 4, 10: 4, 13: 4 }),
      room("Double", 19, { 1: 7, 12: 6, 14: 6 }), room("Single", 27, { 1: 7, 2: 7, 4: 7, 11: 6 })] })!;
    expect(tall.title).toBe("83 rooms on 11 floors");
    expect(tall.sheets).toHaveLength(5);
    expect(sheetTab(tall.sheets[0])).toBe("Ground");
    expect(tall.sheets.reduce((sum, sheet) => sum + sheet.total, 0)).toBe(83);
  });
  it("speaks for units and a whole home, and is quiet with nothing to count", () => {
    expect(building({ style: "UNITS", rooms: [room("3-bedroom apartment", 4), room("2-bedroom apartment", 2)] })?.title).toBe("6 units");
    expect(building({ style: "ENTIRE", rooms: [], bedrooms: 6, bathrooms: 12, buildingType: "single_storey", totalFloors: 1 })?.title).toBe("6 bedrooms, all on the ground floor");
    expect(building({ style: "ROOM", rooms: [] })).toBeNull();
  });
});
