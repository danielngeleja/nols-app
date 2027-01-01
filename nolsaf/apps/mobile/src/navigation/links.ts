/** Links of our website the app opens itself. Only what has the right shape is let in from a link. */
export const EVENT_LINKS = {
  Events: "public/events",
  Event: {
    path: "public/events/:slug",
    parse: {
      /** The partner who shared the link. */
      by: (value: string) => (/^[a-f0-9]{20}$/.test(value) ? value : undefined),
      city: (value: string) => (/^[a-z0-9-]{1,60}$/.test(value) ? value : undefined),
      channel: (value: string) => (/^[a-z]{2,12}$/i.test(value) ? value.toLowerCase() : undefined),
      name: () => undefined
    }
  },
  EventTickets: { path: "public/entries/:order" }
};

const OURS = /^(?:https:\/\/(?:www\.)?nolsaf\.com|nolsaf:\/)\/(public\/events\/[^/?#]+\/[^?#]+.*)$/i;
/** A page under an event that only the website has, such as the one for owners: its address there. Null for every other link. */
export const websiteOnly = (url: string | null | undefined): string | null => {
  const page = OURS.exec(url ?? "")?.[1];
  return page ? `https://www.nolsaf.com/${page}` : null;
};
