/**
 * Display clean-up for admin alert text written before the server stopped
 * putting row ids in it (owner account alerts used to say "Owner #4.").
 */
export function cleanAlertBody(body: string): string {
  return body.replace(/^Owner #\d+\.\s*Open Account activity to review the change\.?$/, "An owner made this change. Open their account activity to review it.");
}
