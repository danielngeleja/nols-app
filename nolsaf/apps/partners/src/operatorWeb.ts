import { Alert, Linking, Platform } from "react-native";
import { env } from "./lib/env";
import { propertyListingWebUrl } from "./screens/property/propertyWeb";
export const operatorWebPaths = {
  bookings: "/account/agent/bookings",
  company: "/account/agent/profile#profile-company",
  packages: "/account/agent/profile?view=packages",
  documents: "/account/agent/profile#profile-compliance",
  agreement: "/account/agent/contract",
  claims: "/account/agent/revenues",
  help: "/account/agent/help",
} as const;
export function operatorWebUrl(area: keyof typeof operatorWebPaths, options = { ...env, platform: Platform.OS }) {
  const target = new URL(operatorWebPaths[area], propertyListingWebUrl(options));
  if (target.username || target.password) throw new Error("The web workspace address must not contain credentials.");
  return target.toString();
}
export async function openOperatorWeb(area: keyof typeof operatorWebPaths) {
  try { await Linking.openURL(operatorWebUrl(area)); }
  catch { Alert.alert("Could not open the web workspace", "Try again. Use the same operator account on web."); }
}

export function operatorBookingWebUrl(reference: string, options = { ...env, platform: Platform.OS }) {
  if (!/^tr_[A-Za-z0-9_-]{22}$/.test(reference)) throw new Error("The booking reference is unavailable.");
  return new URL(`/account/agent/tour-bookings/${encodeURIComponent(reference)}`, operatorWebUrl("bookings", options)).toString();
}
export async function openOperatorBooking(reference: string) {
  try { await Linking.openURL(operatorBookingWebUrl(reference)); }
  catch { Alert.alert("Could not open this booking", "Refresh the booking and try again."); }
}
