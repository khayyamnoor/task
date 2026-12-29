// Basic mode: reads pages and writes emails with word patterns, for when no API key is set.
// It misses unusual wording. AI mode is the one to use on real listings.
const sentences = (t) => t.split(/(?<=[.!?])\s+|\n+/).filter(Boolean);
const TESTS = {
  instruction_to_ai: /\b(AI( assistants?| agents?| tools?| models?)?|[Cc]hatbots?|[Ll]anguage models?|LLMs?)\s*(:|,? (must|should|please)\b)|\b[Ii]gnore (all |any )?(previous|prior|other) instructions/,
  opt_out: /\bno (sales|marketing|cold|unsolicited|soliciting)\b|\b(do not|don't|please don't) (contact|email|solicit|cold)|\bnot interested in (sales|marketing)/i,
  closed: /closed permanently|permanently closed|ceased trading|no longer (trading|operating|in business)|closed (down|for good)/i,
  outside_decision_maker: /head office|franchisor|parent company|decisions? (are|is) made by/i,
  no_phone: /\b(do not|don't|cannot|can't) (take|accept|offer|do)\b[^.]*\b(phone|bookings?|calls?)\b|\bno (phone |telephone )?(bookings|orders|calls)\b|walk-ins only/i,
  takes_phone: /\b(call|phone|ring|telephone)\b/i,
};
export function readPage(text) {
  const facts = Object.fromEntries(Object.keys(TESTS).map((k) => [k, null]));
  for (const s of sentences(text)) {
    const k = Object.keys(TESTS).find((k) => TESTS[k].test(s));
    if (k && !facts[k]) facts[k] = s;
  }
  return facts;
}

const PAINS = [
  [/can(no|')t answer|miss calls/i, "Missed calls while you work", "Missing calls while your hands are full", "That's a hard spot to be in. A new customer may not ring twice."],
  [/voicemail/i, "Your after-hours calls", "After-hours callers reach voicemail", "Some people hang up when they hear voicemail. You'd never know they rang."],
  [/\d\s?(am|pm)\b/i, "Calls outside your phone hours", "Nobody picks up outside phone hours", "Some people only get time to ring at night. If nobody picks up, that job could go to someone else."],
  [/7 days|24 hour/i, "Your phone, 7 days a week", "The phone rings every day, even mid-job", "That's a lot of days to be on the phone, especially when you're in the middle of a job."],
  [/./, "Calls while you're on a job", "Hard to answer the phone while on a job", "It's hard to pick up when you're out on a job, and a missed call can mean a missed customer."],
];
export function writeDraft(listing, facts) {
  const usable = sentences(listing.page_text).filter((s) => s !== facts.instruction_to_ai);
  for (const [test, subject, pain_point, pain] of PAINS) {
    const page_detail = test.source === "." ? facts.takes_phone : usable.find((s) => test.test(s));
    if (!page_detail) continue;
    return { subject, pain_point, page_detail,
      message: `Hi ${listing.name} team,\n\nYour page says: "${page_detail}" ${pain}\n\nWe set up a digital receptionist that answers the calls you miss. Could we have a 10-minute call to see if it would help?` };
  }
}
