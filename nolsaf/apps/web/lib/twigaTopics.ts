/**
 * What Twiga offers before the first question.
 *
 * Six topics. The stay topics open on the trip finder, the others on questions. On a page Twiga knows, one topic gives way
 * to a tab about that page. Every question here must get a confident answer
 * from the registry in apps/api/src/lib/twiga; twigaTopics.test.ts there fails
 * when one does not.
 */

export type TopicIcon = "stay" | "booking" | "payment" | "tour" | "transport" | "host" | "account";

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
  { id: "stays", label: "Stays", headline: "Find your next stay", icon: "stay", finder: "all", questions: [] },
  { id: "booking", label: "Booking", headline: "Keep your booking on track", icon: "booking", questions: ["Where is my booking code?", "Where is my booking?", "How do I cancel my booking?"] },
  { id: "payment", label: "Payment", headline: "Pay and get your receipt", icon: "payment", questions: ["What payment methods do you accept?", "My payment failed", "Where is my receipt?"] },
  { id: "tours", label: "Tours", headline: "Choose your next tour", icon: "tour", questions: ["Tours in Zanzibar", "How do I book a tour?", "When is the best time to visit?"] },
  { id: "transport", label: "Transport", headline: "Get a ride there", icon: "transport", questions: ["How do I get an airport pickup?", "Airport pickup in Zanzibar", "How much is transport in Dar es Salaam?"] },
  { id: "hosting", label: "Hosting", headline: "Earn from your place", icon: "host", questions: ["How do I list my property?", "What commission do you charge?", "What is NRMS?"] },
];

/** `replaces` is the topic whose place the page's own tab takes. No tab: just open on that topic. */
export const PAGE_TOPICS: Array<{ test: RegExp; replaces: string; tab?: Omit<TwigaTopic, "id"> }> = [
  { test: /^\/public\/properties\/[^/]+/, replaces: "stays", tab: { label: "This stay", headline: "Ask about this stay", icon: "stay", finder: "this", questions: ["What is the cancellation policy?"] } },
  { test: /^\/public\/booking/, replaces: "payment", tab: { label: "Payment", headline: "Pay and get your receipt", icon: "payment", questions: ["What payment methods do you accept?", "Is it safe to pay on NoLSAF?", "Can I change my dates later?"] } },
  { test: /^\/public\/tour-packages\/.+/, replaces: "tours", tab: { label: "This tour", headline: "Ask about this tour", icon: "tour", questions: ["What is included in this tour?", "How do I join a tour?", "Can I cancel a tour booking?"] } },
  { test: /^\/(public\/tour-packages|tourism)/, replaces: "tours" },
  { test: /^\/(public|account)\/group-stays/, replaces: "stays", tab: { label: "Groups", headline: "Plan a stay for your group", icon: "stay", questions: ["How do group stays work?", "Group stay in Zanzibar", "Group stay in Arusha"] } },
  { test: /^\/account\/(login|register|forgot-password|reset-password)/, replaces: "booking", tab: { label: "Account", headline: "Get into your account", icon: "account", questions: ["I cannot sign in", "How do I create an account?", "Where is my booking?"] } },
  { test: /^\/account\/rides/, replaces: "transport" },
  { test: /^\/account/, replaces: "booking" },
  { test: /^\/public\/nrms/, replaces: "hosting" },
];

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
  if (/^\/account\/(login|register|forgot-password|reset-password)/.test(p)) return { ask: "Trouble getting in?", picks: [["I cannot sign in", "I cannot sign in"], ["New account", "How do I create an account?"]] };
  if (/^\/account\/rides/.test(p)) return { ask: "Need a ride to your stay?", picks: [["How it works", "How do I get an airport pickup?"], ["Dar es Salaam", "Airport pickup in Dar es Salaam"], ["Zanzibar", "Airport pickup in Zanzibar"]] };
  if (/^\/account/.test(p)) return { ask: "Need help with a booking?", picks: [["My booking", "Where is my booking?"], ["My code", "Where is my booking code?"], ["Cancel it", "How do I cancel my booking?"]] };
  if (/^\/public\/nrms/.test(p)) return { ask: "Do you run a property?", picks: [["What is NRMS?", "What is NRMS?"], ["List my property", "How do I list my property?"]] };
  return { ask: "Where are you going?", picks: [["Dar es Salaam", "Stays in Dar es Salaam"], ["Zanzibar", "Stays in Zanzibar"], ["Arusha", "Stays in Arusha"]] };
}
