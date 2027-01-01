import type { RootStackParamList } from "../navigation/types";

/** A page of this app with what it needs to open, so a question can never point at a page that is not there. */
export type HelpPlace = { [K in keyof RootStackParamList]: undefined extends RootStackParamList[K] ? { screen: K; params?: RootStackParamList[K] } : { screen: K; params: RootStackParamList[K] } }[keyof RootStackParamList];
export type HelpQuestion = { key: string; ask: string; answer: string; button: string; to: HelpPlace };
export type HelpTopic = { key: "booking" | "paying" | "arriving" | "changing" | "rides" | "tours" | "account"; title: string; text: string; questions: HelpQuestion[] };

const BOOKINGS: HelpPlace = { screen: "MyBookings" };

/** What guests ask, in the order of a trip. Every answer ends at the place that solves it. */
export const HELP_TOPICS: HelpTopic[] = [
  { key: "booking", title: "Booking a stay", text: "Nights, months and groups", questions: [
    { key: "how", ask: "How do I book?", answer: "Choose a place and your dates, then pay. Your booking code comes once the payment is confirmed.", button: "Find a stay", to: { screen: "VerifiedStays" } },
    { key: "code", ask: "Where is my booking code?", answer: "It is on your stay in My bookings. No code means the stay is not paid yet.", button: "Open My bookings", to: BOOKINGS },
    { key: "area", ask: "I do not know the area", answer: "Name the place you are coming for and see the stays around it.", button: "Show me on the map", to: { screen: "PlaceFinder" } },
    { key: "months", ask: "Can I stay for months?", answer: "Yes. Rent a home by the month, with a lease.", button: "See monthly homes", to: { screen: "LongStays" } },
    { key: "group", ask: "We are a group", answer: "Send one request and places answer with offers. A deposit holds the one you choose.", button: "Ask for a group", to: { screen: "GroupStayRequest" } }
  ] },
  { key: "paying", title: "Paying", text: "Ways to pay and receipts", questions: [
    { key: "ways", ask: "How can I pay?", answer: "By mobile money, bank or card, always inside NoLSAF.", button: "See the ways to pay", to: { screen: "Payments" } },
    { key: "paid", ask: "I paid, but nothing shows", answer: "Do not pay again. It can take a few minutes, then your booking updates by itself.", button: "Check My bookings", to: BOOKINGS },
    { key: "cart", ask: "I have not paid yet", answer: "Your booking waits in My bookings until its time runs out. Pay for it there.", button: "Open My bookings", to: BOOKINGS },
    { key: "receipt", ask: "Where is my receipt?", answer: "Find your paid stay in My bookings and tap Receipt.", button: "Open My bookings", to: BOOKINGS },
    { key: "currency", ask: "Can I see prices in my money?", answer: "Yes, choose your currency. You always pay in TZS.", button: "Choose a currency", to: { screen: "AccountPreferences" } },
    { key: "outside", ask: "Someone wants me to pay outside NoLSAF", answer: "Do not do it. We are not responsible for money paid outside NoLSAF.", button: "Read the rule", to: { screen: "PolicyPart", params: { policy: "terms", clause: "1.4.3" } } }
  ] },
  { key: "arriving", title: "Arriving and staying", text: "At the door, and if something is wrong", questions: [
    { key: "show", ask: "What do I show when I arrive?", answer: "Your booking code. Share it with nobody else.", button: "Get my code", to: BOOKINGS },
    { key: "wrong", ask: "Something is wrong with my stay", answer: "Find your stay in My bookings and tap Problem. If the host cannot take you, we look for another place.", button: "Open My bookings", to: BOOKINGS },
    { key: "unsafe", ask: "I do not feel safe", answer: "Call for help first. The police and ambulance numbers are one tap away.", button: "Open Safety", to: { screen: "SafetyCenter" } },
    { key: "checked", ask: "How are places checked?", answer: "We visit the place and check the owner's papers, the address and the photos.", button: "See what we check", to: { screen: "Policy", params: { policy: "verification" } } }
  ] },
  { key: "changing", title: "Cancelling and refunds", text: "What comes back, and when", questions: [
    { key: "cancel", ask: "How do I cancel a stay?", answer: "Choose the stay. You see what comes back before you decide.", button: "Cancel a stay", to: { screen: "MyCancellations" } },
    { key: "much", ask: "How much comes back?", answer: "It depends on when you cancel: all, half or nothing.", button: "See the rules", to: { screen: "Policy", params: { policy: "cancellation" } } },
    { key: "when", ask: "When does the money arrive?", answer: "In 5 to 10 business days after the cancellation is confirmed, the way you paid.", button: "Read the rule", to: { screen: "PolicyPart", params: { policy: "cancellation", clause: "8.1" } } },
    { key: "dates", ask: "Can I change my dates?", answer: "Talk to us before you cancel. It depends on whether the place is free.", button: "Talk to NoLSAF", to: { screen: "AccountResources", params: { mode: "support" } } }
  ] },
  { key: "rides", title: "Rides", text: "Your driver and your trip", questions: [
    { key: "add", ask: "How do I get a ride?", answer: "Find your stay in My bookings and tap Add a ride. You see the fare before you pay.", button: "Open My bookings", to: BOOKINGS },
    { key: "driver", ask: "Where is my driver?", answer: "Open your ride to see who is coming and how far it has gone.", button: "Open My rides", to: { screen: "MyRides" } },
    { key: "follow", ask: "Can someone follow my trip?", answer: "Yes. They see where and when, never your payments or codes.", button: "Share a trip", to: { screen: "SafetyCenter" } }
  ] },
  { key: "tours", title: "Tours and events", text: "Trips, tickets and race days", questions: [
    { key: "find", ask: "How do I find a tour?", answer: "Choose a trip and its operator. NoLSAF checks every operator first.", button: "See the tours", to: { screen: "TourPackages" } },
    { key: "mine", ask: "Where is the tour I booked?", answer: "In My tours, with its days, your payment and your operator.", button: "Open My tours", to: { screen: "MyTours" } },
    { key: "cancel", ask: "What if I cancel a tour?", answer: "After the first 24 hours you can get up to 50% back, if you cancel 96 hours or more before the start.", button: "Read the rule", to: { screen: "PolicyPart", params: { policy: "cancellation", clause: "4A.4" } } },
    { key: "event", ask: "I am going to an event", answer: "Open the event to see its days and the stays close to it.", button: "See the events", to: { screen: "Events" } },
    { key: "tickets", ask: "Where are my event tickets?", answer: "With your stay, in My bookings.", button: "Open My bookings", to: BOOKINGS }
  ] },
  { key: "account", title: "Your account", text: "Your details, sign-in and data", questions: [
    { key: "details", ask: "How do I change my details?", answer: "Your name, phone, email and photo are all in your profile.", button: "Open my profile", to: { screen: "ProfileCompletion" } },
    { key: "passkey", ask: "How do I make it safer?", answer: "Add a passkey and sign in with your face, finger or phone lock.", button: "Add a passkey", to: { screen: "AccountSecurity", params: { mode: "passkeys" } } },
    { key: "devices", ask: "Is someone else signed in?", answer: "See every device on your account and sign out the ones you do not know.", button: "See my devices", to: { screen: "AccountSecurity", params: { mode: "sessions" } } },
    { key: "data", ask: "Can I have a copy of my data?", answer: "Yes, as a PDF or a JSON file.", button: "Get my copy", to: { screen: "PrivacyData" } },
    { key: "delete", ask: "How do I delete my account?", answer: "At the end of Account preferences. It cannot be brought back, so save your receipts first.", button: "Open preferences", to: { screen: "AccountPreferences" } }
  ] }
];

/** What most people open Help for: "topic.question". */
export const ASKED_MOST = ["booking.code", "paying.paid", "changing.much"] as const;

export function findHelp(path: string) {
  const [topicKey, key] = path.split("."), topic = HELP_TOPICS.find((one) => one.key === topicKey);
  const question = topic?.questions.find((one) => one.key === key);
  return topic && question ? { topic, question } : null;
}
