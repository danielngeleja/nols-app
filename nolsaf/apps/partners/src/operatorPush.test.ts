import { beforeEach, expect, it, vi } from "vitest";
const h=vi.hoisted(()=>({module:vi.fn(),request:vi.fn()}));
vi.mock("expo-modules-core",()=>({requireOptionalNativeModule:h.module}));vi.mock("expo-constants",()=>({default:{expoConfig:{}}}));vi.mock("react-native",()=>({Platform:{OS:"android"}}));vi.mock("@nolsaf/native-ui",()=>({apiRequest:h.request}));
import { configureOperatorPush, registerOperatorPushWith } from "./operatorPush";
const sdk=()=>({AndroidImportance:{DEFAULT:3},setNotificationChannelAsync:vi.fn(),getPermissionsAsync:vi.fn().mockResolvedValue({granted:false,canAskAgain:true}),requestPermissionsAsync:vi.fn().mockResolvedValue({granted:true,canAskAgain:true}),getExpoPushTokenAsync:vi.fn().mockResolvedValue({data:"ExpoPushToken[device_7]"})});
beforeEach(()=>{vi.clearAllMocks();h.module.mockReturnValue(null);h.request.mockResolvedValue({ok:true,serviceReady:true});});
it("keeps older native builds usable and never invents a project configuration",async()=>{
 expect(await configureOperatorPush("session",false,()=>true)).toBe("unavailable");h.module.mockReturnValue({});expect(await configureOperatorPush("session",false,()=>true)).toBe("configuration");expect(h.request).not.toHaveBeenCalled();
});
it("asks permission only after a user action and saves the real device token",async()=>{
 const adapter=sdk();expect(await registerOperatorPushWith(adapter as any,"session",false,()=>true,"project","android")).toBe("disabled");expect(adapter.requestPermissionsAsync).not.toHaveBeenCalled();
 expect(await registerOperatorPushWith(adapter as any,"session",true,()=>true,"project","android")).toBe("enabled");expect(h.request).toHaveBeenLastCalledWith("/api/agent/push-devices",{token:"session",method:"POST",body:{token:"ExpoPushToken[device_7]",platform:"android"}});
});
it("does not prompt repeatedly after denial or register against a changed session",async()=>{
 const adapter=sdk();adapter.getPermissionsAsync.mockResolvedValue({granted:false,canAskAgain:false});expect(await registerOperatorPushWith(adapter as any,"session",true,()=>true,"project","android")).toBe("denied");expect(adapter.requestPermissionsAsync).not.toHaveBeenCalled();
 adapter.getPermissionsAsync.mockResolvedValue({granted:true,canAskAgain:true});expect(await registerOperatorPushWith(adapter as any,"session",false,()=>false,"project","android")).toBe("disabled");expect(adapter.getExpoPushTokenAsync).not.toHaveBeenCalled();
});
it("deactivates a late registration if logout occurred during the API save",async()=>{
 const adapter=sdk();adapter.getPermissionsAsync.mockResolvedValue({granted:true,canAskAgain:true});let current=true;h.request.mockImplementation(async(path:string,options:any)=>{if(options?.method==="POST")current=false;return{ok:true,serviceReady:true};});
 expect(await registerOperatorPushWith(adapter as any,"old-session",false,()=>current,"project","ios")).toBe("disabled");expect(h.request).toHaveBeenLastCalledWith("/api/agent/push-devices",{token:"old-session",method:"DELETE",body:{token:"ExpoPushToken[device_7]"}});
});
