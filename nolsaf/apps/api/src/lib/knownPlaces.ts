/**
 * Places people come to Tanzania for, by the names they use themselves. Asked
 * first when somebody says where they are coming for: map services miss many of
 * them ("KCMC", "Bugando") or answer with a village of a similar name.
 *
 * Points are from OpenStreetMap contributors (ODbL), which every map credits.
 */
export type PlaceKind = "university" | "hospital" | "airport" | "venue" | "bus" | "place" | "area";
/** `at`: longitude first, as maps read it. */
export type FoundPlace = { name: string; area: string; kind: PlaceKind; at: [number, number]; /** The letters it goes by, on a ticket or an admission letter. */ short?: string };
type Known = FoundPlace & { also: string };

const known = (kind: PlaceKind, name: string, area: string, latitude: number, longitude: number, also = ""): Known => ({ kind, name, area, at: [longitude, latitude], also });

export const KNOWN_PLACES: Known[] = [
  known("university", "University of Dar es Salaam", "Dar es Salaam", -6.78, 39.2052, "UDSM Chuo Kikuu Mlimani"),
  known("university", "Ardhi University", "Dar es Salaam", -6.7643, 39.2121, "ARU"),
  known("university", "Institute of Finance Management", "Dar es Salaam", -6.8138, 39.2936, "IFM"),
  known("university", "Open University of Tanzania", "Dar es Salaam", -6.7828, 39.2657, "OUT"),
  known("university", "University of Dodoma", "Dodoma", -6.2092, 35.802, "UDOM"),
  known("university", "Sokoine University of Agriculture", "Morogoro", -6.8531, 37.657, "SUA"),
  known("university", "Mzumbe University", "Morogoro", -6.9267, 37.5675),
  known("university", "Mbeya University of Science and Technology", "Mbeya", -8.9423, 33.416, "MUST"),
  known("university", "Saint Augustine University of Tanzania", "Mwanza", -2.5988, 32.9027, "St SAUT"),
  known("university", "State University of Zanzibar", "Zanzibar", -6.1657, 39.1919, "SUZA"),
  known("hospital", "Muhimbili National Hospital", "Dar es Salaam", -6.8083, 39.2723, "MNH MUHAS University of Health and Allied Sciences Hospitali"),
  known("hospital", "Aga Khan Hospital", "Dar es Salaam", -6.804, 39.288),
  known("hospital", "Kilimanjaro Christian Medical Centre", "Moshi, Kilimanjaro", -3.3192, 37.3275, "KCMC Hospital"),
  known("hospital", "Bugando Medical Centre", "Mwanza", -2.5277, 32.9074, "BMC Hospital"),
  known("hospital", "Benjamin Mkapa Hospital", "Dodoma", -6.2301, 35.8473, "BMH"),
  known("hospital", "Mnazi Mmoja Hospital", "Zanzibar", -6.1682, 39.1903),
  known("hospital", "Mbeya Zonal Referral Hospital", "Mbeya", -8.8891, 33.4388, "MZRH"),
  known("airport", "Julius Nyerere International Airport", "Dar es Salaam", -6.8742, 39.2075, "JNIA DAR"),
  known("airport", "Kilimanjaro International Airport", "Kilimanjaro", -3.4281, 37.0763, "KIA JRO"),
  known("airport", "Abeid Amani Karume International Airport", "Zanzibar", -6.2241, 39.2241, "AAKIA ZNZ"),
  known("airport", "Arusha Airport", "Arusha", -3.3668, 36.6257, "ARK"),
  known("airport", "Mwanza Airport", "Mwanza", -2.4463, 32.9314, "MWZ"),
  known("airport", "Dodoma Airport", "Dodoma", -6.1702, 35.7546, "DOD"),
  known("airport", "Songwe Airport", "Mbeya", -8.921, 33.2741, "MBI"),
  known("venue", "Benjamin Mkapa Stadium", "Dar es Salaam", -6.8536, 39.2733, "Uwanja wa Taifa National"),
  known("venue", "Julius Nyerere International Convention Centre", "Dar es Salaam", -6.811, 39.2922, "JNICC Conference"),
  known("venue", "Arusha International Conference Centre", "Arusha", -3.3679, 36.6965, "AICC Convention"),
  known("venue", "Mlimani City", "Dar es Salaam", -6.7728, 39.2207, "Mall Conference Centre"),
  known("venue", "Amaan Stadium", "Zanzibar", -6.166, 39.2238),
  known("venue", "Sheikh Amri Abeid Stadium", "Arusha", -3.3689, 36.6859),
  known("venue", "CCM Kirumba Stadium", "Mwanza", -2.499, 32.9001),
  known("bus", "Magufuli Bus Terminal", "Dar es Salaam", -6.7846, 39.1089, "Mbezi Stendi"),
  // Neighbourhoods whose name another town or village also has, or that map services miss.
  known("area", "Masaki", "Dar es Salaam", -6.7576, 39.2768),
  known("area", "Oyster Bay", "Dar es Salaam", -6.7618, 39.2783, "Oysterbay"),
  known("area", "Msasani", "Dar es Salaam", -6.7678, 39.2666),
  known("area", "Mikocheni", "Dar es Salaam", -6.7637, 39.2542),
  known("area", "Mbezi Beach", "Dar es Salaam", -6.7178, 39.2345),
  known("area", "Upanga", "Dar es Salaam", -6.8077, 39.2807),
  known("area", "Kariakoo", "Dar es Salaam", -6.8204, 39.2758),
  known("area", "Kigamboni", "Dar es Salaam", -6.8255, 39.3094),
  known("area", "Kijitonyama", "Dar es Salaam", -6.7767, 39.2434),
  known("area", "Stone Town", "Zanzibar", -6.1627, 39.1897, "Mji Mkongwe"),
  known("area", "Paje", "Zanzibar", -6.2667, 39.5341),
  known("area", "Sakina", "Arusha", -3.3528, 36.6613),
  known("area", "Capri Point", "Mwanza", -2.5264, 32.8896),
];

