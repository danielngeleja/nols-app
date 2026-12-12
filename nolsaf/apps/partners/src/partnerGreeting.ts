type PartnerName = { fullName?: string | null; name?: string | null } | null | undefined;

/** Match the web workspace's Tanzania date and greeting, independent of device timezone. */
export function partnerGreeting(user: PartnerName, now = new Date()) {
  const timeZone = "Africa/Dar_es_Salaam";
  const hour = Number(new Intl.DateTimeFormat("en-GB", {hour:"numeric",hour12:false,timeZone}).format(now));
  const greeting = hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
  const name = user?.fullName?.trim() || user?.name?.trim() || "";
  const firstName = name.split(/\s+/)[0];
  return {
    salutation: greeting,
    firstName,
    title: firstName ? `${greeting}, ${firstName}` : greeting,
    date: new Intl.DateTimeFormat("en-GB", {weekday:"long",day:"numeric",month:"long",timeZone}).format(now)
  };
}
