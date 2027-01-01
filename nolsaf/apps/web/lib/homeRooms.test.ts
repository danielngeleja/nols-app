import { describe, expect, it } from "vitest";
import { homeRooms, type HomeSource } from "./homeRooms";

const home = (o: Partial<HomeSource>): HomeSource => ({ bookingMode: "ENTIRE_UNIT", bathItems: [], amenities: [], ...o });
const names = (rooms: ReturnType<typeof homeRooms>) => rooms.map(({ name }) => name);
const things = (room?: ReturnType<typeof homeRooms>[number]) => room?.things.map(({ name, own }) => (own ? `(${name})` : name));

describe("homeRooms", () => {
  it("draws only the rooms the listing names", () => {
    expect(homeRooms(home({}), "FURNISHED")).toEqual([]);
    expect(names(homeRooms(home({ bedrooms: [{ name: "Main bedroom", bedsSummary: "1 King" }] }), "FURNISHED"))).toEqual(["Main bedroom"]);
    const full = home({ bedrooms: [{ name: "Main bedroom", bedsSummary: "1 King" }, { name: "", bedsSummary: "2 Twin" }], bathItems: ["Shower"], amenities: ["Private kitchen", "Sitting room", "Dining area", "Store room", "Balcony", "Laundry area", "Servant quarter (DSQ)"] });
    expect(names(homeRooms(full, "FURNISHED", 2))).toEqual(["Main bedroom", "Bedroom 2", "Sitting room", "Dining area", "Kitchen", "Bathroom 1", "Bathroom 2", "Laundry area", "Store room", "Servant quarter (DSQ)", "Balcony"]);
  });
  it("puts each listed thing in its room, once", () => {
    const rooms = homeRooms(home({ bedrooms: [{ name: "Main", bedsSummary: "1 King, 1 Twin" }], amenities: ["Private kitchen", "Stove", "Refrigerator", "Sofa set", "Dining table", "Wardrobes", "TV", "Washing machine"] }), "FURNISHED");
    expect(rooms.map(things)).toEqual([["King bed", "Twin bed", "Wardrobe"], ["Sofa or chairs", "TV"], ["Stove or cooker", "Fridge", "Dining table", "Washing machine"]]);
  });
  it("marks what the tenant brings", () => {
    const empty = homeRooms(home({ bedrooms: [{ name: "Main", bedsSummary: "1 King" }], amenities: ["Kitchenette", "Built-in wardrobes", "Sitting room"], supply: { bedrooms: [{}] } }), "UNFURNISHED");
    expect(empty.map(things)).toEqual([["(Bed)", "Wardrobe"], ["(Sofa or chairs)"], ["(Stove or cooker)", "(Fridge)", "(Dining table)"]]);
    const semi = homeRooms(home({ bedrooms: [{ name: "A", bedsSummary: "1 Queen" }, { name: "B", bedsSummary: "-" }], supply: { bedrooms: [{ beds: { queen: 1 }, wardrobe: true }, { beds: {}, tenantBrings: ["BED", "WARDROBE"] }] } }), "SEMI");
    expect(semi.map(things)).toEqual([["Queen bed", "Wardrobe"], ["(Bed)", "(Wardrobe)"]]);
  });
  it("never invents a sitting room for a sofa the tenant would bring", () => {
    expect(names(homeRooms(home({ bedrooms: [{ name: "Main", bedsSummary: "-" }], supply: { bedrooms: [{}] } }), "UNFURNISHED"))).toEqual(["Main"]);
  });
  it("shows a single room with its own things and the shared places", () => {
    const rooms = homeRooms({ bookingMode: "ROOM", bedrooms: [], bedsSummary: "1 Full", bathPrivate: "no", bathItems: ["Shower", "Toilet"], amenities: ["Shared kitchen", "Desk"] }, "FURNISHED");
    expect(names(rooms)).toEqual(["Bedroom", "Shared kitchen", "Shared bathroom"]);
    expect(things(rooms[0])).toEqual(["Full bed", "Table or desk"]);
    expect(rooms.filter(({ shared }) => shared)).toHaveLength(2);
  });
});
