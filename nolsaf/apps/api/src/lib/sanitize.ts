/**
 * Sanitize user input to prevent XSS attacks
 * Removes HTML tags and escapes special characters
 */

export function sanitizeHtml(input: string | null | undefined): string {
  return sanitizeText(input);
}

/** Characters nobody types: control codes, and marks that make text read backwards. */
 
const HIDDEN = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g;

/**
 * Sanitize text content (preserves line breaks as \n)
 */
export function sanitizeText(input: string | null | undefined): string {
  if (!input) return '';

  // Remove HTML tags. The result is stored/displayed as plain text, so no
  // entity-escaping is applied (it would otherwise show up literally, e.g. "&#x27;").
  // A tag that is never closed ("<a href=...") goes too: put in a page, the page's
  // own next ">" would close it. "2 < 3" and "<3" stay as typed. Each step reads
  // the text once, so a flood of "<" cannot hold the server.
  return input
    .replace(HIDDEN, '')
    .replace(/<[a-z/!?][^<>]*>/gi, '')
    .replace(/<+/g, (run, at: number, all: string) => (/[a-z/!?]/i.test(all.charAt(at + run.length)) ? '' : run));
}

/**
 * Alias for sanitizeHtml for backward compatibility
 */
export const cleanHtml = sanitizeHtml;
