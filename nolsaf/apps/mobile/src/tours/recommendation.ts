import { Alert, Share } from "react-native";

import { webOrigin } from "../lib/webOrigin";

const publicOrigin = "https://nolsaf.com";
const toursPath = "/public/tour-packages";
const campaign = "utm_source=nolsaf_traveller_app&utm_medium=referral&utm_campaign=completed_tour";

export async function shareTourRecommendation(item: { title?: string | null; recommendationPath?: string | null }) {
  // A recipient can always open the public catalogue, even if the link was
  // shared from a development build whose bookings only exist on localhost.
  const publicBooking = /^https:\/\/(?:www\.)?nolsaf\.com\/?$/i.test(webOrigin());
  const candidate = item.recommendationPath;
  const path = publicBooking && candidate?.startsWith(`${toursPath}/operators/`) ? candidate : toursPath;
  const url = `${publicOrigin}${path}${path.includes("?") ? "&" : "?"}${campaign}`;
  const title = item.title?.trim() || "a tour";
  const suggestedText = path.includes("?tour=") ? "See the tour on NoLSAF" : "Explore tours on NoLSAF";
  try {
    await Share.share({ title: "Tour recommendation", message: `I took ${title} with NoLSAF and would recommend it.\n\n${suggestedText}\n${url}` });
  } catch {
    Alert.alert("Couldn’t share the tour", "Try sharing the recommendation again.");
  }
}
