import { beforeEach, expect, it, vi } from "vitest";
const m=vi.hoisted(()=>({findMany:vi.fn(),count:vi.fn(),updateMany:vi.fn(),deleteMany:vi.fn()}));
vi.mock("@nolsaf/prisma",()=>({prisma:{notification:m}}));
import { fetchNotifications, markNotificationRead, deleteReadNotification } from "./notifications";
beforeEach(()=>{Object.values(m).forEach(fn=>fn.mockReset());m.findMany.mockResolvedValue([]);m.count.mockResolvedValue(0);m.updateMany.mockResolvedValue({count:1});m.deleteMany.mockResolvedValue({count:1});});
it("keeps owner inbox reads and read writes scoped to the authenticated owner",async()=>{
 await fetchNotifications({ownerId:7,tab:"unread",page:2,pageSize:30});
 expect(m.findMany).toHaveBeenCalledWith(expect.objectContaining({where:{ownerId:7,unread:true},skip:30,take:30}));
 await markNotificationRead("42",7);expect(m.updateMany).toHaveBeenCalledWith(expect.objectContaining({where:{id:42,ownerId:7}}));
});
it("allows deleting only read notifications in the same owner account",async()=>{
 await deleteReadNotification("42",7);expect(m.deleteMany).toHaveBeenCalledWith({where:{id:42,ownerId:7,unread:false}});
 m.deleteMany.mockResolvedValue({count:0});expect((await deleteReadNotification("42",7)).ok).toBe(false);
});
it("preserves the operator audience and allowed message types",async()=>{
 await fetchNotifications({userId:9,tab:"viewed",types:["agent","cancellation","system"]} as any);
 expect(m.findMany).toHaveBeenCalledWith(expect.objectContaining({where:{userId:9,unread:false,type:{in:["agent","cancellation","system"]}}}));
});
it("returns an explicit failure when persistence is unavailable",async()=>{
 m.findMany.mockRejectedValue(new Error("database unavailable"));vi.spyOn(console,"warn").mockImplementation(()=>{});
 expect(await fetchNotifications({ownerId:7})).toHaveProperty("error","notifications_unavailable");vi.restoreAllMocks();
});
