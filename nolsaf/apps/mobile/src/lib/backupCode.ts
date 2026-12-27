/** Backup codes are eight letters and digits with a dash in the middle; the dash is added for the person. */
export function backupCodeInput(value: string): string {
  const raw = value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 8);
  return raw.length > 4 ? `${raw.slice(0, 4)}-${raw.slice(4)}` : raw;
}
