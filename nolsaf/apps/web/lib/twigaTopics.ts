/**
 * What Twiga offers before the first question.
 *
 * Six topics. The stay topics open on the trip finder, the others on questions. On a page Twiga knows, one topic gives way
 * to a tab about that page. Every question here must get a confident answer
 * from the registry in apps/api/src/lib/twiga; twigaTopics.test.ts there fails
 * when one does not.
 */

export type TopicIcon = "stay" | "booking" | "payment" | "tour" | "transport" | "host" | "account" | "home" | "event";

export interface TwigaTopic {
  id: string;
  label: string;
  /** The line above the topics while this one is open. */
  headline: string;
  icon: TopicIcon;
  /** Opens the trip finder: over every stay, or for the stay on the page. */
  finder?: "all" | "this";
  questions: string[];
}

export const TWIGA_TOPICS: TwigaTopic[] = [
  { id: "stays", label: "Stays", headline: "Find your next stay", icon: "stay", finder: "all", questions: ["Which events are coming?", "Homes by the month in Dar es Salaam"] },
  { id: "events", label: "Events", headline: "Find a space for your event", icon: "event", questions: ["Wedding venues in Dar es Salaam", "How does event hire work?", "What does hiring a venue cost?"] },
  { id: "booking", label: "Booking", headline: "Keep your booking on track", icon: "booking", questions: ["Where is my booking code?", "What payment methods do you accept?", "How do I cancel my booking?"] },
  { id: "tours", label: "Tours", headline: "Choose your next tour", icon: "tour", questions: ["Tours in Zanzibar", "How do I book a tour?", "When is the best time to visit?"] },
  { id: "transport", label: "Transport", headline: "Get a ride there", icon: "transport", questions: ["How do I get an airport pickup?", "Airport pickup in Zanzibar", "How much is transport in Dar es Salaam?"] },
  { id: "hosting", label: "Hosting", headline: "Earn from your place", icon: "host", questions: ["How do I list my property?", "What commission do you charge?", "What is NRMS?"] },
];

/** `replaces` is the topic whose place the page's own tab takes. No tab: just open on that topic. */
export const PAGE_TOPICS: Array<{ test: RegExp; replaces: string; tab?: Omit<TwigaTopic, "id"> }> = [
  { test: /^\/public\/properties\/[^/]+/, replaces: "stays", tab: { label: "This stay", headline: "Ask about this stay", icon: "stay", finder: "this", questions: ["What is the cancellation policy?"] } },
  { test: /^\/public\/booking/, replaces: "booking", tab: { label: "Payment", headline: "Pay and get your receipt", icon: "payment", questions: ["What payment methods do you accept?", "Is it safe to pay on NoLSAF?", "Can I change my dates later?"] } },
  { test: /^\/public\/tour-packages\/.+/, replaces: "tours", tab: { label: "This tour", headline: "Ask about this tour", icon: "tour", questions: ["What is included in this tour?", "How do I join a tour?", "Can I cancel a tour booking?"] } },
  { test: /^\/(public\/tour-packages|tourism)/, replaces: "tours" },
  { test: /^\/public\/events\/[^/]+/, replaces: "events", tab: { label: "This event", headline: "Ask about this event", icon: "event", questions: ["Which nights should I book for the event?", "Where do I get event tickets?", "What payment methods do you accept?"] } },
  { test: /^\/public\/events\/?$/, replaces: "events", tab: { label: "Events", headline: "Sleep close to the big day", icon: "event", questions: ["Which events are coming?", "Is there a marathon coming?", "Where do I get event tickets?"] } },
  { test: /^\/public\/event-venues\/[^/]+/, replaces: "events", tab: { label: "Venue", headline: "Ask about hiring a venue", icon: "event", questions: ["What does hiring a venue cost?", "Is the venue deposit refundable?", "Can I bring my own caterer to the venue?"] } },
  { test: /^\/(public\/event-venues|account\/event-requests)|^\/public\/properties\/?\?(.*&)?rental=events\b/, replaces: "events" },
  { test: /^\/account\/(long-stays?|bookings\/long-stays)/, replaces: "stays", tab: { label: "Monthly", headline: "Your home by the month", icon: "home", questions: ["What do I need to rent by the month?", "Can I cancel a long stay?", "How do I renew a long stay?"] } },
  { test: /^\/public\/long-stays|^\/public\/properties\/?\?(.*&)?rental=long-stay\b/, replaces: "stays", tab: { label: "Monthly", headline: "Rent a home by the month", icon: "home", questions: ["Homes by the month in Dar es Salaam", "How do long stays work?", "What does a long stay cost?"] } },
  { test: /^\/(about|careers)\b/, replaces: "tours", tab: { label: "NoLSAF", headline: "Get to know NoLSAF", icon: "host", questions: ["Why should I choose NoLSAF?", "What services does NoLSAF offer?", "What are NoLSAF's mission and vision?"] } },
  { test: /^\/(public|account)\/group-stays/, replaces: "stays", tab: { label: "Groups", headline: "Plan a stay for your group", icon: "stay", questions: ["How do group stays work?", "Group stay in Zanzibar", "Group stay in Arusha"] } },
  { test: /^\/account\/(login|register|forgot-password|reset-password)/, replaces: "booking", tab: { label: "Account", headline: "Get into your account", icon: "account", questions: ["I cannot sign in", "How do I create an account?", "Where is my booking?"] } },
  { test: /^\/account\/rides/, replaces: "transport" },
  { test: /^\/account/, replaces: "booking" },
  { test: /^\/public\/nrms/, replaces: "hosting" },
];

