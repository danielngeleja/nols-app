type WebListingOptions = { webUrl: string; apiUrl: string; platform: string; propertyId?: number | null; showDrafts?: boolean };
/** Browser links use the web origin, never the API origin or an auth token. */
export function propertyListingWebUrl({ webUrl, apiUrl, platform, propertyId, showDrafts }: WebListingOptions): string {
  let base = webUrl.trim();
  if (!base) {
    const api = new URL(apiUrl || "https://api.nolsaf.com");
    if (["localhost", "127.0.0.1", "10.0.2.2"].includes(api.hostname) && api.port === "4000") { api.port = "3000"; base = api.origin; }
    else base = "https://www.nolsaf.com";
  }
  const url = new URL(showDrafts ? "/owner/properties" : "/owner/properties/add", base);
  if (!["http:", "https:"].includes(url.protocol)) throw new Error("The listing website address is invalid.");
  if (platform === "android" && ["localhost", "127.0.0.1"].includes(url.hostname)) url.hostname = "10.0.2.2";
  if (!showDrafts && propertyId != null && Number.isSafeInteger(propertyId) && propertyId > 0) url.searchParams.set("id", String(propertyId));
  return url.toString();
}

/** Use the existing owner tenancy workspace for long-stay money and move-in actions. */
export function longStayWorkspaceWebUrl(options: Pick<WebListingOptions, "webUrl" | "apiUrl" | "platform">): string {
  return new URL("/owner/long-stays", propertyListingWebUrl(options)).toString();
}
