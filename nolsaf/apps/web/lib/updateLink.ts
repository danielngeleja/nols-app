/** The part of the address that opens one update on the updates page, made from its title. */
export const updateAnchor = (title: string) => title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