/** The page Twiga goes by. Browsing venues and monthly homes shares one path with stays, so those keep their query. */
export function twigaPage(pathname: string | null, search = ""): string {
  const rental = new URLSearchParams(search).get("rental");
  return `${pathname || "/"}${rental === "events" || rental === "long-stay" ? `?rental=${rental}` : ""}`;
}

/** The topics to show on a page, and which one is open first. */
export function twigaTopicsFor(pathname: string | null): { topics: TwigaTopic[]; start: string } {
  const rule = PAGE_TOPICS.find((entry) => entry.test.test(pathname || "/"));
  if (!rule) return { topics: TWIGA_TOPICS, start: TWIGA_TOPICS[0].id };
  const { tab } = rule;
  if (!tab) return { topics: TWIGA_TOPICS, start: rule.replaces };
  return { topics: TWIGA_TOPICS.map((topic) => (topic.id === rule.replaces ? { id: topic.id, ...tab } : topic)), start: rule.replaces };
}

/** The question Twiga opens with on a page, and answers to tap: [shown, asked]. One that starts with "/" opens that page. */
export interface TwigaHello { ask: string; picks: Array<[string, string]> }

export function twigaHelloFor(pathname: string | null): TwigaHello {
  const p = pathname || "/";
  if (/^\/public\/properties\/[^/]+/.test(p)) return { ask: "When would you stay here?", picks: [["Tonight", "Is this property available tonight?"], ["This weekend", "Is this property available this weekend?"], ["Ways to pay", "Which payment methods can I use?"]] };
  if (/^\/public\/booking/.test(p)) return { ask: "Need a hand paying?", picks: [["Ways to pay", "What payment methods do you accept?"], ["Is it safe?", "Is it safe to pay on NoLSAF?"]] };
  if (/^\/(public\/tour-packages|tourism)/.test(p)) return { ask: "Planning a tour?", picks: [["How to book", "How do I book a tour?"], ["Best time to go", "When is the best time to visit?"]] };
  if (/^\/(public|account)\/group-stays/.test(p)) return { ask: "Travelling as a group?", picks: [["How it works", "How do group stays work?"], ["Zanzibar", "Group stay in Zanzibar"], ["Arusha", "Group stay in Arusha"]] };
  if (/^\/public\/events(\/|$)/.test(p)) return { ask: "Going to an event?", picks: [["Which nights", "Which nights should I book for the event?"], ["Tickets", "Where do I get event tickets?"], ["Coming events", "Which events are coming?"]] };
  if (/^\/(public\/event-venues|account\/event-requests)|^\/public\/properties\/?\?(.*&)?rental=events\b/.test(p)) return { ask: "Planning an event?", picks: [["How it works", "How does event hire work?"], ["What it costs", "What does hiring a venue cost?"], ["Deposit", "Is the venue deposit refundable?"]] };
  if (/^\/public\/long-stays|^\/account\/(long-stays?|bookings\/long-stays)|^\/public\/properties\/?\?(.*&)?rental=long-stay\b/.test(p)) return { ask: "Renting by the month?", picks: [["How it works", "How do long stays work?"], ["What it costs", "What does a long stay cost?"], ["What I need", "What do I need to rent by the month?"]] };
  if (/^\/account\/(login|register|forgot-password|reset-password)/.test(p)) return { ask: "Trouble getting in?", picks: [["I cannot sign in", "I cannot sign in"], ["New account", "How do I create an account?"]] };
  if (/^\/(about|careers)\b/.test(p)) return { ask: "Getting to know us?", picks: [["Why NoLSAF", "Why should I choose NoLSAF?"], ["Services", "What services does NoLSAF offer?"], ["Mission", "What are NoLSAF's mission and vision?"]] };
  if (/^\/account\/rides/.test(p)) return { ask: "Need a ride to your stay?", picks: [["How it works", "How do I get an airport pickup?"], ["Dar es Salaam", "Airport pickup in Dar es Salaam"], ["Zanzibar", "Airport pickup in Zanzibar"]] };
  if (/^\/account/.test(p)) return { ask: "Need help with a booking?", picks: [["My booking", "Where is my booking?"], ["My code", "Where is my booking code?"], ["Cancel it", "How do I cancel my booking?"]] };
  if (/^\/public\/nrms/.test(p)) return { ask: "Do you run a property?", picks: [["What is NRMS?", "What is NRMS?"], ["List my property", "How do I list my property?"]] };
  return { ask: "Where are you going?", picks: [["Dar es Salaam", "Stays in Dar es Salaam"], ["Zanzibar", "Stays in Zanzibar"], ["Arusha", "Stays in Arusha"]] };
}
