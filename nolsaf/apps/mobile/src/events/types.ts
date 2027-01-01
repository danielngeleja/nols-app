export type EventPlace = { slug: string; country: string; countryName: string; region: string; venue: string | null; open: boolean };
/** COMING: a sponsor signed, entries are not open. SELLING: entries are sold with stays. DONE: entries are closed. OFF: nothing to offer now. */
export type ProgrammeStage = "COMING" | "SELLING" | "DONE" | "OFF";
/** A sponsored programme as the list knows it. The fee is said only while entries are sold. */
export type ProgrammeShort = {
  key?: string;
  stage: ProgrammeStage;
  fee: number | null;
  organiser: string | null;
  sponsors: string[];
  /** Places that joined. */
  places?: number;
  backers?: Array<{ name: string; provider: string | null }>;
};
export type EventListItem = {
  slug: string;
  name: string;
  story: string | null;
  startsOn: string | null;
  endsOn: string | null;
  expected: string | null;
  places: EventPlace[];
  programme: ProgrammeShort | null;
  /** How many stays are near it, once they have been counted. */
  stays: number | null;
};

export type KeyDay = { on: string; label: string };
export type Nights = { checkIn: string; checkOut: string };
/** A sponsor as guests see it: a name, a rank and a logo. Never an amount. */
export type Backer = { name: string; rank?: "PLATINUM" | "GOLD" | "SILVER" | "BRONZE" | "SUPPORTER" | null; provider: string | null; logo?: string | null };
export type Giving = { percent: number; given: Array<{ organisation: string; purpose: string; amount: number; givenOn: string }> };
export type EventProgramme = {
  key: string; title: string; stage: ProgrammeStage; calledOff?: boolean; places: number; fee: number; soldOut: boolean; left: number | null;
  organiser: string | null; sponsors: string[]; backers?: Backer[]; gives: string; refundWords: string; nameWords: string;
};
export type EventTour = { key: string; title: string; operator: string; duration: string | null; photo: string | null; pricePerPerson: number; currency: string };
export type EventCity = EventPlace & { days: KeyDay[]; radiusKm?: number };
export type EventPage = {
  event: Omit<EventListItem, "places" | "programme" | "stays"> & { officialUrl: string | null; places: EventCity[]; ended: boolean };
  next?: { slug: string; name: string } | null;
  staysNear?: number | null;
  /** The city on show. */
  city: string | null;
  today: string;
  /** Set while rooms are not open yet. */
  roomsOpenOn: string | null;
  dates: Nights | null;
  tours: EventTour[];
  programme?: EventProgramme | null;
  giving?: Giving | null;
};
export type HostRank = "LEAD" | "KEY" | "HOST";
export type EventStay = {
  slug: string; title: string; type: string; area: string; image: string | null; at?: [number, number]; km: number;
  /** A private home: its point is a little way off until it is booked. */
  approximate: boolean;
  currency: string; total: number; joined?: boolean; rank?: HostRank;
  rooms?: { left: number; of: number | null } | null;
};
export type EventStays = { stays: EventStay[]; venue: [number, number] | null };
export type Drive = { km: number; minutes: number; line: [number, number][] };
