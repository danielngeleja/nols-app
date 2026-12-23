/** The services an owner declared, as the guest reads them. One reading for the stay page and the event page. */
export const isParkingAmenity = (label: string) =>
  /^(?:(?:open|covered|free|paid|no) )?parking(?: for \d+ cars?)?(?:, (?:in the rent|extra each month|tzs [\d,.]+ a month)| \([^()]* tzs\))?$/i.test(label.trim());

export function normalizeOwnerDeclaredServices(servicesObj: any, servicesArray: string[], longStay: boolean) {
  const normalizeBoolean = (value: any) =>
    value === true ||
    value === "true" ||
    value === 1 ||
    value === "1" ||
    String(value || "").toLowerCase() === "yes";

  const addUnique = (items: string[], label: string) => {
    const cleaned = String(label || "").trim();
    if (!cleaned) return;
    if (!items.some((item) => item.toLowerCase() === cleaned.toLowerCase())) {
      items.push(cleaned);
    }
  };

  const tags = Array.isArray(servicesObj?.tags)
    ? servicesObj.tags.map((tag: any) => String(tag || "").trim()).filter(Boolean)
    : [];
  const allRawLabels = [...servicesArray, ...tags];
  const amenities: string[] = [];
  const included: string[] = [];
  const available: string[] = [];

  const addAmenity = (label: string, includedInPrice = false, availableService = true) => {
    addUnique(amenities, label);
    if (includedInPrice) addUnique(included, label);
    if (availableService && !includedInPrice) addUnique(available, label);
  };

  const parking = String(servicesObj?.parking || "").toLowerCase();
  const monthlyParking = longStay || servicesObj?.parkingPeriod === "month";
  const spaces = Number(servicesObj?.parkingSpaces);
  const covered = servicesObj?.parkingCovered;
  const parkingType = covered == null ? "Parking" : normalizeBoolean(covered) ? "Covered parking" : "Open parking";
  const parkingKind = `${parkingType}${Number.isInteger(spaces) && spaces > 0 ? ` for ${spaces} car${spaces === 1 ? "" : "s"}` : ""}`;
  if (parking === "free") {
    addAmenity(monthlyParking || parkingKind !== "Parking" ? parkingKind : "Free parking", true);
  } else if (parking === "paid") {
    const price = String(servicesObj?.parkingPrice || "").trim();
    const amount = Number(price);
    const shown = Number.isFinite(amount) && amount > 0 ? `TZS ${amount.toLocaleString("en-US")}` : "";
    addAmenity(monthlyParking ? `${parkingKind}${shown ? `, ${shown} a month` : ", extra each month"}` : price ? `Paid parking (${price} TZS)` : "Paid parking");
  } else if (longStay && parking === "no") {
    addAmenity("No parking");
  }
  if (normalizeBoolean(servicesObj?.playground)) addAmenity("Children's play area");
  if (normalizeBoolean(servicesObj?.cleaningService)) addAmenity("Cleaning service");

  if (normalizeBoolean(servicesObj?.breakfastIncluded)) addAmenity("Breakfast included", true);
  if (normalizeBoolean(servicesObj?.breakfastAvailable)) addAmenity("Breakfast available");
  if (normalizeBoolean(servicesObj?.restaurant)) addAmenity("Restaurant");
  if (normalizeBoolean(servicesObj?.bar)) addAmenity("Bar");
  if (normalizeBoolean(servicesObj?.pool)) addAmenity("Pool");
  if (normalizeBoolean(servicesObj?.sauna)) addAmenity("Sauna");
  if (normalizeBoolean(servicesObj?.laundry)) addAmenity("Laundry");
  if (normalizeBoolean(servicesObj?.roomService)) addAmenity("Room service");
  if (normalizeBoolean(servicesObj?.privateChef)) addAmenity("Private chef");
  if (normalizeBoolean(servicesObj?.security24)) addAmenity("24h security");
  if (normalizeBoolean(servicesObj?.cctv)) addAmenity("CCTV");
  if (normalizeBoolean(servicesObj?.firstAid)) addAmenity("First aid");
  if (normalizeBoolean(servicesObj?.fireExtinguisher)) addAmenity("Fire extinguisher");
  if (normalizeBoolean(servicesObj?.onSiteShop)) addAmenity("On-site shop");
  if (normalizeBoolean(servicesObj?.nearbyMall)) addAmenity("Nearby mall");
  if (normalizeBoolean(servicesObj?.socialHall)) addAmenity("Social hall");
  if (normalizeBoolean(servicesObj?.sportsGames)) addAmenity("Sports & games");
  if (normalizeBoolean(servicesObj?.gym)) addAmenity("Gym");
  if (normalizeBoolean(servicesObj?.wifi)) addAmenity("Free Wi-Fi", true);
  if (normalizeBoolean(servicesObj?.ac)) addAmenity("Air conditioning", true);

  allRawLabels
    .filter((service) => !/^(free|paid|no)$/.test(parking) || !isParkingAmenity(service))
    .filter((service) => !/^payment:\s*/i.test(service))
    .filter((service) => !/^(free cancellation|group stay)$/i.test(service))
    .filter((service) => !/^near\s+/i.test(service))
    .forEach((service) => {
      const includedInPrice = /^(free parking|breakfast included|free wi-?fi|air conditioning)$/i.test(service);
      addAmenity(service, includedInPrice);
    });

  return { amenities, included, available };
}

export function cleanPublicText(value: string) {
  let text = String(value || "");
  for (let i = 0; i < 4; i += 1) {
    text = text
      .replace(/&amp;/gi, "&")
      .replace(/&#x27;|&#39;/gi, "'")
      .replace(/&quot;/gi, '"')
      .replace(/&lt;/gi, "<")
      .replace(/&gt;/gi, ">")
      .replace(/&nbsp;/gi, " ");
  }

  return text
    .replace(/<[^>]*>/g, " ")
    .replace(/\s+/g, " ")
    .replace(/\s+([.,;:!?])/g, "$1")
    .replace(/([.!?])(?=[A-Z])/g, "$1 ")
    .trim();
}
