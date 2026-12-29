// 500 made-up rows: the 20 samples copied 25 times, each copy with its own ID, name and email.
export function make500(listings, today) {
  const big = Array.from({ length: 25 }, (_, n) => listings.map((l) => ({ ...l, id: `${l.id}-${n + 1}`, name: `${l.name} ${n + 1}`, email: l.email && `n${n + 1}.${l.email}` }))).flat();
  const of = (re) => big.filter((l) => re.test(l.id));
  return { listings: big, lists: { today,
    suppression: of(/^B(05|18)-/).map((l) => l.email).join("\n"),
    contacted: [...of(/^B07-/).map((l) => `${l.email} on 02/12/2026`), ...of(/^B08-/).map((l) => `${l.email} on 14/08/2026`)].join("\n"),
    clients: of(/^B01-/).map((l) => l.name).join("\n") } };
}
