/** Phone entry only; bank account identifiers follow their separate validation. */
export function payoutPhoneInput(value: string) { return value.replace(/[^\d+]/g, "").replace(/(?!^)\+/g, "").slice(0, value.startsWith("+") ? 13 : 12); }
/** Match web's canonical wallet destination: 255 + nine national digits. */
export function payoutWalletNumber(value: string): string | null {
  const text = value.trim();
  if (!/^(?:\+?255|0)?[67]\d{8}$/.test(text)) return null;
  const national = text.replace(/^(?:\+?255|0)/, "");
  return `255${national}`;
}