export const placeWords = (text: string) => text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim().split(" ").filter((word) => word && !["of", "the", "ya", "wa", "and"].includes(word));
/** An airport goes by the code on the ticket, written last; the others by the first letters given. */
const lettersOf = ({ also, kind }: Known) => { const all = also.split(" ").filter((word) => /^[A-Z]{3,5}$/.test(word)); return kind === "airport" ? all.at(-1) : all[0]; };
const view = (known: Known): FoundPlace => { const { also: _also, ...place } = known, short = lettersOf(known); return short ? { ...place, short } : place; };

/** Every word typed must begin a word of the place, so "udsm", "mkapa stad" and "chuo kikuu" all find it. */
export function knownPlaces(query: string): FoundPlace[] {
  const asked = placeWords(query);
  if (!asked.length) return [];
  // The whole name is that place alone, though other places share its words.
  const named = KNOWN_PLACES.filter((place) => placeWords(place.name).join(" ") === asked.join(" "));
  if (named.length) return named.map(view);
  return KNOWN_PLACES.filter((place) => {
    const words = placeWords(`${place.name} ${place.also} ${place.area}`);
    const own = placeWords(`${place.name} ${place.also}`);
    // A town alone is the town, not everything in it.
    return asked.every((word) => words.some((one) => one.startsWith(word))) && asked.some((word) => own.some((one) => one.startsWith(word)) && !placeWords(place.area).some((one) => one.startsWith(word)));
  }).map(view);
}

/** What people come for, everywhere: all of ours but the neighbourhoods. */
export const wellKnownPlaces = (): FoundPlace[] => KNOWN_PLACES.filter((place) => place.kind !== "area").map(view);
export const placesOfKind = (kind: PlaceKind): FoundPlace[] => KNOWN_PLACES.filter((place) => place.kind === kind).map(view);
