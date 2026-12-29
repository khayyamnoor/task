// Emails Claude wrote for the five sample businesses to contact. The app checks them like any other draft.
const offer = "We set up a digital receptionist that answers the calls you miss.";
export default {
  B02: { pain_point: "Nobody answers after 4pm or while on a job", page_detail: "Bookings by phone only, 7am to 4pm weekdays.", subject: "Calls after 4pm at Brightside",
    message: `Hi Brightside team,\n\nYour page says bookings are by phone only, 7am to 4pm weekdays. What happens when someone rings at 5pm, or while you're on a job?\n\n${offer} Could we have a 10-minute call to see if it would suit you?` },
  B08: { pain_point: "No one free to pick up while in a garden", page_detail: "Phone for a site visit.", subject: "Site visit calls at Greenline",
    message: `Hi Greenline team,\n\nI saw that you design and maintain gardens on the Upper North Shore, and that people phone to arrange a site visit. Who picks up when you're all out in a garden?\n\n${offer} Are you open to a 10-minute call about how it could work for Greenline?` },
  B10: { pain_point: "Can't answer the phone while washing a dog", page_detail: "I can't answer while I'm washing, so please be patient.", subject: "Calls while you're washing",
    message: `Hi Kelly,\n\nYour page says you can't answer while you're washing, and asks people to be patient. It's hard to pick up the phone with a wet dog in your hands.\n\n${offer} Could we have a 10-minute call about whether it would help?` },
  B14: { pain_point: "After-hours callers reach voicemail", page_detail: "After-hours calls go to voicemail.", subject: "Sparkle Clean's after-hours calls",
    message: `Hi Sparkle Clean team,\n\nI noticed that your after-hours calls go to voicemail, and that customers call to book a quote.\n\n${offer} It could pick up those after-hours calls too. Would you be open to a 10-minute call about it?` },
  B20: { pain_point: "No one free to answer in the middle of a move", page_detail: "We book moves by phone, 7 days.", subject: "Phone bookings at Reliable Removals",
    message: `Hi Reliable Removals team,\n\nYour page says you book moves by phone, 7 days a week. Who answers when the crew is in the middle of a move?\n\n${offer} Could we set up a 10-minute call to talk through whether it fits how you work?` },
};
