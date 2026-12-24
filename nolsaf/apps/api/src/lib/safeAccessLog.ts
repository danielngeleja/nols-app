import { isPrivateSegment } from "./routeShape.js";

const CAPABILITY_PATH_SEGMENT =
  /(\/(?:payment-requests|reviews|menu|guest\/payment|guest\/review)\/)[^/?#\s]+/gi;
const SENSITIVE_QUERY_VALUE =
  /([?&](?:token|access_token|resetToken|paymentToken|reviewToken|publicToken)=)[^&#\s]*/gi;

/**
 * Redact bearer credentials embedded in URLs before an access logger, APM
 * agent, or error reporter sees them. Keep route shape for diagnostics while
 * ensuring the credential itself never reaches logs.
 */
export function redactSensitiveUrl(rawUrl: string | undefined): string {
  const value = String(rawUrl || "");
  const cut = value.search(/[?#]/);
  const path = (cut < 0 ? value : value.slice(0, cut))
    .split("/")
    .map((part) => (isPrivateSegment(part) ? "[REDACTED]" : part))
    .join("/");
  return (cut < 0 ? path : path + value.slice(cut))
    .replace(CAPABILITY_PATH_SEGMENT, "$1[REDACTED]")
    .replace(SENSITIVE_QUERY_VALUE, "$1[REDACTED]");
}
