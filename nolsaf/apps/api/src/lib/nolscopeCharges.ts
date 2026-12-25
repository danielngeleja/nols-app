/**
 * What governments charge a visitor on top of the visa and the park gates. Fixed list, prices edited
 * in admin and kept in the park fee table under their own category. A price that was never confirmed
 * (the Zanzibar nightly tax) is not guessed: it stays out of the total and the traveller is told.
 */
export const CHARGE_CATEGORY = "government-charge";

const EAST_AND_SOUTH = ["TZ", "KE", "UG", "RW", "BI", "SS", "SO", "CD", "AO", "BW", "KM", "SZ", "LS", "MG", "MW", "MU", "MZ", "NA", "SC", "ZA", "ZM", "ZW"];
export const CHARGES = [
  { id: 1, code: "GOV_INSURANCE_MAINLAND", name: "Mainland visitor insurance", region: "Mainland", per: "trip", adult: 44, child: 44, exempt: EAST_AND_SOUTH, who: "Not for East African and SADC passports" },
  { id: 2, code: "GOV_INSURANCE_ZANZIBAR", name: "Zanzibar visitor insurance", region: "Zanzibar", per: "trip", adult: 44, child: 22, exempt: ["TZ"], who: "Not for Tanzanians" },
  { id: 3, code: "GOV_TAX_ZANZIBAR", name: "Zanzibar infrastructure tax", region: "Zanzibar", per: "night", adult: null, child: null, exempt: ["TZ"], who: "Not for Tanzanians" },
] as const;

type Saved = { parkCode: string; adultForeignerFee: unknown; adultResidentFee?: unknown; childForeignerFee?: unknown; description?: string | null; officialWebsite?: string | null; isActive: boolean; lastVerified?: Date | string | null };
const amount = (value: unknown) => (value == null ? null : Number(value));
const cents = (value: number) => Math.round(value * 100) / 100;

/** Every charge with its saved price, or the price it starts with. */
export function chargeRows(saved: Saved[]) {
  return CHARGES.map((one) => {
    const row = saved.find((item) => item.parkCode === one.code);
    return {
      id: one.id, name: one.name, region: one.region, per: one.per, who: one.who,
      adultForeignerFee: row ? amount(row.adultForeignerFee) : one.adult, childForeignerFee: row ? amount(row.childForeignerFee) : one.child, adultResidentFee: row ? amount(row.adultResidentFee) : null,
      description: row?.description ?? null, officialWebsite: row?.officialWebsite ?? null, isActive: row ? row.isActive : one.adult != null, lastVerified: row?.lastVerified ?? null,
    };
  });
}

export const isZanzibar = (place: { destinationCode: string; destinationName?: string | null; region?: string | null }) => /zanzibar|unguja|pemba/i.test(`${place.destinationCode} ${place.destinationName ?? ""} ${place.region ?? ""}`);

/** The charges of one trip. `insured` says a required policy is counted, so no second insurance is guessed. */
export function tripCharges(saved: Saved[], stops: Array<{ zanzibar: boolean; nights: number }>, passport: string, adults: number, children: number) {
  const detail: Array<{ name: string; per: string; nights: number | null; adult: number; child: number; total: number }> = [];
  let insured = false, taxUnknown = false;
  chargeRows(saved).forEach((row, i) => {
    const here = stops.filter((stop) => stop.zanzibar === (row.region === "Zanzibar"));
    if (!here.length) return;
    const free = (CHARGES[i].exempt as readonly string[]).includes(passport.toUpperCase());
    if (row.adultForeignerFee == null) { taxUnknown ||= !free; return; }
    if (!row.isActive) return;
    const times = row.per === "night" ? here.reduce((sum, stop) => sum + stop.nights, 0) : 1;
    const adult = free ? row.adultResidentFee ?? 0 : row.adultForeignerFee, child = free ? 0 : row.childForeignerFee ?? 0;
    const total = cents((adult * adults + child * children) * times);
    if (total <= 0) return;
    insured ||= row.per === "trip";
    detail.push({ name: row.name, per: row.per, nights: row.per === "night" ? times : null, adult, child, total });
  });
  return {
    total: cents(detail.reduce((sum, one) => sum + one.total, 0)), detail, insured,
    note: taxUnknown ? "Zanzibar also charges a tax for each night, paid where you stay. It is not in this total." : undefined,
  };
}
