import { expect, it } from "vitest";
import { authenticatedInboxRooms } from "./authenticatedInboxRooms";
it("delivers owner-only payout events as well as user notification events",()=>{expect(authenticatedInboxRooms({id:7,role:"OWNER"})).toEqual(["user:7","owner:7"]);});
it("keeps operator, customer and driver sockets out of owner rooms",()=>{for(const role of ["AGENT","CUSTOMER","DRIVER"])expect(authenticatedInboxRooms({id:9,role})).toEqual(["user:9"]);});
