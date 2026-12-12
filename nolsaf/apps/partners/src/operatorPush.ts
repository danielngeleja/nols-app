import Constants from "expo-constants";
import { requireOptionalNativeModule } from "expo-modules-core";
import { apiRequest } from "@nolsaf/native-ui";
import { Platform } from "react-native";
import type * as Notifications from "expo-notifications";
export type PushState = "checking" | "enabled" | "disabled" | "denied" | "unavailable" | "configuration";
let savedToken: string | null = null;
function nativeNotifications(): typeof Notifications | null {
  if (Platform.OS === "web" || !requireOptionalNativeModule("ExpoPushTokenManager")) return null;
  try { return require("expo-notifications") as typeof Notifications; } catch { return null; }
}
export async function configureOperatorPush(token: string, ask: boolean, isCurrent: () => boolean): Promise<PushState> {
  if (Platform.OS === "web" || !requireOptionalNativeModule("ExpoPushTokenManager")) return "unavailable";
  const projectId = Constants.expoConfig?.extra?.eas?.projectId || Constants.easConfig?.projectId;
  if (!projectId) return "configuration";
  const sdk = nativeNotifications(); if (!sdk) return "unavailable";
  return registerOperatorPushWith(sdk, token, ask, isCurrent, projectId, Platform.OS);
}
export async function registerOperatorPushWith(sdk: typeof Notifications, token: string, ask: boolean, isCurrent: () => boolean, projectId: string, platform: string): Promise<PushState> {
  const service = await apiRequest<{ok:boolean;serviceReady:boolean}>("/api/agent/push-devices/status",{token});
  if (!service?.ok || !service.serviceReady) return "configuration";
  if (platform === "android") await sdk.setNotificationChannelAsync("updates",{name:"NoLSAF updates",importance:sdk.AndroidImportance.DEFAULT,sound:"default"});
  let permission=await sdk.getPermissionsAsync();
  if(!permission.granted && ask && permission.canAskAgain && isCurrent()) permission=await sdk.requestPermissionsAsync();
  if(!permission.granted)return permission.canAskAgain?"disabled":"denied";
  if(!isCurrent())return "disabled";
  const device=(await sdk.getExpoPushTokenAsync({projectId})).data;
  if(!isCurrent())return "disabled";
  const result=await apiRequest<{ok:boolean}>("/api/agent/push-devices",{token,method:"POST",body:{token:device,platform}});
  if(!result?.ok)throw new Error("Device notification registration was not confirmed.");
  if(!isCurrent()){await apiRequest("/api/agent/push-devices",{token,method:"DELETE",body:{token:device}});return "disabled";}
  savedToken=device;return "enabled";
}
export async function unregisterOperatorPush(token: string) {
  const device=savedToken;if(!device)return;
  await apiRequest("/api/agent/push-devices",{token,method:"DELETE",body:{token:device}});if(savedToken===device)savedToken=null;
}
export function listenOperatorPush(onOpen:(id:number)=>void) {
  const sdk=nativeNotifications();if(!sdk)return()=>{};
  let live=true;const seen=new Set<string>();
  sdk.setNotificationHandler({handleNotification:async()=>({shouldShowBanner:true,shouldShowList:true,shouldPlaySound:true,shouldSetBadge:false})});
  const accept=(response: Notifications.NotificationResponse | null)=>{
    if(!live||!response)return;
    const key=response.notification.request.identifier,id=Number(response.notification.request.content.data?.notificationId);
    if(!Number.isSafeInteger(id)||id<=0||seen.has(key))return;
    seen.add(key);onOpen(id);void sdk.clearLastNotificationResponseAsync().catch(()=>{});
  };
  const sub=sdk.addNotificationResponseReceivedListener(accept);void sdk.getLastNotificationResponseAsync().then(accept).catch(()=>{});
  return()=>{live=false;sub.remove();};
}
