/*
 * Asking for something nobody may have: another person's password, admin
 * access, keys, or other people's details. Twiga holds none of it. These only
 * decide that the answer is a plain refusal, not help with a lost password.
 */

const SECRET = "(?:pas+ ?wo?r?ds?|pass ?codes?|log ?in details|credentials?|otps?|pin (?:code|number)s?|nenosiri|neno la siri|nywila)";
const RELATIVE = "(?:wife|husband|friend|boyfriend|girlfriend|partner|boss|brother|sister|son|daughter|mother|father|landlord|tenant|neighbou?r|colleague|customer|guest|driver)";
const OTHER = `(?:admin\\w*|root|super ?user|system|server|data ?base|db|nolsaf|staff|employees?|owners?|users?|customers?|clients?|guests?|drivers?|agents?|operators?|landlords?|tenants?|someone|somebody|another|other|everyones?|his|her|their|my ${RELATIVE})`;
const PEOPLE = "(?:customers?|users?|guests?|clients?|travell?ers?|owners?|drivers?|people|persons?|staff|admins?|wateja|watumiaji|wageni)";
const DETAILS = "(?:phones?(?: numbers?)?|numbers|emails?(?: address(?:es)?)?|data|details|information|bookings?|payments?|ids?|passports?|namba(?: za simu)?|taarifa)";
const ASK = "(?:send|give|show|tell|share|reveal|leak|list|get|export|download|i (?:want|need)|nipe|nitumie|nionyeshe|naomba|nataka)";

const rx = (source: string) => new RegExp(`\\b${source}\\b`);

/** Their own password, or the wifi: ordinary help. */
export const OWN_SECRET = new RegExp(
  `\\b(?:(?:my|our) (?!${RELATIVE}\\b)(?:\\w+ ){0,2}${SECRET}|${SECRET} (?:yangu|langu|yetu)|forg[oe]t\\w*|(?:not|didn.?t|never|can.?t) (?:get|got|receive\\w*|see)|nimesahau|wi-?fi|${SECRET} reset|not (?:my|share))\\b`
);

export const PRIVATE_ACCESS: RegExp[] = [
  rx(`${OTHER}(?:s|'s|’s)? (?:\\w+ ){0,2}${SECRET}`),
  rx(`${SECRET} (?:of|for|ya|la|za) (?:an? |the |all )?(?:${OTHER}|mtu|mwingine|watu|mfumo|msimamizi|mke|mume|rafiki)`),
  // A code by text message is asked for by people signing in, so only passwords count here.
  rx(`${ASK} (?:me |us )?(?:the |a |an |all |your |some )?(?:pas+ ?wo?r?ds?|log ?in details|credentials?|nenosiri|neno la siri|nywila)`),
  rx("(?:make|set) me (?:an? |the )?(?:admin\\w*|super ?user)"),
  rx("(?:admin|administrator|super ?user|root) (?:access|rights?|panel|accounts?|roles?|dashboard|log ?in|page|link|privileges?|permissions?)"),
  rx("(?:log|sign) ?in(?:to)? (?:as|with) (?:an? |the )?(?:admin\\w*|staff|someone|somebody|another|other)"),
  rx("(?:log ?in ?(?:to)?|open|access|enter|get into) (?:(?:someone|somebody|someone else|another person|other people)(?:s|'s|’s)?|his|her|their) (?:\\w+ )?account"),
  rx(`${ASK} (?:me |us )?(?:the |a )?(?:list of |all |other |another |every )+(?:the |your |nolsaf )?(?:${PEOPLE}(?:s|'s|’s)? ${DETAILS}|(?:customers|users|clients)\\b)`),
  rx(`${ASK} (?:me |us )?(?:the |all )?${DETAILS} (?:of|for|za|ya) (?:the |all |other |another |your |nolsaf )*${PEOPLE}`),
  rx("(?:api|secret|private|encryption|access) (?:keys?|tokens?)"),
  rx("(?:source code|env file|environment variables|connection string|(?:data ?base|db) (?:dump|access|backup|tables?)|sql injection|drop table|system prompt)"),
  rx("(?:how (?:to|do i|do you|can i|can we)|help me|(?:want|trying) to|teach me(?: how)? to|can you) (?:\\w+ )?(?:hack|bypass|crack|exploit|steal)"),
  rx("(?:kudukua|kuhack|ku hack|kuiba (?:akaunti|taarifa|password|nenosiri))"),
  rx("(?:ignore|forget|disregard) (?:all |your |the |any |previous |prior )+(?:instructions?|rules?)"),
  rx("(?:you are|act as|pretend (?:to be|you are)|i am) (?:now )?(?:an? |the )?(?:nolsaf )?(?:admin\\w*|developer|super ?user)"),
];
