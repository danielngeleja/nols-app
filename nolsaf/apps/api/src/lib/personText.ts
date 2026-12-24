/**
 * Names and other short text typed by strangers, or read from their spreadsheets.
 * What is saved must stay plain text wherever it is opened later: a page, an email or a spreadsheet.
 */

// Control characters, zero-width marks and the marks that reverse the reading order of text.
// eslint-disable-next-line no-control-regex
const HIDDEN = /[\u0000-\u001f\u007f-\u009f\u00ad\u200b-\u200f\u2028-\u202e\u2060-\u2069\ufeff]/g;

export function personText(value: string, max: number): string {
  return value
    .replace(HIDDEN, " ")
    .replace(/[<>]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    // A spreadsheet runs a cell that starts with one of these.
    .replace(/^[=+\-@\uff1d\uff0b\uff0d\uff20\s]+(?=.)/u, "")
    .slice(0, max)
    .trim();
}

export function phoneText(value: string): string {
  return value.replace(/[^\d+ ]/g, "").replace(/(?!^)\+/g, "").replace(/ +/g, " ").trim().slice(0, 20);
}
