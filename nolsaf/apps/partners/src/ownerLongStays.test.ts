import { beforeEach,expect,it,vi } from "vitest";
const request=vi.hoisted(()=>vi.fn());
vi.mock("@nolsaf/native-ui",()=>({apiRequest:request}));
import { actOnLongStay,eatToday,fetchLongStay,fetchLongStays,fetchStayCancelTerms,fetchStayLease,parseStayDetail,stayCapabilities,stayDate,stayMoney,type StayDetail } from "./ownerLongStays";
const ref="tn_0123456789abcdefghijkl",hash="a".repeat(64);
function view(status="MOVE_IN"):StayDetail{return{ref,status,side:"LANDLORD",home:{title:"Saved home",key:"publicKey",area:"Dar es Salaam"},otherParty:{name:"Tenant",phone:"+255700000000"},contactsShared:true,confirmBy:null,cancelReason:null,offer:{moveInDate:"2026-12-11",termMonths:6,endDate:"2027-06-11"},money:{currency:"USD",monthlyRent:1500,firstMonth:1500,upfrontMonths:6,balanceDue:7500,landlordCommission:75,landlordPayout:1425},lease:{hash,version:"lease-current",landlordAcceptedAt:null,tenantAcceptedAt:null},paymentDueAt:null,paidAt:"2026-12-01T09:00:00Z",endDate:"2027-06-11",createdAt:"2026-11-30T09:00:00Z",moveIn:{landlordConfirmedAt:null,tenantConfirmedAt:null,landlordBalanceAmount:null,tenantBalanceAmount:null,confirmedAt:null,confirmedBy:null,balanceMismatch:false},payout:{status:"HELD",releasedAt:null},notice:null,cancellation:null,claims:[],events:[]};}
beforeEach(()=>{request.mockReset();request.mockResolvedValue({ok:true});});
it("uses the existing owner tenancy endpoints and both web scopes",async()=>{
 request.mockResolvedValue({items:[{ref,status:"OFFERED"}]});await fetchLongStays("session","open");await fetchLongStays("session","closed");expect(request.mock.calls.map(call=>call[0])).toEqual(["/api/owner/long-stay/tenancies?scope=open","/api/owner/long-stay/tenancies?scope=closed"]);expect(request.mock.calls[0][1]).toEqual({token:"session"});
 request.mockResolvedValue(view());expect((await fetchLongStay("session",ref)).ref).toBe(ref);
});
it("does not replace missing amounts or currencies with a zero or TZS",()=>{
 expect(stayMoney(null,"USD")).toBe("—");expect(stayMoney(0,"USD")).toBe("USD 0");expect(stayMoney(1500,null)).toBe("—");expect(stayMoney(1425.25,"USD")).toBe("USD 1,425.25");
 const parsed=parseStayDetail({...view(),money:{currency:"USD",monthlyRent:1500}},ref);expect(parsed.money?.landlordPayout).toBeNull();expect(parsed.payout).not.toHaveProperty("amount");
});
it("refuses malformed or wrong-account records instead of presenting an empty successful state",async()=>{
 request.mockResolvedValue({items:null});await expect(fetchLongStays("session","open")).rejects.toThrow();
 for(const data of [{...view(),ref:"tn_wrong"},{...view(),side:"TENANT"},{...view(),events:null}])expect(()=>parseStayDetail(data,ref)).toThrow();
});
it("keeps direct contact private until the API shares it",()=>{const parsed=parseStayDetail({...view(),contactsShared:false},ref);expect(parsed.otherParty.phone).toBeNull();expect(stayCapabilities(parsed).message).toBe(false);});
it("uses the exact agreement fingerprint for lease acceptance",async()=>{
 request.mockResolvedValueOnce({hash,text:"Actual lease text",version:"v3"});const agreement=await fetchStayLease("session",ref);await actOnLongStay("session",view("ACCEPTED"),"lease/accept",{leaseHash:agreement.hash});expect(request).toHaveBeenLastCalledWith(`/api/owner/long-stay/tenancies/${ref}/lease/accept`,{token:"session",method:"POST",body:{leaseHash:hash}});
 await expect(actOnLongStay("session",view("ACCEPTED"),"lease/accept",{leaseHash:"made-up"})).rejects.toThrow("current lease");
});
it("sends the actual received balance and method without tenant-only fields",async()=>{
 await actOnLongStay("session",view(),"move-in/confirm",{balanceAmount:0,method:"BANK"});expect(request).toHaveBeenCalledWith(`/api/owner/long-stay/tenancies/${ref}/move-in/confirm`,{token:"session",method:"POST",body:{balanceAmount:0,method:"BANK"}});
 const count=request.mock.calls.length;await expect(actOnLongStay("session",view(),"move-in/confirm",{balanceAmount:7500.123,method:"BANK"})).rejects.toThrow();expect(request).toHaveBeenCalledTimes(count);
});
it("does not allow duplicate move-in, closed-stay writes or owner payout approval",async()=>{
 const confirmed=view();confirmed.moveIn!.landlordConfirmedAt="2026-12-11T09:00:00Z";
 await expect(actOnLongStay("session",confirmed,"move-in/confirm",{balanceAmount:7500,method:"BANK"})).rejects.toThrow("no longer available");
 await expect(actOnLongStay("session",view("ENDED"),"messages",{text:"Hello"})).rejects.toThrow();await expect(actOnLongStay("session",view(),"payout/approve" as any)).rejects.toThrow();expect(request).not.toHaveBeenCalled();
});
it("takes cancellation amounts from the API and never computes a local refund",async()=>{
 const data={currency:"USD",terms:{by:"LANDLORD",daysToMoveIn:9,refundToTenant:1545,landlordPayout:0,nolsafKeeps:0}};request.mockResolvedValue(data);expect(await fetchStayCancelTerms("session",ref)).toEqual(data);
 request.mockResolvedValue({...data,terms:{...data.terms,refundToTenant:undefined}});await expect(fetchStayCancelTerms("session",ref)).rejects.toThrow("could not be verified");
});
it("marks interrupted or unacknowledged writes as requiring a fresh read",async()=>{
 request.mockRejectedValueOnce(new Error("Connection lost"));await expect(actOnLongStay("session",view("OFFERED"),"offer/accept")).rejects.toMatchObject({requiresRefresh:true});
 request.mockResolvedValue({ok:false});await expect(actOnLongStay("session",view("OFFERED"),"offer/accept")).rejects.toMatchObject({requiresRefresh:true});
});
it("validates owner reasons, notices, uploads and messages before writing",async()=>{
 await expect(actOnLongStay("session",view("ACTIVE"),"notice",{leaveOn:"2027-02-30",reason:"Giving the required notice"})).rejects.toThrow();
 await expect(actOnLongStay("session",view(),"dispute",{reason:"short"})).rejects.toThrow();await expect(actOnLongStay("session",view(),"photos",{urls:["file:///private.jpg"]})).rejects.toThrow();await expect(actOnLongStay("session",view(),"messages",{text:""})).rejects.toThrow();expect(request).not.toHaveBeenCalled();
});
it("uses Tanzania's calendar day for move-out eligibility",()=>{
 expect(eatToday(new Date("2026-12-10T22:30:00Z"))).toBe("2026-12-11");const active=view("ACTIVE");active.endDate="2026-12-11";expect(stayCapabilities(active,"2026-12-10").moveOut).toBe(false);expect(stayCapabilities(active,"2026-12-11").moveOut).toBe(true);expect(stayDate("2026-12-11")).toContain("11 Dec 2026");
});
it.each(["offer/accept","decline","dispute","messages","photos","cancel-booking","notice","move-out"] as const)("uses the real owner action path for %s",async action=>{
 const v=view(action==="offer/accept"||action==="decline"?"OFFERED":action==="cancel-booking"?"RESERVED":action==="move-out"||action==="notice"?"ACTIVE":"MOVE_IN");if(action==="move-out")v.endDate="2020-01-01";
 const body=action==="messages"?{text:"Actual tenant message"}:action==="photos"?{urls:["https://res.cloudinary.com/account/image/upload/uploads/evidence.jpg"]}:action==="notice"?{leaveOn:"2027-07-11",reason:"Owner needs to end this lease"}:["decline","dispute","cancel-booking"].includes(action)?{reason:"Actual reason recorded by the owner"}:{};
 await actOnLongStay("session",v,action,body);expect(request).toHaveBeenCalledWith(`/api/owner/long-stay/tenancies/${ref}/${action}`,{token:"session",method:"POST",body});
});
