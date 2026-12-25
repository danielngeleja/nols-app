/**
 * Twiga knowledge registry: customer-facing entries.
 *
 * Migrated from the original `automatedResponses.ts` if-chain, with stale
 * product claims corrected against the codebase:
 *   - Card payments go through AzamPay and CoralCommerce. There is no Stripe
 *     integration anywhere in the API; the old copy said there was.
 *   - Coverage is Tanzania. Kenya was deliberately removed from the public
 *     surface, so Twiga no longer advertises it.
 *   - The mobile app exists and has shipped. The old copy said it was "on our
 *     roadmap" and told users to bookmark the website instead.
 *   - "Plan With Us" was retired in September 2026 and is gone from here.
 *
 * Anything asserted here that could not be confirmed from code carries a
 * `verify` note.
 */

import type { TwigaEntry } from "./types";
import { PRIORITY } from "./types";

import { OWN_SECRET, PRIVATE_ACCESS } from "./privateAccess";

export const CUSTOMER_ENTRIES: TwigaEntry[] = [
  // ─── Critical ────────────────────────────────────────────────────────────
  {
    id: "emergency",
    audience: "both",
    priority: PRIORITY.CRITICAL,
    patterns: [
      /\b(emergency|sos|ambulance|police|fire brigade|accident|assaulted|robbed|stolen|in danger|life threatening)\b/,
    ],
    answer: {
      en: "If you are in danger, contact the emergency services first.\n\nTanzania:\nPolice 112 or 999\nFire 114\nAmbulance 114\n\nThen, when you are safe:\n1. Contact your accommodation\n2. Contact your embassy if you are a visitor\n3. Contact your travel insurer\n\nIf this affects a NoLSAF booking, tell me and I will put you straight through to our support team.",
      sw: "Kama uko hatarini, wasiliana na huduma za dharura kwanza.\n\nTanzania:\nPolisi 112 au 999\nZimamoto 114\nGari la wagonjwa 114\n\nUkishakuwa salama:\n1. Wasiliana na mahali unapofikia\n2. Wasiliana na ubalozi wako kama wewe ni mgeni\n3. Wasiliana na bima yako ya safari\n\nKama hili linahusu uhifadhi wa NoLSAF, niambie nitakuunganisha moja kwa moja na timu yetu ya msaada.",
    },
    followUps: ["Talk to a person"],
  },
  {
    id: "private-access",
    audience: "both",
    // A person or an emergency still wins; everything else gives way.
    priority: PRIORITY.CRITICAL - 5,
    exactOnly: true,
    patterns: PRIVATE_ACCESS,
    exclude: [OWN_SECRET],
    answer: {
      en: "I cannot help with that. I do not have anyone's password, and I cannot open an account, give admin access or share another person's details.\n\nIf it is your own account you cannot get into, you can reset your password yourself. If someone told you to ask for this, do not share anything with them, and tell our team.",
      sw: "Siwezi kusaidia na hilo. Sina nenosiri la mtu yeyote, na siwezi kufungua akaunti, kutoa ruhusa za msimamizi au kutoa taarifa za mtu mwingine.\n\nKama ni akaunti yako mwenyewe umeshindwa kuingia, unaweza kuweka nenosiri jipya mwenyewe. Kama mtu amekuambia uombe hili, usimpe taarifa yoyote, na uiambie timu yetu.",
    },
    links: [{ label: "Reset my password", href: "/account/forgot-password" }],
    followUps: ["Talk to a person"],
  },
  {
    id: "human-handoff",
    audience: "both",
    priority: PRIORITY.CRITICAL,
    patterns: [
      /\b(talk|speak|chat) to (a |an )?(human|person|agent|someone|real person|staff)\b/,
      /\b(human|real person|live agent|customer (care|service) (agent|rep))\b/,
      // "property manager" or "my manager booked this" is not a request for support.
      /\b(escalate|(speak|talk) (to|with) (a |the |your )?(supervisor|manager))\b/,
      /\b(nataka|naomba|nahitaji|niunganishe)\s+(kuongea|kuzungumza|kuwasiliana|na)\s+(na\s+)?(mtu|binadamu|wakala|timu|huduma kwa wateja)\b/,
      /\bhuduma kwa wateja\b/,
      /\b(you (are|re) (useless|not helping)|this (bot|is) not help)/,
    ],
    answer: {
      en: "Of course, I will pass this to our support team.\n\nSo they can pick it up quickly, tell me in one message what you need help with, and include your booking reference if it relates to a booking. Someone will reply in this same chat.",
      sw: "Hakuna shida, nitapeleka hili kwa timu yetu ya msaada.\n\nIli waweze kulishughulikia haraka, niambie kwa ujumbe mmoja unahitaji msaada gani, na uweke namba ya uhifadhi wako kama linahusu uhifadhi. Mtu atakujibu hapa hapa kwenye mazungumzo haya.",
    },
    verify: "Phase 3 replaces this copy with the real handoff action once the ticket thread exists.",
  },

  // ─── Conversation ────────────────────────────────────────────────────────
  {
    id: "festive-greeting",
    audience: "customer",
    priority: PRIORITY.CONVERSATION,
    patterns: [/^\s*(merry (christmas|x-?mas)|happy (new year|holidays|easter)|(heri ya|krismasi njema|heri za) ?(krismasi|mwaka mpya|pasaka|sikukuu)?)\b/],
    exclude: [/\b(hotel|room|apartment|stay|villa|lodge|chumba|hoteli|malazi)\b/],
    answer: {
      en: "Thank you, and the same to you and your family!\n\nAre you travelling for the holidays? Tell me where and I will look for a free place.",
      sw: "Asante, na kwako pia na familia yako!\n\nUnasafiri msimu huu wa sikukuu? Niambie wapi nami nitatafuta mahali palipo wazi.",
    },
    followUps: ["Stays in Dar es Salaam", "Stays in Zanzibar", "Stays in Arusha"],
  },
  {
    id: "greeting",
    audience: "customer",
    priority: PRIORITY.CONVERSATION,
    patterns: [
      /^\s*(hi+|hello+|hey+|yo|sup|greetings|good\s*(morning|afternoon|evening))\b/,
      /^\s*(jambo|habari|mambo|niaje|sasa|shikamoo|hujambo|salama|poa)\b/,
      /^\s*(hola|salut|bonjour|ol[aá]|marhaba|ni hao)\b/,
    ],
    answer: {
      en: "Karibu! I am Twiga, NoLSAF's assistant.\n\nI can find you a place to stay, check your dates, and help with transport, tours, payments and bookings. Where are you going?",
      sw: "Karibu! Mimi ni Twiga, msaidizi wa NoLSAF.\n\nNaweza kukutafutia mahali pa kukaa, kuangalia tarehe zako, na kukusaidia na usafiri, ziara, malipo na uhifadhi. Unakwenda wapi?",
    },
    followUps: ["Stays in Dar es Salaam", "Stays in Zanzibar", "Where is my booking?"],
  },
  {
    id: "goodbye",
    audience: "both",
    priority: PRIORITY.CONVERSATION,
    patterns: [
      /^\s*(goodbye|bye|see you|farewell|kwaheri|tutaonana)\b/,
      /^\s*(thank you|thanks|asante|cheers|got it|perfect|great|that is all|that's all)\b/,
    ],
    answer: {
      en: "Asante sana. Glad I could help.\n\nI am here whenever you need me. Safari njema!",
      sw: "Asante sana. Nimefurahi kukusaidia.\n\nNipo wakati wowote utakapohitaji. Safari njema!",
    },
  },

  // ─── Transactional ───────────────────────────────────────────────────────
  {
    id: "booking-status",
    audience: "customer",
    priority: PRIORITY.TRANSACTIONAL,
    patterns: [
      /\b(my|the) bookings?\b/,
      /\bbooking (status|reference|history|confirmation)\b/,
      /\b(where is|track|check on) (my|the) (booking|reservation|stay)\b/,
      /\b(did|has) my booking (go through|been confirmed)\b/,
    ],
    answer: {
      en: "You can see every booking under Account, then My Bookings. Each one shows its reference, current status, the property's contact details, payment status, and your check in and check out dates.\n\nStatus meanings:\nPending, the property has not confirmed yet\nConfirmed, you are all set\nCompleted, your stay has finished\nCancelled, see the refund terms on the booking\n\nIf a booking has been Pending for a long time you can message the property directly from the booking.",
      sw: "Unaweza kuona uhifadhi wako wote chini ya Akaunti, kisha Uhifadhi Wangu. Kila mmoja unaonyesha namba yake, hali yake, mawasiliano ya mwenye nyumba, hali ya malipo, na tarehe zako za kuingia na kutoka.\n\nMaana ya hali:\nInasubiri, mwenye nyumba bado hajathibitisha\nImethibitishwa, kila kitu kipo sawa\nImekamilika, muda wako wa kukaa umeisha\nImeghairiwa, angalia masharti ya kurudishiwa pesa\n\nKama uhifadhi umekaa Inasubiri kwa muda mrefu, unaweza kumtumia ujumbe mwenye nyumba moja kwa moja.",
    },
    links: [{ label: "My Bookings", href: "/account/bookings" }],
    verify: "Confirm /account/bookings is the correct path for the customer bookings list.",
  },
  {
    id: "payment-failed",
    audience: "customer",
    priority: PRIORITY.TRANSACTIONAL,
    patterns: [
      /\bpayment (failed|declined|error|problem|issue|not working|did not work|didn't work)\b/,
      /\b(paid|payment) but (not|no) (confirm|receipt|booking)\b/,
      /\b(money|pesa) (was |got )?(taken|deducted|debited)\b/,
      /\b(can'?t|cannot|unable to) pay\b/,
    ],
    answer: {
      en: "Sorry about that. Let us sort it out.\n\nIf money left your account but the booking did not confirm, do not pay again. Mobile money confirmations can lag by a few minutes, and the booking updates on its own once the payment clears.\n\nIf it has been longer than that, tell me your booking reference and I will pass this to our support team so they can trace the payment.\n\nIf the payment was declined outright, check that the number or card you used is active and has funds, then try again or use a different method.",
      sw: "Samahani kwa hilo. Turekebishe.\n\nKama pesa imetoka kwenye akaunti yako lakini uhifadhi haujathibitishwa, usilipe tena. Uthibitisho wa malipo ya simu unaweza kuchelewa dakika chache, na uhifadhi hujisasisha wenyewe malipo yakikamilika.\n\nKama imepita muda mrefu zaidi, niambie namba ya uhifadhi wako nitapeleka hili kwa timu yetu ya msaada wafuatilie malipo.\n\nKama malipo yamekataliwa moja kwa moja, hakikisha namba au kadi uliyotumia inafanya kazi na ina pesa, kisha jaribu tena au tumia njia nyingine.",
    },
    followUps: ["Talk to a person"],
  },
  {
    id: "cancellation-refund",
    audience: "customer",
    priority: PRIORITY.TRANSACTIONAL,
    patterns: [
      /\b(\w*ghairi\w*|(kurudishiwa|rudishiwa|rejeshewa) (pesa|hela|malipo))\b/,
      /\b(cancel|cancellation|cancelling)\b/,
      /\b(refund|money back|reimburse)\b/,
      // Someone asking where their money is wants the refund answer, not a
      // booking status. Without this it fell through to a fuzzy tie and landed
      // on whichever transactional entry happened to sort first.
      /\bwhere is my (money|refund|payment)\b/,
      /\b(change|modify|reschedule|move) (my )?(booking|dates|reservation)\b/,
    ],
    answer: {
      en: "To cancel: go to Account, then My Bookings, open the booking and choose Cancel. The refund follows the policy that was shown to you when you booked.\n\nPolicies vary by property:\nFlexible, full refund inside the stated window\nModerate, partial refund depending on timing\nStrict, limited refund once confirmed\n\nRefunds go back to the method you paid with. Mobile money is usually 1 to 3 days, card can take longer depending on your bank.\n\nIf you only want to change your dates rather than cancel, message the property directly from the booking first. That is often easier than cancelling and rebooking.",
      sw: "Kughairi: nenda Akaunti, kisha Uhifadhi Wangu, fungua uhifadhi na uchague Ghairi. Kurudishiwa pesa kunafuata masharti uliyoonyeshwa wakati wa kuhifadhi.\n\nMasharti hutofautiana kulingana na mahali:\nRahisi, unarudishiwa pesa zote ndani ya muda uliotajwa\nWastani, unarudishiwa sehemu kulingana na wakati\nMakali, unarudishiwa kidogo baada ya uthibitisho\n\nPesa hurudishwa kwa njia uliyotumia kulipa. Malipo ya simu huchukua siku 1 hadi 3, kadi inaweza kuchukua muda zaidi kulingana na benki yako.\n\nKama unataka tu kubadilisha tarehe badala ya kughairi, mtumie ujumbe mwenye nyumba kwanza moja kwa moja kutoka kwenye uhifadhi. Mara nyingi ni rahisi zaidi kuliko kughairi na kuhifadhi upya.",
    },
    links: [{ label: "My Bookings", href: "/account/bookings" }],
  },
  {
    id: "code-missing",
    audience: "customer",
    priority: PRIORITY.TRANSACTIONAL + 1,
    patterns: [
      /\b(did ?n.?t|did not|have not|haven.?t|never|not|no) (\w+ )?(get|got|receive|received|see|come|came|arrive|arrived) (\w+ ){0,3}(code|otp|sms)\b/,
      /\b(code|otp|sms) (has |did |is |does )?(not|never|n.?t|didnt|didn.?t|hasn.?t) (\w+ )?(come|came|arrive|arrived|received|sent|working)\b/,
      /\b(paid|payed) but (\w+ ){0,4}code\b/,
      /\b(sijapata|sijapokea|haijafika|haikufika) (\w+ ){0,3}(code|kodi|namba|otp|sms)\b/, /\b(code|namba|otp|sms) (yangu )?(haijafika|haikufika|haijaja)\b/,
    ],
    answer: {
      en: "Which code are you waiting for?\n\nYour booking code:\n1. Open My Bookings and pick the booking\n2. If it is paid, the code is on that page\n3. Paid but no code there? Tap \"Paid but did not get a check-in code?\" and we will check the payment. Please do not pay again\n\nYour sign in code:\n1. Check the number and the country code\n2. Wait a minute, then ask for a new one\n3. Still nothing? Sign in with your email and password instead",
      sw: "Unasubiri code gani?\n\nCode ya uhifadhi:\n1. Fungua Uhifadhi Wangu na uchague uhifadhi wako\n2. Kama umelipia, code ipo kwenye ukurasa huo\n3. Umelipa lakini hakuna code? Gusa \"Paid but did not get a check-in code?\" nasi tutaangalia malipo. Tafadhali usilipe tena\n\nCode ya kuingia:\n1. Hakikisha namba na msimbo wa nchi ni sahihi\n2. Subiri dakika moja, kisha omba nyingine\n3. Bado haijafika? Ingia kwa barua pepe na nenosiri",
    },
    links: [{ label: "My Bookings", href: "/account/bookings" }, { label: "Sign in", href: "/account/login" }],
    followUps: ["Where is my booking?", "Talk to a person"],
  },
  {
    // The code itself is never written in chat: transcripts are read by support, and it is what checks a guest in.
    id: "booking-code",
    audience: "customer",
    priority: PRIORITY.TRANSACTIONAL + 1,
    patterns: [
      /\b(booking|reservation|check.?in|arrival|my) (code|number|reference)\b/,
      /\bcode (for|of) (my |the )?(booking|stay|check.?in|reservation)\b/,
      /\b(where|find|lost|forgot|show|need|get|see) (\w+ ){0,3}code\b/,
      /\b(namba|code|kodi) (yangu )?ya (booking|uhifadhi|kuingia)\b/, /\b(namba|code) yangu\b/,
    ],
    exclude: [/\b(referr?al|promo|discount|voucher|country|partner|qr|pass|sign.?in|log.?in|otp|verification|dress)\b/, /\b(phone|account|card|room|contact) (number|reference)\b/],
    answer: {
      en: "Your booking code is on your booking:\n\n1. Sign in to NoLSAF\n2. Open Account, then My Bookings\n3. Tap your booking. The code is on that page, with a Copy button\n\nWe also send it by SMS and email when your payment is confirmed, so search your messages for \"NoLSAF\".\n\nShow it at reception when you arrive, and share it with nobody else. If the booking is not paid yet, it has no code.",
      sw: "Code yako ya uhifadhi ipo kwenye uhifadhi wako:\n\n1. Ingia kwenye NoLSAF\n2. Fungua Akaunti, kisha Uhifadhi Wangu\n3. Gusa uhifadhi wako. Code ipo kwenye ukurasa huo, na kitufe cha kunakili\n\nPia tunaituma kwa SMS na barua pepe malipo yakithibitishwa, hivyo tafuta \"NoLSAF\" kwenye ujumbe wako.\n\nIonyeshe mapokezi unapofika, na usimpe mtu mwingine. Kama uhifadhi haujalipiwa, bado hauna code.",
    },
    links: [{ label: "My Bookings", href: "/account/bookings" }],
    followUps: ["I paid but got no code", "I booked without an account", "How do I sign in?"],
  },
  {
    id: "booked-without-account",
    audience: "customer",
    priority: PRIORITY.TRANSACTIONAL + 1,
    patterns: [
      /\b(booked|book|booking|paid) (\w+ ){0,3}without (an |my |any )?(account|sign|log|regist)\w*/,
      /\bcan.?(t|not) (see|find) my booking\b/, /\bmy booking (is not|isn.?t|does not|doesn.?t) (show|there|appear|in)\w*/,
      /\bbila (akaunti|kujisajili)\b/,
    ],
    answer: {
      en: "You can still see it:\n\n1. Create an account, or sign in, with the same phone number you gave when you booked\n2. Open Account, then My Bookings\n\nBookings made with that number show up there. If yours does not, I can get you a person.",
      sw: "Bado unaweza kuuona:\n\n1. Fungua akaunti, au ingia, kwa namba ile ile ya simu uliyotoa ulipohifadhi\n2. Fungua Akaunti, kisha Uhifadhi Wangu\n\nUhifadhi uliofanywa kwa namba hiyo utaonekana hapo. Kama hauonekani, naweza kukuunganisha na mtu.",
    },
    links: [{ label: "Create an account", href: "/account/register" }, { label: "Sign in", href: "/account/login" }],
    followUps: ["Where is my booking code?", "Talk to a person"],
  },
  {
    id: "forgot-password",
    audience: "both",
    priority: PRIORITY.TRANSACTIONAL + 1,
    patterns: [
      /\b(forgot|forget|forgotten|reset|recover|lost) (\w+ ){0,2}(password|passcode)\b/,
      /\b(nimesahau|kusahau|badilisha) (\w+ )?(password|nenosiri|neno la siri)\b/,
    ],
    answer: {
      en: "Two ways back in:\n\n1. Fastest: choose Phone on the sign in page and we text you a 6 digit code. No password needed\n2. Or tap Forgot password, choose email or phone, and set a new one\n\nNoLSAF will never ask you for your password or your code in this chat.",
      sw: "Njia mbili za kurudi ndani:\n\n1. Ya haraka: chagua Phone kwenye ukurasa wa kuingia, tutakutumia code ya tarakimu 6. Huhitaji nenosiri\n2. Au gusa Forgot password, chagua barua pepe au simu, kisha weka jipya\n\nNoLSAF haitakuomba nenosiri au code yako kwenye mazungumzo haya.",
    },
    links: [{ label: "Reset password", href: "/account/forgot-password" }, { label: "Sign in", href: "/account/login" }],
    followUps: ["I did not get the code", "Talk to a person"],
  },
  {
    id: "how-to-sign-in",
    audience: "both",
    priority: PRIORITY.TRANSACTIONAL + 1,
    patterns: [
      /\b(how|where) (can|do|to|should) (i |we )?(\w+ )?(log ?in|sign ?in|login|access|open|enter)\b(?! (a|the) (property|listing|stay))/,
      /\b(access|open|enter|get into) (to )?my account\b/, /^\s*(log ?in|sign ?in)\s*\??$/,
      /\b(naingiaje|nitaingiaje|kuingia|ingia) (\w+ )?(kwenye|katika) akaunti\b/, /\bnaingiaje\b/,
    ],
    exclude: [/\b(can'?t|cannot|unable)\b/],
    answer: {
      en: "To get into your account:\n\n1. Tap Sign in below\n2. Phone: enter your number and the 6 digit code we text you. Email: enter your email and password. Or use a passkey if you set one up\n3. Open Account to see your bookings, codes and receipts\n\nNo account yet? You can create one with a phone number or email.",
      sw: "Kuingia kwenye akaunti yako:\n\n1. Gusa Ingia hapa chini\n2. Simu: weka namba yako na code ya tarakimu 6 tunayokutumia. Barua pepe: weka barua pepe na nenosiri. Au tumia passkey kama uliweka\n3. Fungua Akaunti kuona uhifadhi, code na risiti zako\n\nHuna akaunti? Unaweza kufungua kwa namba ya simu au barua pepe.",
    },
    links: [{ label: "Sign in", href: "/account/login" }, { label: "Create an account", href: "/account/register" }],
    followUps: ["I forgot my password", "I did not get the code", "Where is my booking code?"],
  },
  {
    id: "delete-account",
    audience: "both",
    priority: PRIORITY.TRANSACTIONAL + 1,
    patterns: [
      /\b(delete|close|remove|deactivate) (my |the )?account\b/, /\b(futa|funga) akaunti\b/,
    ],
    answer: {
      en: "You can ask for this yourself:\n\n1. Sign in and open Account, then Security\n2. Open Privacy\n3. Choose Delete your account\n\nIt closes your account and removes your personal data, so save any receipts you need first.",
      sw: "Unaweza kuomba mwenyewe:\n\n1. Ingia kisha fungua Akaunti, halafu Security\n2. Fungua Privacy\n3. Chagua Delete your account\n\nHii inafunga akaunti yako na kuondoa taarifa zako binafsi, hivyo hifadhi kwanza risiti unazohitaji.",
    },
    links: [{ label: "Privacy", href: "/account/security/privacy" }],
    followUps: ["Talk to a person"],
  },
  {
    // "How can I get my id" can mean three things, so ask instead of guessing.
    id: "which-id",
    audience: "customer",
    priority: PRIORITY.TRANSACTIONAL,
    patterns: [
      /\b(get|find|see|know|check|forgot|lost|need|where is|whats|what is) (my|the|an) (id|i\.d\.?|identity|identification|id (number|card)|booking id|user id)\b/,
      /\b(kitambulisho changu|id yangu)\b/,
    ],
    answer: {
      en: "Which ID do you mean?\n\n- Booking code: it is on your booking, under My Bookings, once you have paid\n- Your sign in: it is the email or phone number you registered with\n- National ID or passport: NoLSAF does not issue these\n\nIf it is something else, I can get you a person.",
      sw: "Unamaanisha ID gani?\n\n- Namba ya uhifadhi: ipo kwenye uhifadhi wako, sehemu ya Uhifadhi Wangu, ukishalipa\n- Kuingia kwenye akaunti: ni barua pepe au namba ya simu uliyojisajili nayo\n- Kitambulisho cha taifa au pasipoti: NoLSAF haitoi hivi\n\nKama ni kitu kingine, naweza kukuunganisha na mtu.",
    },
    links: [{ label: "My Bookings", href: "/account/bookings" }],
    followUps: ["I cannot sign in", "Where is my booking?", "Talk to a person"],
  },
  {
    id: "account-login",
    audience: "both",
    priority: PRIORITY.TRANSACTIONAL,
    patterns: [
      /\b(can'?t|cannot|unable to) (log ?in|sign ?in)\b/,
      /\b(forgot|reset|change) (my )?password\b/,
      /\b(locked out|account (is |was |has been )?(locked|blocked|suspended)|otp|two.?factor|2fa|passkey)\b/,
      /\b(update|change) (my )?(profile|email|phone number)\b/,
    ],
    answer: {
      en: "Let us get you in:\n\n1. On the sign in page choose Phone. We text you a 6 digit code, so you need no password\n2. Using email? Tap Forgot password and set a new one\n3. Code not coming? Check the number and country code, wait a minute, then ask again\n\nTo change your name, email or phone, open Account, then Profile.",
      sw: "Tukuingize:\n\n1. Kwenye ukurasa wa kuingia chagua Phone. Tunakutumia code ya tarakimu 6, hivyo huhitaji nenosiri\n2. Unatumia barua pepe? Gusa Forgot password na uweke jipya\n3. Code haifiki? Angalia namba na msimbo wa nchi, subiri dakika moja, kisha omba tena\n\nKubadilisha jina, barua pepe au simu, fungua Akaunti, kisha Wasifu.",
    },
    links: [{ label: "Sign in", href: "/account/login" }, { label: "Reset password", href: "/account/forgot-password" }],
    followUps: ["I did not get the code", "Talk to a person"],
  },

  // ─── Service ─────────────────────────────────────────────────────────────
  {
    id: "how-to-book",
    audience: "customer",
    priority: PRIORITY.SERVICE,
    patterns: [
      /\b(jinsi ya|nawezaje|nitawezaje|namna ya) (kuhifadhi|kubook|ku-?book|kuweka booking)\b/,
      /\bhow (can|do) i (book|reserve)\b/,
      /\bhow to (book|reserve|make a (booking|reservation))\b/,
      /\b(booking process|steps to book|i want to book|book now)\b/,
    ],
    exclude: [/\b(group|tour|transport|ride|taxi|ziara|usafiri|kikundi|ukumbi)\b/],
    answer: {
      en: "Booking takes three steps:\n\n1. Tell me the place, your dates and how many people\n2. Open a stay you like and pick a room\n3. Pay by mobile money, card or bank, and your booking is confirmed\n\nLet us start. Where are you going?",
      sw: "Kuhifadhi ni hatua tatu:\n\n1. Niambie mahali, tarehe zako na idadi ya watu\n2. Fungua malazi unayopenda na uchague chumba\n3. Lipa kwa simu, kadi au benki, na uhifadhi wako umethibitishwa\n\nTuanze. Unakwenda wapi?",
    },
    links: [{ label: "Browse properties", href: "/public/properties" }],
    followUps: ["Stays in Dar es Salaam", "Stays in Zanzibar", "What payment methods do you accept?"],
  },
  {
    id: "payment-methods",
    audience: "both",
    priority: PRIORITY.SERVICE,
    patterns: [
      /\b(payment methods?|ways to pay|how (can|do) i pay|what payment)\b/,
      /\b(mpesa|m-pesa|airtel money|mixx|halopesa|halo pesa|tigo pesa|mobile money)\b/,
      /\b(bank transfer|crdb|nmb|nbc)\b/,
      // "visa" on its own is not a card question. On a travel platform someone
      // typing it almost always means an entry visa, so the card reading has to
      // be qualified. "do you accept visa" is still caught by the pattern below.
      /\b(visa card|mastercard|credit card|debit card)\b/,
      /\bdo you (accept|take) \w+/,
      /\b(kulipa|nalipa|nalipaje|malipo) (kwa )?(njia|namna|vipi|gani)\b/,
    ],
    answer: {
      en: "You can pay with:\n\nMobile money: M-Pesa, Mixx by Yas, Airtel Money, HaloPesa. Usually instant.\nCard: Visa and Mastercard, debit or credit.\nBank transfer: CRDB, NMB, NBC and others, typically used for larger bookings.\n\nYou pick your method at checkout. Mobile money is the fastest option in Tanzania. Prices are shown in Tanzanian Shillings.",
      sw: "Unaweza kulipa kwa:\n\nMalipo ya simu: M-Pesa, Mixx by Yas, Airtel Money, HaloPesa. Kwa kawaida ni papo hapo.\nKadi: Visa na Mastercard, ya benki au ya mkopo.\nUhamisho wa benki: CRDB, NMB, NBC na nyingine, mara nyingi kwa uhifadhi mkubwa.\n\nUnachagua njia yako wakati wa kulipa. Malipo ya simu ndiyo ya haraka zaidi Tanzania. Bei zinaonyeshwa kwa Shilingi ya Tanzania.",
    },
    verify:
      "Confirm the live bank list. Routes exist for AzamPay bank transfers but the named banks are not enumerated in code.",
  },
  {
    id: "transport",
    audience: "customer",
    priority: PRIORITY.SERVICE,
    patterns: [
      /\b(jinsi ya|nawezaje|nitawezaje|namna ya) \w+ usafiri\b/,
      /\b(transport|ride|taxi|pickup|pick up|drop.?off|shuttle)\b/,
      /\b(airport (transfer|pickup|pick up))\b/,
      /\b(car hire|car rental|hire a car)\b/,
      /\bhow (do|can) i get (to|from|there|around)\b/,
      /\binter.?city\b/,
      /\b(usafiri|teksi|bajaji)\b/,
    ],
    answer: {
      en: "You add a ride while you book your stay:\n\n1. Choose a stay and start booking it\n2. Turn on \"Add a ride to the property\"\n3. Pick the airport, bus terminal or port, or type your address\n\nYou see the fare before you pay, and pay for both together. Rides are not sold on their own, and some areas have no drivers yet. Tell me where you will stay and I will check it and the price.",
      sw: "Unaongeza usafiri wakati wa kuhifadhi malazi:\n\n1. Chagua malazi na uanze kuhifadhi\n2. Washa \"Add a ride to the property\"\n3. Chagua uwanja wa ndege, kituo cha basi au bandari, au andika anwani yako\n\nUnaona nauli kabla ya kulipa, na unalipia vyote pamoja. Usafiri hauuzwi peke yake, na baadhi ya maeneo bado hayana madereva. Niambie utakaa wapi nikuangalizie pamoja na bei.",
    },
    links: [{ label: "My rides", href: "/account/rides" }],
    followUps: ["Airport pickup in Dar es Salaam", "Airport pickup in Zanzibar", "Airport pickup in Arusha"],
  },
  {
    id: "tours",
    audience: "customer",
    priority: PRIORITY.SERVICE,
    patterns: [
      /\b(jinsi ya|nawezaje|nitawezaje|namna ya) \w+ ziara\b/,
      /\b(tour|tours|excursion|day trip|guided)\b/,
      /\b(book|arrange) (a )?(safari|game drive|experience)\b/,
      /\b(tour operator|tour company|tour booking)\b/,
    ],
    answer: {
      en: "Tours and experiences are bookable on NoLSAF alongside your stay.\n\nYou browse tours, pick a date and the number of people, and book with the same payment methods as everything else. Operators on the platform are verified, and each one carries a rating and an operator level based on their track record.\n\nIf a tour is cancelled you are refunded under the terms shown at booking. Tell me where you are going and I can point you at what is there.",
      sw: "Ziara na matukio yanaweza kuhifadhiwa kwenye NoLSAF pamoja na mahali unapokaa.\n\nUnaangalia ziara, unachagua tarehe na idadi ya watu, na unahifadhi kwa njia zile zile za malipo. Waendeshaji kwenye jukwaa wamehakikiwa, na kila mmoja ana kiwango na daraja kulingana na rekodi yake.\n\nKama ziara itaghairiwa unarudishiwa pesa kwa masharti yaliyoonyeshwa wakati wa kuhifadhi. Niambie unakokwenda nami nitakuelekeza kwenye kilichopo.",
    },
    links: [{ label: "Browse tours", href: "/public/tour-packages" }],
    followUps: ["Tours in Zanzibar", "Safari in Serengeti"],
    verify:
      "Confirm customer-visible tour cancellation and refund wording against the tour cancellation scenarios already implemented.",
  },
  {
    id: "group-stay",
    audience: "customer",
    priority: PRIORITY.SERVICE,
    patterns: [
      /\bgroup (stay|booking|accommodation|travel|trip|transport)\b/,
      /\b(corporate|team) (booking|retreat|stay|event)\b/,
      /\b(wedding|conference) (accommodation|booking|guests)\b/,
      /\bschool trips?\b/,
      /\b(malazi ya kikundi|kikundi cha watu)\b/,
      /\b(large group|many rooms|lots of people|\d{2,} (people|guests|rooms))\b/,
    ],
    answer: {
      en: "Group Stay is for larger parties: families, company retreats, weddings, conferences, and school trips.\n\nHow it works: you submit a group request with your dates, headcount, and what you need. Properties respond with offers, you compare them, pick one, and pay a deposit to hold it. After that you manage the passenger list and the arrangements in one place, with a single point of contact instead of chasing rooms one by one.\n\nGroup transport can be arranged alongside it.",
      sw: "Group Stay ni kwa makundi makubwa: familia, mikutano ya makampuni, harusi, makongamano, na safari za shule.\n\nInavyofanya kazi: unawasilisha ombi la kikundi na tarehe zako, idadi ya watu, na unachohitaji. Wenye nyumba wanajibu kwa ofa, unazilinganisha, unachagua moja, na unalipa amana kushikilia. Baada ya hapo unasimamia orodha ya abiria na mipango mahali pamoja, na mtu mmoja wa kuwasiliana naye badala ya kufuatilia vyumba kimoja kimoja.\n\nUsafiri wa kikundi unaweza kupangwa pamoja na hilo.",
    },
    links: [{ label: "Start a group request", href: "/public/group-stays" }, { label: "My group stays", href: "/account/group-stays" }],
    followUps: ["Group stay in Dar es Salaam", "Group stay in Zanzibar", "Group stay in Arusha"],
  },
  {
    id: "long-stay",
    audience: "customer",
    priority: PRIORITY.SERVICE,
    patterns: [
      /\blong[- ]?(stays?|term) ?(rentals?|rent|homes?|lease)?\b/,
      /\b(rent(ing)?|homes?|houses?|apartments?|flats?) (\w+ )?(monthly|by the month|per month|for \d+ months)\b/,
      /\b(monthly (rent|rentals?|homes?|lease)|by the month)\b/,
      /\b((nyumba|chumba|apatimenti) (ya|za|cha) kupanga|kupanga (nyumba|kwa mwezi|miezi)|upangaji)\b/,
    ],
    answer: {
      en: "Long stays are homes rented by the month, for 3 to 24 months, with a proper lease.\n\n1. Choose a home, your lease length and a move-in date\n2. The landlord confirms within 24 hours\n3. Confirm your ID, then accept the lease in the app\n4. Pay the first month and a service fee by card. We hold the rent until you move in\n5. Walk through the home, pay the landlord the rest and get the keys\n\nTell me where you want to live and I will check what is on offer.",
      sw: "Upangaji wa muda mrefu ni nyumba za kupanga kwa mwezi, kwa miezi 3 hadi 24, zenye mkataba kamili.\n\n1. Chagua nyumba, urefu wa mkataba na tarehe ya kuhamia\n2. Mwenye nyumba anathibitisha ndani ya saa 24\n3. Thibitisha kitambulisho, kisha ukubali mkataba kwenye app\n4. Lipa mwezi wa kwanza na ada ya huduma kwa kadi. Tunashikilia kodi mpaka uhamie\n5. Kagua nyumba, mlipe mwenye nyumba kiasi kilichobaki na upokee funguo\n\nNiambie unataka kuishi wapi nikuangalizie zilizopo.",
    },
    links: [{ label: "Homes by the month", href: "/public/properties?rental=long-stay" }],
    followUps: ["What does a long stay cost?", "What do I need to rent by the month?", "Is a long stay safe?"],
  },
  {
    // Said when the live events cannot be read; otherwise bigEventAnswers.ts answers with the event itself.
    id: "event-stays",
    audience: "both",
    priority: PRIORITY.SERVICE,
    patterns: [
      /\b(marathons?|festivals?|afcon|matamasha|tamasha|event tickets?|matukio|tukio)\b/,
      /\b((upcoming|coming|next|which|what|any) events?|events? (coming|happening|calendar|stays?)|(for|to|near) the event)\b/,
    ],
    exclude: [/\b(cancel|refund|pay(ing|ment|ments)?|(my|our) booking|malipo|kulipa|venues?|ukumbi|kumbi|hire|host|harusi|wedding)\b/],
    answer: {
      en: "NoLSAF has a page for each big event, such as marathons, matches and festivals. It shows the days, the venue and the stays closest to it.\n\nArrive the day before and leave the day after, so you are rested and close. Entry and tickets come from the organiser, not from NoLSAF.\n\nWhich event are you going to?",
      sw: "NoLSAF ina ukurasa wa kila tukio kubwa, kama marathon, mechi na matamasha. Unaonyesha siku, mahali na malazi ya karibu zaidi.\n\nFika siku moja kabla na uondoke siku inayofuata, ili uwe karibu na umepumzika. Kiingilio na tiketi hutolewa na waandaaji, si NoLSAF.\n\nUnaenda tukio gani?",
    },
    links: [{ label: "See all events", href: "/public/events" }],
    followUps: ["Which nights should I book for the event?", "Where do I get event tickets?"],
  },
  {
    id: "event-hire",
    audience: "customer",
    priority: PRIORITY.SERVICE,
    patterns: [
      /\b(venues?|event (hire|spaces?|halls?)|halls?|(meeting|conference) rooms?)\b/,
      /\b(wedding|birthday|send ?-?off|graduation|kitchen party|house party|conference|workshop|seminar|photo ?shoot)\b/,
      /\b(host|hold|organi[sz]e) (an? )?(\w+ )?(event|party|function)\b/,
      /\b(ukumbi|kumbi|harusi|sherehe|mahafali|semina|kongamano)\b/,
    ],
    exclude: [/\b(cancel|refund|visa|weather|entrance hall)\b/],
    answer: {
      en: "NoLSAF hires out gardens, halls, rooftops and pool areas for weddings, send-offs, parties, meetings and more.\n\n1. Choose a venue that holds your guests\n2. Request your date and a package: half day, full day or evening\n3. The owner answers within 24 hours\n4. Pay through NoLSAF to book the date. We hold any deposit\n\nWhere is your event, and how many guests are coming?",
      sw: "NoLSAF inakodisha bustani, kumbi, maeneo ya juu ya majengo na ya mabwawa kwa harusi, send-off, sherehe, mikutano na zaidi.\n\n1. Chagua eneo linalotosha wageni wako\n2. Omba tarehe na kifurushi: nusu siku, siku nzima au jioni\n3. Mwenye eneo anajibu ndani ya saa 24\n4. Lipa kupitia NoLSAF kuhifadhi tarehe. Tunashikilia dhamana kama ipo\n\nTukio lako ni wapi, na wageni wangapi wanakuja?",
    },
    links: [{ label: "See event venues", href: "/public/properties?rental=events" }],
    followUps: ["Wedding venues in Dar es Salaam", "What does hiring a venue cost?", "Is the venue deposit refundable?"],
  },
  {
    id: "referrals",
    audience: "both",
    priority: PRIORITY.SERVICE,
    patterns: [
      /\b(referr?al|refer a friend|invite (a )?friend)\b/,
      /\b(referral (code|link|program|earnings))\b/,
    ],
    answer: {
      en: "Every account has its own referral code. Share it, and when someone signs up with it and completes their first booking, you both benefit.\n\nFind yours under Account, in the Referral section. You can copy the code or share a link straight to WhatsApp or SMS. The same section tracks what you have earned.",
      sw: "Kila akaunti ina namba yake ya rufaa. Igawe, na mtu akijisajili nayo na kukamilisha uhifadhi wake wa kwanza, nyote wawili mnanufaika.\n\nPata yako chini ya Akaunti, sehemu ya Rufaa. Unaweza kunakili namba au kushiriki kiungo moja kwa moja kwenda WhatsApp au SMS. Sehemu hiyo hiyo inafuatilia ulichopata.",
    },
    verify: "Confirm the current referral reward terms. Code grants a benefit but the amount is not stated in code.",
  },
  {
    id: "invoices-receipts",
    audience: "both",
    priority: PRIORITY.SERVICE,
    patterns: [
      // Deliberately excludes VAT, TRA, and fiscal receipts: those are an
      // owner compliance question, answered by `nrms-fiscal-receipts`.
      /\b(invoice|receipt|proof of payment)\b/,
      /\bneed (a )?(receipt|invoice)\b/,
    ],
    answer: {
      en: "Receipts and invoices are issued against your booking and are available from the booking itself. If you need one for a company or for reimbursement, open the booking and download it there.\n\nFor stays at properties that issue fiscal receipts, the receipt comes from the property once your payment is settled.\n\nIf you cannot find the document you need, tell me the booking reference and I will pass it to support.",
      sw: "Risiti na ankara zinatolewa kwa uhifadhi wako na zinapatikana kwenye uhifadhi wenyewe. Kama unahitaji kwa ajili ya kampuni au kurudishiwa gharama, fungua uhifadhi na uipakue hapo.\n\nKwa maeneo yanayotoa risiti za kodi, risiti inatoka kwa mwenye nyumba baada ya malipo yako kukamilika.\n\nKama hupati hati unayohitaji, niambie namba ya uhifadhi nitapeleka kwa msaada.",
    },
    verify: "Confirm which customer-facing surface exposes invoice download, and whether fiscal receipts reach customers directly.",
  },

  // ─── Onboarding ──────────────────────────────────────────────────────────
  {
    id: "signup",
    audience: "customer",
    priority: PRIORITY.ONBOARDING,
    patterns: [
      /\b(sign up|register|create (an )?account|how to join|registration)\b/,
      /\bwhat do i need to book\b/,
      /\b(documents?|requirements?) (needed|to book)\b/,
    ],
    exclude: [/\b(owner|host|landlord|driver|property|partner)\b/],
    answer: {
      en: "Signing up takes about two minutes. You need an email address or a phone number, and a way to pay.\n\nYou verify your email or phone with a one time code, and that is it. No documents needed to book as a guest.\n\nYou can also register as a property owner or as a driver if that is what you are after.",
      sw: "Kujisajili kunachukua kama dakika mbili. Unahitaji barua pepe au namba ya simu, na njia ya kulipa.\n\nUnathibitisha barua pepe au simu yako kwa namba ya mara moja, na ndiyo hiyo. Hakuna hati zinazohitajika kuhifadhi kama mgeni.\n\nUnaweza pia kujisajili kama mwenye nyumba au dereva kama ndiyo unachotaka.",
    },
    links: [{ label: "Create an account", href: "/account/register" }],
  },
  {
    id: "become-owner",
    audience: "both",
    priority: PRIORITY.ONBOARDING,
    patterns: [
      /\b(list|add) (my |a )?(property|hotel|lodge|apartment|house)\b/,
      /\bbecome (an? )?(owner|host)\b/,
      /\bregister (as |my )?(an? )?(owner|host|property)\b/,
      /\bi have a (property|hotel|lodge|apartment|guest house)\b/,
      /\b(owner|host) (registration|account|sign ?up)\b/,
    ],
    answer: {
      en: "Listing your property:\n\n1. Register as an owner\n2. Complete your profile and verify your identity\n3. Add the property, photos, description, amenities, and pricing\n4. Our team reviews the listing\n5. Once approved it goes live\n\nWhat you get: a verified badge, a booking dashboard, direct messaging with guests, payment collection by mobile money, card, and bank, and you set your own prices and cancellation policy.\n\nIf you run a hotel or lodge and want front desk, rooms, rates, and billing handled properly, ask me about NRMS.",
      sw: "Kuorodhesha jengo lako:\n\n1. Jisajili kama mwenye nyumba\n2. Kamilisha wasifu wako na uthibitishe utambulisho wako\n3. Ongeza jengo, picha, maelezo, huduma, na bei\n4. Timu yetu inapitia orodha yako\n5. Ikishakubaliwa inaanza kuonekana\n\nUnachopata: alama ya uhakiki, dashibodi ya uhifadhi, kutuma ujumbe moja kwa moja na wageni, kukusanya malipo kwa simu, kadi, na benki, na unaweka bei zako mwenyewe na masharti yako ya kughairi.\n\nKama unaendesha hoteli au lodge na unataka mapokezi, vyumba, bei, na bili vishughulikiwe vizuri, niulize kuhusu NRMS.",
    },
    links: [{ label: "Register as an owner", href: "/account/register?role=owner" }],
    verify: "Confirm the current listing review turnaround before quoting one. The old copy promised 24 to 48 hours.",
  },
  {
    id: "become-driver",
    audience: "both",
    priority: PRIORITY.ONBOARDING,
    patterns: [
      /\bbecome (a )?driver\b/,
      /\bregister (as )?(a )?driver\b/,
      /\bdriver (registration|account|sign ?up)\b/,
      /\b(drive for|join) nolsaf\b/,
      /\bi (have a car|want to drive)\b/,
    ],
    answer: {
      en: "Joining as a driver:\n\n1. Register with the driver role\n2. Submit your licence and vehicle details\n3. Pass verification\n4. Start receiving trip requests\n\nYou get trips from travellers who have already booked their stay, a dashboard to manage them, and reliable payment. Your vehicle, your schedule.",
      sw: "Kujiunga kama dereva:\n\n1. Jisajili kwa nafasi ya udereva\n2. Wasilisha leseni yako na taarifa za gari\n3. Pitia uhakiki\n4. Anza kupokea maombi ya safari\n\nUnapata safari kutoka kwa wasafiri ambao tayari wamehifadhi mahali pa kukaa, dashibodi ya kuzisimamia, na malipo ya uhakika. Gari lako, ratiba yako.",
    },
    links: [{ label: "Register as a driver", href: "/account/register?role=driver" }],
  },

  // ─── Catalogue ───────────────────────────────────────────────────────────
  {
    id: "properties",
    audience: "customer",
    priority: PRIORITY.CATALOGUE,
    patterns: [
      /\b(propert(y|ies)|accommodation|hotel|lodge|resort|apartment|villa|guest house|hostel|bungalow|homestay)\b/,
      /\b(where|place|somewhere) to (stay|sleep)\b/,
      /\b(place|apartment|house|home|room) for (rent|tonight)\b/,
    ],
    exclude: [/\b(list|add|register|become|my property|i have)\b/],
    answer: {
      en: "NoLSAF has hotels, lodges, apartments, villas and guest houses, each checked before it goes live.\n\nTell me the place, your dates and how many people, and I will show you what is free. Where are you going?",
      sw: "NoLSAF ina hoteli, lodge, apatimenti, villa na nyumba za wageni, na kila moja imekaguliwa kabla ya kuonekana.\n\nNiambie mahali, tarehe zako na idadi ya watu, nami nitakuonyesha yaliyo wazi. Unakwenda wapi?",
    },
    links: [{ label: "Browse properties", href: "/public/properties" }],
    followUps: ["Stays in Dar es Salaam", "Stays in Zanzibar", "Stays in Arusha"],
  },
  {
    id: "amenities",
    audience: "customer",
    priority: PRIORITY.CATALOGUE,
    patterns: [
      /\b(amenit(y|ies)|facilit(y|ies)|what is included|what's included)\b/,
      /\b(wifi|parking|swimming pool|breakfast|air conditioning|gym|laundry|hot water)\b/,
    ],
    answer: {
      en: "Each listing shows its full amenity list. Common ones are WiFi, parking, pool, breakfast, air conditioning, gym, restaurant, laundry, kitchen, TV, hot water, and a safe.\n\nUse the amenity filters when searching so you only see places that have what you need.",
      sw: "Kila orodha inaonyesha huduma zake zote. Za kawaida ni WiFi, maegesho, bwawa, kifungua kinywa, kiyoyozi, jimu, mgahawa, kufua nguo, jiko, TV, maji ya moto, na sefu.\n\nTumia vichujio vya huduma wakati wa kutafuta ili uone tu maeneo yenye unachohitaji.",
    },
  },
  {
    id: "pricing",
    audience: "customer",
    priority: PRIORITY.CATALOGUE,
    patterns: [
      /\b(how much|price|cost|pricing|budget|affordable|cheap|expensive)\b/,
      /\b(discount|promotion|deal|offer)\b/,
    ],
    exclude: [/\b(commission|you (take|charge)|your (fee|cut))\b/],
    answer: {
      en: "Each place sets its own price for a night, in Tanzanian Shillings. You see the full total before you pay.\n\nTell me the place and your budget, for example \"hotel in Arusha under 100,000\", and I will look.",
      sw: "Kila mahali huweka bei yake ya usiku, kwa Shilingi ya Tanzania. Utaona jumla yote kabla ya kulipa.\n\nNiambie mahali na bajeti yako, kwa mfano \"hoteli Arusha chini ya 100,000\", nami nitatafuta.",
    },
    verify:
      "The old copy quoted TZS bands for budget, mid range, and premium. Removed rather than restated, since nothing in code backs those numbers.",
    followUps: ["Stays in Dar es Salaam", "Stays in Zanzibar", "Which payment methods can I use?"],
  },
  {
    id: "check-in-out",
    audience: "customer",
    priority: PRIORITY.CATALOGUE,
    patterns: [
      /\bcheck.?(in|out)\b/,
      /\b(early (arrival|check)|late (departure|check))\b/,
      /\bwhat time (can i|do i) (arrive|leave|check)\b/,
    ],
    answer: {
      en: "Check in and check out times are set by each property and shown on the listing and on your booking confirmation. Most are check in from early afternoon and check out in the late morning.\n\nNeed to arrive early or leave late? Message the property directly from your booking. Many will accommodate it depending on availability, some charge a little extra.",
      sw: "Saa za kuingia na kutoka zinawekwa na kila mwenye jengo na zinaonyeshwa kwenye orodha na kwenye uthibitisho wa uhifadhi wako. Mara nyingi ni kuingia mchana na kutoka asubuhi.\n\nUnahitaji kufika mapema au kuondoka kuchelewa? Mtumie ujumbe mwenye jengo moja kwa moja kutoka kwenye uhifadhi wako. Wengi watakubali kulingana na upatikanaji, wengine wanatoza kidogo.",
    },
  },
  {
    id: "reviews",
    audience: "customer",
    priority: PRIORITY.CATALOGUE,
    patterns: [
      /\b(review|rating|stars?|feedback|testimonial)\b/,
      /\bis \w+ (any )?good\b/,
    ],
    answer: {
      en: "After a completed stay you can leave a review from Account, My Bookings, on the booking itself. You rate out of five and write what you thought, and properties can respond.\n\nWhen you are choosing a place, read the recent reviews rather than just the average, and look for the verified badge. Reviews only come from guests who actually stayed.",
      sw: "Baada ya kukaa na kumaliza, unaweza kuandika maoni kutoka Akaunti, Uhifadhi Wangu, kwenye uhifadhi wenyewe. Unatoa alama kati ya tano na unaandika ulichofikiri, na wenye majengo wanaweza kujibu.\n\nUnapochagua mahali, soma maoni ya karibuni badala ya wastani tu, na tafuta alama ya uhakiki. Maoni yanatoka kwa wageni waliokaa kweli.",
    },
  },
  {
    id: "nearby",
    audience: "customer",
    priority: PRIORITY.CATALOGUE,
    patterns: [
      /\b(nearby|near me|close to|around me|how far|distance)\b/,
      /\bwhat is (near|around|close)\b/,
    ],
    answer: {
      en: "Listings show what is around them: hospitals, restaurants, cafes, beaches, markets, fuel, bus stations, the airport distance, and nearby attractions.\n\nTo search by distance from you, turn on location, open the filters, enable Nearby Me, and set a radius. Results come back sorted by how close they are.",
      sw: "Orodha zinaonyesha vilivyo karibu nazo: hospitali, migahawa, mikahawa, fukwe, masoko, mafuta, vituo vya mabasi, umbali wa uwanja wa ndege, na vivutio vya karibu.\n\nKutafuta kwa umbali kutoka ulipo, washa eneo, fungua vichujio, washa Karibu Nami, na weka eneo. Matokeo yanarudi yakipangwa kwa ukaribu.",
    },
  },

  // ─── Destinations ────────────────────────────────────────────────────────
  {
    id: "dest-zanzibar",
    audience: "customer",
    priority: PRIORITY.DESTINATION,
    patterns: [
      /\b(zanzibar|unguja|pemba|stone town|nungwi|kendwa|paje|jambiani|matemwe)\b/,
    ],
    answer: {
      en: "Zanzibar:\n\nNungwi, northern beaches, lively\nKendwa, calm water, beachfront lodges\nPaje, kite surfing, laid back\nStone Town, UNESCO heritage, culture and history\nJambiani, quiet and local\nMatemwe, close to Mnemba for diving\nPemba, remote, excellent diving\n\nThings to do: spice tours, snorkelling, dhow cruises, Stone Town walks, Prison Island, Jozani Forest.\n\nSearch Zanzibar to see what is available, and you can add transport from the ferry or the airport to wherever you are staying.",
      sw: "Zanzibar:\n\nNungwi, fukwe za kaskazini, zenye shughuli\nKendwa, maji matulivu, lodge za ufukweni\nPaje, kite surfing, tulivu\nStone Town, urithi wa UNESCO, utamaduni na historia\nJambiani, kimya na cha kienyeji\nMatemwe, karibu na Mnemba kwa kupiga mbizi\nPemba, mbali, kupiga mbizi kuzuri sana\n\nVitu vya kufanya: ziara za viungo, snorkelling, safari za dhow, matembezi ya Stone Town, Prison Island, Msitu wa Jozani.\n\nTafuta Zanzibar kuona kilichopo, na unaweza kuongeza usafiri kutoka kivukoni au uwanja wa ndege hadi unapokaa.",
    },
    links: [{ label: "Stays in Zanzibar", href: "/public/properties?q=Zanzibar" }],
    verify: "Confirm the properties search query parameter before shipping these destination deep links.",
  },
  {
    id: "dest-dar",
    audience: "customer",
    priority: PRIORITY.DESTINATION,
    patterns: [
      /\b(dar es salaam|dar|dsm|kariakoo|masaki|oyster bay|mikocheni|kigamboni|bongoyo)\b/,
    ],
    answer: {
      en: "Dar es Salaam:\n\nMasaki and Oyster Bay, upmarket, restaurants, ocean views\nCity centre, business and markets\nMikocheni, residential and quieter, good mid range stays\nKigamboni, by the beach\nBongoyo Island, easy day trip\n\nDar is where most trips start. The ferry to Zanzibar takes about two hours, and Julius Nyerere International connects to the rest of the country. Airport transfers are bookable with your stay.",
      sw: "Dar es Salaam:\n\nMasaki na Oyster Bay, za kifahari, migahawa, mandhari ya bahari\nKatikati ya mji, biashara na masoko\nMikocheni, za makazi na tulivu, maeneo mazuri ya bei ya kati\nKigamboni, ufukweni\nKisiwa cha Bongoyo, safari rahisi ya siku moja\n\nDar ndipo safari nyingi zinaanzia. Kivuko kwenda Zanzibar kinachukua kama saa mbili, na Julius Nyerere International inaunganisha na nchi nzima. Usafiri wa uwanja wa ndege unaweza kuhifadhiwa pamoja na mahali unapokaa.",
    },
  },
  {
    id: "dest-northern",
    audience: "customer",
    priority: PRIORITY.DESTINATION,
    patterns: [
      /\b(arusha|moshi|kilimanjaro|serengeti|ngorongoro|tarangire|lake manyara|northern circuit)\b/,
    ],
    answer: {
      en: "Northern Tanzania:\n\nKilimanjaro, the highest peak in Africa at 5,895m, treks run five to nine days from Moshi\nSerengeti, the Great Migration and the Big Five\nNgorongoro Crater, extraordinary density of wildlife\nTarangire, elephants and baobabs\nLake Manyara, flamingos and tree climbing lions\nArusha, the gateway town and the base for most safaris\n\nMost people base themselves in Arusha and arrange game drives from there. We have lodges and hotels across the circuit, and tours are bookable alongside them.",
      sw: "Kaskazini mwa Tanzania:\n\nKilimanjaro, kilele kirefu zaidi Afrika chenye mita 5,895, safari zinachukua siku tano hadi tisa kutoka Moshi\nSerengeti, Uhamiaji Mkuu na Wanyama Watano Wakubwa\nNgorongoro Crater, wanyama wengi wa ajabu\nTarangire, tembo na mibuyu\nLake Manyara, flamingo na simba wanaopanda miti\nArusha, mji wa lango na kituo cha safari nyingi\n\nWatu wengi hukaa Arusha na kupanga safari za wanyama kutoka hapo. Tuna lodge na hoteli katika eneo lote, na ziara zinaweza kuhifadhiwa pamoja nazo.",
    },
  },
  {
    id: "dest-tanzania",
    audience: "customer",
    priority: PRIORITY.DESTINATION,
    patterns: [
      /\b(tanzania|tanzanian|dodoma|mwanza|mbeya|iringa|morogoro|tanga|mtwara|tabora|lake victoria|selous|nyerere national|ruaha|mikumi|udzungwa|bagamoyo)\b/,
      /\bwhere (should|can) i (go|visit|travel)\b/,
      /\b(best|top|popular) (place|destination)\b/,
    ],
    answer: {
      en: "Tanzania has a lot more than the famous names:\n\nDodoma, the capital\nMwanza, on Lake Victoria\nMbeya, highlands and coffee country\nMorogoro, the Uluguru mountains and the way into Mikumi\nNyerere, formerly Selous, the largest reserve in Africa\nRuaha, remote and uncrowded\nUdzungwa, rainforest hiking\nTanga and Bagamoyo, quiet coast and history\n\nGood combinations: Zanzibar with Serengeti for beach and safari, Kilimanjaro with Zanzibar for climb then recover, or Dar with Arusha and Zanzibar for the full run.\n\nWhat kind of trip are you after?",
      sw: "Tanzania ina mengi zaidi ya majina maarufu:\n\nDodoma, makao makuu\nMwanza, kwenye Ziwa Victoria\nMbeya, nyanda za juu na kahawa\nMorogoro, milima ya Uluguru na njia ya kuingia Mikumi\nNyerere, zamani Selous, hifadhi kubwa kuliko zote Afrika\nRuaha, mbali na yenye watu wachache\nUdzungwa, matembezi ya msitu wa mvua\nTanga na Bagamoyo, pwani tulivu na historia\n\nMchanganyiko mzuri: Zanzibar na Serengeti kwa fukwe na wanyama, Kilimanjaro na Zanzibar kwa kupanda kisha kupumzika, au Dar na Arusha na Zanzibar kwa safari kamili.\n\nUnataka safari ya aina gani?",
    },
  },
  {
    id: "safari",
    audience: "customer",
    priority: PRIORITY.DESTINATION,
    patterns: [
      /\b(safari|game drive|wildlife|big five|migration|national park|game reserve)\b/,
      /\b(lion|elephant|rhino|leopard|wildebeest|zebra|giraffe|flamingo)\b/,
    ],
    exclude: [/\bsafari njema\b/],
    answer: {
      en: "Safari in Tanzania:\n\nSerengeti, the Great Migration and the Big Five\nNgorongoro Crater, the densest wildlife viewing in the country\nTarangire, elephant herds and baobabs\nRuaha and Nyerere, remote and much quieter\n\nTypes: game drives, walking safaris, balloon safaris, and camping safaris.\n\nBest viewing is the dry seasons, June to October and December to February. Book a lodge as your base and add the game drives, or book a tour that packages both.",
      sw: "Safari za wanyama Tanzania:\n\nSerengeti, Uhamiaji Mkuu na Wanyama Watano Wakubwa\nNgorongoro Crater, wanyama wengi zaidi nchini\nTarangire, makundi ya tembo na mibuyu\nRuaha na Nyerere, mbali na tulivu zaidi\n\nAina: safari za gari, za miguu, za puto, na za kambi.\n\nWakati mzuri zaidi ni majira ya kiangazi, Juni hadi Oktoba na Desemba hadi Februari. Hifadhi lodge kama kituo chako kisha ongeza safari za wanyama, au hifadhi ziara inayojumuisha vyote.",
    },
  },

  // ─── Travel info ─────────────────────────────────────────────────────────
  {
    id: "best-time",
    audience: "customer",
    priority: PRIORITY.TRAVEL_INFO,
    patterns: [
      /\b(hali ya hewa|wakati mzuri wa (kutembelea|kuja|kusafiri)|msimu (mzuri|wa mvua|wa kiangazi)|masika)\b/,
      /\b(best (time|months?)|when to (visit|go|travel)|weather|season|climate|rainy|dry season)\b/,
    ],
    answer: {
      en: "When to visit Tanzania:\n\nJune to October, cool and dry, the best wildlife viewing and the peak season\nDecember to February, warm and dry, good all round\nMarch to May, the long rains, lush and much cheaper\nNovember, short rains, usually manageable\n\nBeaches work year round. Kilimanjaro is best January to March and June to October. The Great Migration is in the Serengeti roughly July to October.\n\nWet season means fewer people and lower prices, dry season means better sightings.",
      sw: "Wakati wa kutembelea Tanzania:\n\nJuni hadi Oktoba, baridi na kavu, wanyama wanaonekana vizuri zaidi na ni msimu wa watu wengi\nDesemba hadi Februari, joto na kavu, nzuri kwa kila kitu\nMachi hadi Mei, masika, kijani na bei nafuu zaidi\nNovemba, vuli, kwa kawaida si shida\n\nFukwe ni nzuri mwaka mzima. Kilimanjaro ni bora Januari hadi Machi na Juni hadi Oktoba. Uhamiaji Mkuu upo Serengeti kuanzia Julai hadi Oktoba.\n\nMsimu wa mvua una watu wachache na bei nafuu, msimu wa kiangazi una wanyama wanaoonekana vizuri.",
    },
  },
  {
    id: "visa",
    audience: "customer",
    priority: PRIORITY.TRAVEL_INFO,
    patterns: [
      /\b(visa|passport|immigration|entry requirement|travel document|permit to enter)\b/,
    ],
    answer: {
      en: "Entry to Tanzania:\n\nYour passport should be valid for at least six months from the date you arrive.\n\nMost nationalities can get a visa on arrival or apply for an e-visa in advance through the official immigration service. There is also an East Africa Tourist Visa that covers multiple countries in the region.\n\nRequirements change, so check the official Tanzanian immigration site and your own government's travel advice before you fly. I would rather you verify than take my word for it.",
      sw: "Kuingia Tanzania:\n\nPasipoti yako inatakiwa iwe halali kwa angalau miezi sita kutoka siku unayowasili.\n\nRaia wa nchi nyingi wanaweza kupata viza wakiwasili au kuomba e-visa mapema kupitia idara rasmi ya uhamiaji. Kuna pia Viza ya Utalii ya Afrika Mashariki inayohusisha nchi kadhaa za ukanda.\n\nMasharti hubadilika, hivyo angalia tovuti rasmi ya uhamiaji Tanzania na ushauri wa serikali yako kabla ya kusafiri. Ni bora uhakikishe kuliko kuniamini mimi.",
    },
    verify: "Visa fees deliberately not quoted. The old copy stated 50 USD and 100 USD, which goes stale and is not ours to promise.",
  },
  {
    id: "health",
    audience: "customer",
    priority: PRIORITY.TRAVEL_INFO,
    patterns: [
      /\b(vaccination|vaccine|yellow fever|malaria|health|hospital|pharmacy|mosquito|travel insurance)\b/,
    ],
    answer: {
      en: "Health notes for Tanzania:\n\nYellow fever, a certificate is often required depending on where you are travelling from\nMalaria, take prophylaxis, use repellent and a net\nWater, drink bottled or filtered\nSun, it is stronger than you expect\n\nCommonly recommended: yellow fever, hepatitis A and B, typhoid, and your routine vaccines.\n\nSee a travel clinic four to six weeks before you go, and take out travel insurance. Bring your own prescriptions, pharmacies here may not stock everything. I am not a medical service, so please confirm all of this with a doctor.",
      sw: "Taarifa za afya kwa Tanzania:\n\nHoma ya manjano, cheti mara nyingi kinahitajika kulingana na unakotoka\nMalaria, tumia dawa za kinga, dawa ya mbu na chandarua\nMaji, kunywa ya chupa au yaliyochujwa\nJua, ni kali kuliko unavyotegemea\n\nZinazoshauriwa mara nyingi: homa ya manjano, hepatitis A na B, typhoid, na chanjo zako za kawaida.\n\nOna kliniki ya safari wiki nne hadi sita kabla ya kwenda, na kata bima ya safari. Beba dawa zako mwenyewe, maduka ya dawa hapa yanaweza yasiwe na kila kitu. Mimi si huduma ya matibabu, hivyo tafadhali thibitisha haya yote na daktari.",
    },
  },
  {
    id: "money",
    audience: "customer",
    priority: PRIORITY.TRAVEL_INFO,
    patterns: [
      /\b(currency|exchange rate|forex|shilling|tzs|atm|cash|tipping|how much to tip)\b/,
    ],
    exclude: [/\b(payment method|how (can|do) i pay|mpesa|m-pesa)\b/],
    answer: {
      en: "Money in Tanzania:\n\nThe currency is the Tanzanian Shilling. US dollars are widely accepted in tourist areas, bring clean notes printed after 2006.\n\nATMs are in all the major towns and take Visa and Mastercard. Mobile money is everywhere and is easier than cash for most things. Change money at banks or licensed bureaux, not on the street.\n\nTipping is customary but not obligatory: guides and drivers per day, and around five to ten percent in restaurants if no service charge has been added.",
      sw: "Pesa Tanzania:\n\nSarafu ni Shilingi ya Tanzania. Dola za Marekani zinakubalika sana maeneo ya watalii, beba noti safi zilizochapishwa baada ya 2006.\n\nATM zipo miji yote mikubwa na zinakubali Visa na Mastercard. Malipo ya simu yapo kila mahali na ni rahisi kuliko fedha taslimu kwa mambo mengi. Badilisha pesa benki au kwenye maduka yenye leseni, si barabarani.\n\nKutoa bakshishi ni desturi lakini si lazima: waongozaji na madereva kwa siku, na kama asilimia tano hadi kumi mgahawani kama hakuna gharama ya huduma iliyoongezwa.",
    },
    verify: "Exchange rates removed. The old copy hardcoded 2,500 TZS to the dollar, which drifts.",
  },
  {
    id: "connectivity",
    audience: "customer",
    priority: PRIORITY.TRAVEL_INFO,
    patterns: [
      /\b(sim card|mobile data|roaming|internet|network coverage|stay connected)\b/,
    ],
    exclude: [/\bwifi\b.*\b(amenit|includ|filter)\b/],
    answer: {
      en: "Staying connected:\n\nA local SIM is cheap and by far the easiest option. Buy one at the airport or any phone shop, you will need your passport to register it. Vodacom, Airtel, Tigo, and Halotel all work well, and data bundles are inexpensive.\n\nWiFi is normal in city hotels and restaurants. Safari lodges usually have it but it can be slow, and in remote parks there is often no coverage at all.\n\nDownload offline maps before you head out on safari.",
      sw: "Kubaki na mawasiliano:\n\nLaini ya hapa ni nafuu na ndiyo njia rahisi zaidi. Nunua uwanja wa ndege au duka lolote la simu, utahitaji pasipoti yako kuisajili. Vodacom, Airtel, Tigo, na Halotel zote zinafanya kazi vizuri, na vifurushi vya data ni nafuu.\n\nWiFi ni ya kawaida kwenye hoteli na migahawa ya mjini. Lodge za safari kwa kawaida zinayo lakini inaweza kuwa ya polepole, na kwenye hifadhi za mbali mara nyingi hakuna mtandao kabisa.\n\nPakua ramani za nje ya mtandao kabla ya kwenda safari ya wanyama.",
    },
  },
  {
    id: "packing",
    audience: "customer",
    priority: PRIORITY.TRAVEL_INFO,
    patterns: [/\b(what to (pack|bring|wear)|packing list|luggage|dress code)\b/],
    answer: {
      en: "Packing:\n\nSafari, neutral colours, long sleeves and trousers for sun and mosquitoes, binoculars, a camera, and comfortable shoes\nBeach, swimwear, strong sunscreen, light cotton, a hat, and something to cover up in Stone Town and villages\nKilimanjaro or the highlands, proper layers, a warm jacket, waterproofs, and broken in boots\n\nAlways: passport, insurance documents, a Type D or G adapter, a torch, and insect repellent.",
      sw: "Kufunga mizigo:\n\nSafari ya wanyama, rangi zisizong'aa, mikono mirefu na suruali kwa jua na mbu, darubini, kamera, na viatu vya starehe\nUfukweni, nguo za kuogelea, dawa kali ya jua, pamba nyepesi, kofia, na kitu cha kujifunika Stone Town na vijijini\nKilimanjaro au nyanda za juu, nguo za tabaka, koti la joto, nguo za mvua, na buti ulizozoea\n\nSiku zote: pasipoti, hati za bima, adapta ya aina D au G, tochi, na dawa ya mbu.",
    },
  },
  {
    id: "language",
    audience: "customer",
    priority: PRIORITY.TRAVEL_INFO,
    patterns: [/\b(swahili|kiswahili|local language|useful phrases|do (they|people) speak english)\b/],
    answer: {
      en: "Swahili and English are both widely spoken. A few words go a long way:\n\nJambo or Habari, hello\nMambo or Niaje, hey, casual\nShikamoo, respectful greeting to an elder\nAsante sana, thank you very much\nKaribu, welcome, and you are welcome\nTafadhali, please\nPole, sorry\nHakuna matata, no problem\nNdio and Hapana, yes and no\nBei gani, how much\nMaji, water\n\nPeople genuinely appreciate the effort.",
      sw: "Kiswahili na Kiingereza vyote vinazungumzwa sana. Maneno machache yanasaidia sana:\n\nJambo au Habari\nMambo au Niaje, kirafiki\nShikamoo, salamu ya heshima kwa mkubwa\nAsante sana\nKaribu\nTafadhali\nPole\nHakuna matata\nNdio na Hapana\nBei gani\nMaji\n\nWatu wanathamini sana jitihada hiyo.",
    },
  },
  {
    id: "food",
    audience: "customer",
    priority: PRIORITY.TRAVEL_INFO,
    patterns: [
      /\b(food|restaurant|dining|cuisine|what to eat|street food|vegetarian|vegan|halal|dietary)\b/,
    ],
    answer: {
      en: "Food worth trying:\n\nUgali with stew, the staple\nNyama choma, grilled meat\nPilau and biryani, spiced rice\nChapati\nGrilled fish, especially on the coast\nCoconut curries, a Zanzibar speciality\nZanzibar pizza and the night market at Forodhani\n\nVegetarian, vegan, and halal are widely catered for. Mention dietary needs when you book if meals are included.\n\nFor street food, pick the busy stalls. High turnover means fresh.",
      sw: "Vyakula vya kujaribu:\n\nUgali na mchuzi, chakula kikuu\nNyama choma\nPilau na biriani\nChapati\nSamaki wa kuchoma, hasa pwani\nMchuzi wa nazi, maarufu Zanzibar\nPizza ya Zanzibar na soko la usiku Forodhani\n\nVyakula vya mboga, vegan, na halali vinapatikana sana. Taja mahitaji yako ya chakula wakati wa kuhifadhi kama milo imejumuishwa.\n\nKwa chakula cha barabarani, chagua vibanda vyenye watu wengi. Wateja wengi maana yake chakula kipya.",
    },
  },
  {
    id: "culture",
    audience: "customer",
    priority: PRIORITY.TRAVEL_INFO,
    patterns: [
      /\b(culture|cultural|tradition|maasai|masai|heritage|local experience|authentic)\b/,
    ],
    answer: {
      en: "Cultural experiences:\n\nMaasai village visits\nStone Town, UNESCO heritage, Swahili architecture and the carved doors\nSpice farm tours in Zanzibar\nLocal markets, Kariakoo in Dar is the big one\nCooking classes, pilau, ugali, chapati\nCoffee plantation tours around Arusha and Kilimanjaro\nHistorical sites at Bagamoyo and the Kilwa ruins\n\nOne request: ask before photographing people, and dress modestly in Stone Town and in villages.",
      sw: "Matukio ya kiutamaduni:\n\nKutembelea vijiji vya Wamaasai\nStone Town, urithi wa UNESCO, ujenzi wa Kiswahili na milango ya nakshi\nZiara za mashamba ya viungo Zanzibar\nMasoko ya kienyeji, Kariakoo Dar ndilo kubwa\nMadarasa ya kupika, pilau, ugali, chapati\nZiara za mashamba ya kahawa Arusha na Kilimanjaro\nMaeneo ya kihistoria Bagamoyo na magofu ya Kilwa\n\nOmbi moja: uliza kabla ya kupiga picha watu, na vaa kwa heshima Stone Town na vijijini.",
    },
  },

  // ─── Brand ───────────────────────────────────────────────────────────────
  {
    id: "about-nolsaf",
    audience: "both",
    priority: PRIORITY.BRAND,
    patterns: [
      /\bwhat (is|does) nolsaf\b/,
      /\b(about nolsaf|tell me about nolsaf|who is nolsaf|explain nolsaf)\b/,
      /\bnolsaf (stand|mean|acronym|abbreviation)\b/,
      /\bwhat (is this|do you do) (platform|site|app)?\b/,
      // The bare brand name. Sits at BRAND priority so anything more specific
      // still wins ("drive for nolsaf" goes to driver registration, "pay on
      // nolsaf" to payments); this is the reading of last resort, and without
      // it the word fell through to the fuzzy pass and matched whichever
      // unrelated pattern happened to mention the brand.
      /\bnolsaf\b/,
    ],
    answer: {
      // The acronym is never spelled out. It is internal, and Twiga is a public
      // surface. Asking what it stands for gets what the product does instead,
      // which is what the person actually wants to know.
      en: "NoLSAF is where you book your whole trip in Tanzania: a checked place to stay, the transport, and tours, paid by mobile money, card or bank.\n\nWhere are you going?",
      sw: "NoLSAF ni mahali pa kuhifadhi safari yako yote Tanzania: mahali pa kukaa palipokaguliwa, usafiri na ziara, kwa kulipa kwa simu, kadi au benki.\n\nUnakwenda wapi?",
    },
  },
  {
    id: "who-is-twiga",
    audience: "both",
    priority: PRIORITY.BRAND,
    patterns: [
      /\b(who are you|your name|what are you)\b/,
      /\btwiga\b/,
      /\bare you (a |an )?(bot|ai|robot|human|real|person)\b/,
      /\bwhat can you do\b/,
    ],
    answer: {
      en: "I am Twiga, the assistant here at NoLSAF. Twiga is Swahili for giraffe, which felt right: a giraffe sees a long way across the savanna, and my job is to give you a clear view of your options.\n\nTo be straight with you, I am a bot, not a person. I can help with bookings, payments, cancellations, transport, tours, group stays, destinations, and your account. When I cannot help, I will hand you to a human rather than waste your time.\n\nWhat do you need?",
      sw: "Mimi ni Twiga, msaidizi hapa NoLSAF. Twiga ni jina la mnyama anayeona mbali kwenye uwanda, na kazi yangu ni kukupa mtazamo wazi wa chaguzi zako.\n\nNikuambie ukweli, mimi ni roboti, si mtu. Naweza kusaidia na uhifadhi, malipo, kughairi, usafiri, ziara, makazi ya kikundi, maeneo, na akaunti yako. Nisipoweza kusaidia, nitakuunganisha na mtu badala ya kupoteza muda wako.\n\nUnahitaji nini?",
    },
  },
  {
    id: "trust-safety",
    audience: "both",
    priority: PRIORITY.BRAND,
    patterns: [
      /\b((ni|iko|kuna|je) (\w+ )?salama|usalama|matapeli|utapeli)\b/,
      // "is nolsaf safe", "is this site legit", "are you real". The subject is
      // left open so the brand name in the middle does not send the question to
      // the general brand answer instead.
      /\bis \w+ (safe|real|legit|legitimate|a scam|trustworthy)\b/,
      /\b(is (it|this) (safe|real|legit|legitimate|a scam)|are you (legit|real|a scam))\b/,
      /\b(scam|fraud|trust|trustworthy|reliable|verified|verification|safety|secure)\b/,
      /\bhow do i know\b.*\b(real|safe|trust)\b/,
    ],
    answer: {
      en: "Fair question, ask it more often.\n\nEvery property is verified before it can be listed. We check ownership and the photos, so what you see is the place you get. Payments are processed through licensed providers, never handed to the property directly. Cancellation terms are shown before you pay, not buried afterwards. Reviews only come from guests who actually stayed.\n\nIf a listing looks wrong to you, report it and we will investigate. If something has already gone wrong with a booking, tell me and I will get a person on it.",
      sw: "Swali zuri, liulizwe mara nyingi zaidi.\n\nKila jengo linahakikiwa kabla halijaorodheshwa. Tunathibitisha umiliki na picha, hivyo unachokiona ndicho unachopata. Malipo yanapitia watoa huduma wenye leseni, hayapewi mwenye jengo moja kwa moja. Masharti ya kughairi yanaonyeshwa kabla hujalipa, si kufichwa baadaye. Maoni yanatoka kwa wageni waliokaa kweli.\n\nKama orodha inaonekana si sahihi, ripoti nasi tutachunguza. Kama tayari kuna tatizo kwenye uhifadhi, niambie nitampata mtu alishughulikie.",
    },
  },
  {
    id: "commission",
    audience: "both",
    priority: PRIORITY.BRAND,
    patterns: [
      /\b(commission|platform fee|service (fee|charge))\b/,
      /\bhow (do|does) (you|nolsaf) (make|earn) money\b/,
      /\bhow much (do )?(you|nolsaf) (take|charge)\b/,
      /\bbusiness model\b/,
    ],
    answer: {
      en: "NoLSAF takes a commission on completed bookings. That is what funds verification, payment processing, support, and the platform itself.\n\nGuests are not charged a separate booking fee. The price you see on a listing is the price you pay.\n\nFor owners, the exact rate is shown during registration and in your dashboard, and you keep control of your own pricing and cancellation policy.",
      sw: "NoLSAF inachukua kamisheni kwenye uhifadhi uliokamilika. Ndicho kinachogharamia uhakiki, usindikaji wa malipo, msaada, na jukwaa lenyewe.\n\nWageni hawatozwi ada tofauti ya kuhifadhi. Bei unayoiona kwenye orodha ndiyo unayolipa.\n\nKwa wenye majengo, kiwango kamili kinaonyeshwa wakati wa kujisajili na kwenye dashibodi yako, na unabaki na udhibiti wa bei zako na masharti yako ya kughairi.",
    },
    verify:
      "Rate deliberately not quoted. It is configurable via SystemSetting.commissionPercent, so any number written here would go stale.",
  },

  // ─── General ─────────────────────────────────────────────────────────────
  {
    id: "nrms-for-visitors",
    audience: "customer",
    priority: PRIORITY.BRAND,
    patterns: [/\bnrms\b/],
    answer: {
      en: "NRMS is our system for the properties themselves, not for booking a stay.\n\nIt is what a hotel or lodge uses to run its front desk, rooms and rates, housekeeping, restaurant and bar, and its accounts. Properties running on it tend to be quicker to confirm and better organised when you arrive.\n\nIf you run a property and want to know more, say so and I will go through it properly.",
      sw: "NRMS ni mfumo wetu kwa ajili ya majengo yenyewe, si wa kuhifadhi mahali pa kukaa.\n\nNdio hoteli au lodge inaotumia kuendesha mapokezi, vyumba na bei, usafi, mgahawa na baa, na hesabu zake. Maeneo yanayotumia mfumo huu huwa yanathibitisha haraka na yamepangwa vizuri unapowasili.\n\nKama unaendesha jengo na unataka kujua zaidi, niambie nitakueleza kwa kina.",
    },
    links: [{ label: "About NRMS", href: "/nrms" }],
    followUps: ["I run a property, tell me more"],
  },
  {
    id: "mobile-app",
    audience: "both",
    priority: PRIORITY.GENERAL,
    patterns: [
      /\b(mobile app|the app|download|android|ios|iphone|play store|app store|install)\b/,
    ],
    answer: {
      en: "Yes, there is a NoLSAF mobile app as well as the website.\n\nOn the app you can browse and book, manage your bookings, message properties, and sign in with a passkey instead of a password. You can also lock the app behind your fingerprint or face so your bookings and payment details stay private if someone else picks up your phone.\n\nEverything also works in a mobile browser if you would rather not install anything.",
      sw: "Ndiyo, kuna programu ya simu ya NoLSAF pamoja na tovuti.\n\nKwenye programu unaweza kuangalia na kuhifadhi, kusimamia uhifadhi wako, kutuma ujumbe kwa wenye majengo, na kuingia kwa passkey badala ya nenosiri. Unaweza pia kufunga programu kwa alama ya kidole au uso wako ili uhifadhi wako na taarifa za malipo zibaki salama kama mtu mwingine atashika simu yako.\n\nKila kitu pia kinafanya kazi kwenye kivinjari cha simu kama hutaki kusakinisha chochote.",
    },
    verify: "Confirm store availability and the correct store links before adding them here.",
  },
  {
    id: "accessibility",
    audience: "customer",
    priority: PRIORITY.GENERAL,
    patterns: [
      /\b(accessible|accessibility|wheelchair|disability|disabled|mobility|special needs)\b/,
    ],
    answer: {
      en: "Accessibility varies by property, so check the listing description and confirm directly with the place before you book. Add your requirements to the booking notes as well.\n\nCommonly available: ground floor rooms, ramps, accessible bathrooms, and lifts. For transport, ask for an accessible vehicle when you book rather than on the day.\n\nIf you tell me what you need, I can pass it to support and have them check with specific properties for you.",
      sw: "Upatikanaji hutofautiana kulingana na jengo, hivyo angalia maelezo ya orodha na uthibitishe moja kwa moja na mahali kabla ya kuhifadhi. Ongeza mahitaji yako kwenye maelezo ya uhifadhi pia.\n\nZinazopatikana mara nyingi: vyumba vya chini, njia za magurudumu, bafu zinazofikika, na lifti. Kwa usafiri, omba gari linalofikika wakati wa kuhifadhi si siku yenyewe.\n\nUkiniambia unachohitaji, naweza kupeleka kwa msaada wakaulize maeneo maalum kwa niaba yako.",
    },
  },
  {
    id: "family",
    audience: "customer",
    priority: PRIORITY.GENERAL,
    patterns: [
      /\b(family friendly|child friendly|travel(ling)? with kids|with children|cot|crib|baby|infant)\b/,
    ],
    answer: {
      en: "Travelling with children:\n\nFilter for family friendly properties, many have cots available, and restaurants generally cater for children. Ask for child seats when booking transport, not on the day. For a larger family a group request is often better value than separate rooms.\n\nMost parks welcome children on game drives. Walking safaris and some activities have minimum ages, usually in the teens, so check with the operator before you commit.",
      sw: "Kusafiri na watoto:\n\nChuja maeneo yanayofaa familia, mengi yana vitanda vya watoto, na migahawa kwa kawaida ina chakula cha watoto. Omba viti vya watoto wakati wa kuhifadhi usafiri, si siku yenyewe. Kwa familia kubwa, ombi la kikundi mara nyingi lina bei nzuri kuliko vyumba tofauti.\n\nHifadhi nyingi zinakaribisha watoto kwenye safari za gari. Safari za miguu na baadhi ya matukio yana umri wa chini, kwa kawaida miaka ya utineja, hivyo hakikisha na mwendeshaji kabla ya kuamua.",
    },
  },
  {
    id: "contact-support",
    audience: "both",
    priority: PRIORITY.GENERAL,
    patterns: [
      /\b(contact|reach) (you|support|customer service|the team)\b/,
      /\b(support|customer service|help) (team|email|number|line)\b/,
    ],
    exclude: [/\b(talk|speak) to (a |an )?(human|person|agent|someone)\b/],
    answer: {
      en: "You can reach our team from your account dashboard under Support, or from a specific booking if it is about that booking.\n\nFor anything about a property itself, messaging the owner directly from the booking is usually fastest.\n\nOr just tell me what is wrong here and I will pass it straight to support without you having to fill in a form.",
      sw: "Unaweza kufikia timu yetu kutoka kwenye dashibodi ya akaunti yako chini ya Msaada, au kutoka kwenye uhifadhi maalum kama ni kuhusu uhifadhi huo.\n\nKwa lolote kuhusu jengo lenyewe, kumtumia ujumbe mwenye jengo moja kwa moja kutoka kwenye uhifadhi mara nyingi ni haraka zaidi.\n\nAu niambie tu tatizo ni nini hapa nami nitapeleka moja kwa moja kwa msaada bila wewe kujaza fomu.",
    },
    followUps: ["Talk to a person"],
  },
];
