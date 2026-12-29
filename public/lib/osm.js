// Finds real local businesses that list a phone number, live from OpenStreetMap (data: ODbL licence).
const API = "https://overpass-api.de/api/interpreter";
const PHONE = '[~"^(contact:)?phone$"~"."]';
const HEAD = "[out:json][timeout:40][bbox:-34.20,150.60,-33.50,151.35];", TAIL = "out tags 3000;";
const TAGS = "^(craft|shop|amenity|healthcare|office|leisure)$";
// With no keywords: trades and local services that usually live on the phone.
const KINDS = {
  craft: "plumber|electrician|hvac|roofer|gardener|carpenter|painter|locksmith|tiler|glaziery|builder|handyman|cleaning|pest_control|upholsterer|joiner",
  shop: "car_repair|tyres|hairdresser|beauty|florist|pet_grooming|massage|locksmith|optician",
  amenity: "dentist|veterinary|clinic",
  healthcare: "physiotherapist|podiatrist|dentist|chiropractor",
};
// Everyday words, and the words OpenStreetMap or a business name is likely to use instead.
const SAME = { plumber: ["plumb"], electrician: ["electric"], cleaner: ["clean"], roofer: ["roof"], painter: ["paint"], builder: ["build"], dentist: ["dent"], vet: ["veterinar", "vet"],
  physio: ["physio"], physiotherapist: ["physio"], mechanic: ["mechanic", "car_repair"], hairdresser: ["hair"], barber: ["barber"], landscaper: ["landscap", "garden"], gardener: ["garden"],
  removalist: ["removals", "removalist", "moving_company"], lawyer: ["lawyer", "legal", "law"], accountant: ["account"], cafe: ["cafe", "café"], locksmith: ["locksmith"], florist: ["florist", "flower"],
  "air conditioning": ["hvac", "air condition"], "pest control": ["pest"], "real estate": ["estate_agent", "real estate"], gym: ["gym", "fitness"], "dog groomer": ["pet_grooming", "groom"] };

export function parseKeywords(text) {
  const words = [...new Set(text.toLowerCase().split(/[,;\n]+/).map((w) => w.replace(/[^\p{L}\p{N}&' -]/gu, " ").replace(/\s+/g, " ").trim()).filter(Boolean))];
  if (words.length > 10) throw new Error("Use up to 10 keywords.");
  if (words.some((w) => w.length < 3)) throw new Error("Each keyword needs at least 3 letters.");
  return words;
}
export function buildQuery(keywords) {
  // Chains (tagged "brand") are left out, because a head office usually decides.
  const base = `nwr[name][!brand]${PHONE}`;
  if (!keywords.length) return `${HEAD}(${Object.entries(KINDS).map(([k, v]) => `${base}[${k}~"^(${v})$"];`).join("")});${TAIL}`;
  const stems = keywords.flatMap((w) => SAME[w] ?? SAME[w.replace(/s$/, "")] ?? [w.replace(/([^s])s$/, "$1")]);
  const match = `(^|[ _;])(${[...new Set(stems)].map((s) => s.replace(/[ _]/g, "[ _]")).join("|")})`;
  return `${HEAD}(${base}[~"${TAGS}"~"${match}",i];${base}[~"${TAGS}"~"."][name~"${match}",i];);${TAIL}`;
}

export function toListings(elements, limit) {
  const get = (t, k) => (t[k] || t[`contact:${k}`] || "").split(";")[0].trim();
  return elements.filter((e) => e.tags?.name).map(({ type, id, tags: t }) => ({
    id: `OSM-${type[0]}${id}`, name: t.name, suburb: t["addr:suburb"] || "",
    trade: (t.craft || t.shop || t.healthcare || t.amenity || "").split(";")[0].replace(/_/g, " "),
    staff: "", email: get(t, "email"), email_checked: "no", do_not_contact: "no", page_text: "", website: get(t, "website"),
  })).map((l) => [l, !!l.email * 4 + !!l.website * 2 + !!l.suburb]).sort((a, b) => b[1] - a[1]).slice(0, limit).map(([l]) => l);
}
export async function fetchBusinesses(keywordText = "", limit = 500) {
  const words = parseKeywords(keywordText);
  const r = await fetch(API, { method: "POST", body: new URLSearchParams({ data: buildQuery(words) }), signal: AbortSignal.timeout(60000) }).catch(() => null);
  const data = r?.ok ? await r.json().catch(() => null) : null;
  if (!data?.elements || data.remark) throw new Error("OpenStreetMap is busy right now. Wait a minute and try again.");
  if (!data.elements.length) throw new Error(`No Sydney businesses with a phone number were found for "${words.join(", ")}". Try a simpler word, such as plumber.`);
  return toListings(data.elements, limit);
}
