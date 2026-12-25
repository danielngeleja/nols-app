/**
 * What an owner must tell NoLSAF before a visit can be asked for. The API holds
 * the same rules (apps/api/src/lib/salesVisitRequests.ts); this copy only lets
 * the page say what is missing next to the field, before anything is sent.
 */
const JUNK = /^(test|testing|none|nothing|unknown|na|nil|abc|abcd|asd|asdf|qwerty|xyz)$/;

/** Two letters or more, and neither one key held down nor a word typed to get past the field. */
export function saysSomething(value: string) {
  const plain = value.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
  return (plain.match(/\p{L}/gu) ?? []).length >= 2 && !/^(.)\1+$/u.test(plain) && !JUNK.test(plain);
}

/** A Tanzanian mobile number in full: the code goes there by SMS. */
export function canRing(value: string) {
  if (!/^[+\d\s()-]+$/.test(value.trim())) return false;
  let digits = value.replace(/\D/g, "");
  if (digits.startsWith("00")) digits = digits.slice(2);
  if (digits.length === 10 && digits.startsWith("0")) digits = `255${digits.slice(1)}`;
  if (digits.length === 9) digits = `255${digits}`;
  if (/(\d)\1{6}/.test(digits)) return false;
  return /^255[67]\d{8}$/.test(digits);
}

export type VisitForm = { contactName: string; contactPhone: string; contactEmail: string; propertyName: string; propertyType: string; estimatedRooms: string; regionCode: string; location: string; owns: boolean; consent: boolean };
export type VisitGaps = Partial<Record<keyof VisitForm, string>>;

/** What one step still needs, by field, in the order the fields are read. */
export function visitGaps(form: VisitForm, step: number): VisitGaps {
  const gaps: VisitGaps = {};
  if (step === 0) {
    if (!form.propertyType) gaps.propertyType = "Choose the type";
    if (!saysSomething(form.propertyName)) gaps.propertyName = "Write the name guests know";
    if (!(Number(form.estimatedRooms) >= 1 && Number(form.estimatedRooms) <= 5000)) gaps.estimatedRooms = "How many?";
    if (!saysSomething(form.location)) gaps.location = "Write the town or area";
    if (!form.regionCode) gaps.regionCode = "Choose the region";
  }
  if (step === 2) {
    if (!saysSomething(form.contactName)) gaps.contactName = "Write your name";
    if (!canRing(form.contactPhone)) gaps.contactPhone = "Write a full Tanzanian mobile number";
    if (form.contactEmail.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(form.contactEmail.trim())) gaps.contactEmail = "Check the email";
    if (!form.owns) gaps.owns = "Only the owner or manager can ask";
    if (!form.consent) gaps.consent = "We need this to call you";
  }
  return gaps;
}
