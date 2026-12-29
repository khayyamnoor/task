// Finds real local businesses that list a phone number, live from OpenStreetMap (data: ODbL licence).
const API = "https://overpass-api.de/api/interpreter";
const PHONE = '[~"^(contact:)?phone$"~"."]';
const KINDS = {
  craft: "plumber|electrician|hvac|roofer|gardener|carpenter|painter|locksmith|tiler|glaziery|builder|handyman|cleaning|pest_control|upholsterer|joiner",
  shop: "car_repair|tyres|hairdresser|beauty|florist|pet_grooming|massage|locksmith|optician",
  amenity: "dentist|veterinary|clinic",
  healthcare: "physiotherapist|podiatrist|dentist|chiropractor",
};
// Chains (tagged "brand") are left out, because a head office usually decides.
const QUERY = `[out:json][timeout:40][bbox:-34.20,150.60,-33.50,151.35];(${Object.entries(KINDS).map(([k, v]) => `nwr[name][!brand]${PHONE}[${k}~"^(${v})$"];`).join("")});out tags 3000;`;

export function toListings(elements, limit) {
  const get = (t, k) => (t[k] || t[`contact:${k}`] || "").split(";")[0].trim();
  return elements.filter((e) => e.tags?.name).map(({ type, id, tags: t }) => ({
    id: `OSM-${type[0]}${id}`, name: t.name, suburb: t["addr:suburb"] || "",
    trade: (t.craft || t.shop || t.healthcare || t.amenity || "").split(";")[0].replace(/_/g, " "),
    staff: "", email: get(t, "email"), email_checked: "no", do_not_contact: "no", page_text: "", website: get(t, "website"),
  })).map((l) => [l, !!l.email * 4 + !!l.website * 2 + !!l.suburb]).sort((a, b) => b[1] - a[1]).slice(0, limit).map(([l]) => l);
}
export async function fetchBusinesses(limit = 500) {
  const r = await fetch(API, { method: "POST", body: new URLSearchParams({ data: QUERY }), signal: AbortSignal.timeout(60000) }).catch(() => null);
  const data = r?.ok ? await r.json().catch(() => null) : null;
  if (!data?.elements?.length || data.remark) throw new Error("OpenStreetMap is busy right now. Wait a minute and try again.");
  return toListings(data.elements, limit);
}
