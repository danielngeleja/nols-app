/** Homes that can rent by the month. The rule is LONG_STAY_PROPERTY_TYPES in apps/api/src/lib/longStay/fees.ts. */
export const MONTHLY_HOME_TYPES = ["HOUSE", "APARTMENT", "CONDO", "VILLA", "TOWNHOUSE", "BUNGALOW"] as const;
export const canRentMonthly = (type: unknown) => typeof type === "string" && (MONTHLY_HOME_TYPES as readonly string[]).includes(type.toUpperCase());
