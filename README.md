# Lead sorter

This is part 1. Part 2, the enquiry form and follow-up emails, is in [part-2](part-2/README.md).

A web page that takes a list of businesses, decides which ones to contact, and writes a first email for each one worth contacting. It explains every decision with a quote or field from the listing. It cannot send email.

## What it does

1. **Read.** Finds facts on each business page, such as "closed" or "no sales emails". Each fact must be an exact quote.
2. **Decide.** Fixed rules in `public/lib/rules.js` choose the outcome. No AI is used here, so the same facts always give the same answer.
3. **Write.** Each "Contact" business gets an email built on one true detail from its page and the phone problem that detail points to.
4. **Check.** An email is held back if it has 90 words or more, mentions a price, discount or promise, or uses a detail that is not on the page.

| Decision | When |
|---|---|
| Do not contact | Any one of: marked do not contact, page asks not to be contacted, on the suppression list, already a client, contacted in the last 90 days, closed, outside Greater Sydney, over 20 staff, duplicate, no phone bookings |
| Check first | No email, email unchecked, someone else decides, or information is missing or unclear |
| Contact | Everything else |

"Do not contact" always beats "Check first".

The finished answers for the 20 sample listings are in [results/sample-results.csv](results/sample-results.csv): every original column, then decision, reason, evidence, subject and body. Claude wrote those five emails in advance. The website shows the same ones for the samples. Rebuild the file with `node scripts/sample-results.mjs`.

## Trying it

The page opens with the 20 samples already sorted. Contact, Check first, Do not contact and CSV file are separate tabs, and CSV file previews the download. How it works explains the steps in plain words. The Listings tab has more to try:

- **Use your own file** takes a CSV of your own, including 500 rows or more.
- **500 test rows** copies the made-up samples 25 times with new names and emails: 125 contact, 75 check first, 300 do not contact.
- **Find businesses for me** takes keywords, such as "plumber, dentist", and fetches up to 500 independent Sydney businesses with a listed phone number, live from [OpenStreetMap](https://www.openstreetmap.org/copyright) (© OpenStreetMap contributors, ODbL). OpenStreetMap has no staff numbers and its emails are unchecked, so these start in "Check first". Fill in `staff` and set `email_checked` to yes once a person has confirmed them.

## Visiting websites

Add a `website` column and tick **Visit websites**. The home, contact and about pages are read and added to `page_text` before anything is decided. It needs `APP_PASSWORD` but not an API key.

- If a website cannot be read, the business goes to "Check first".
- It follows each site's robots.txt and only opens public web addresses.
- Sites that build their page with JavaScript may show no text, so they also go to "Check first".
- It does not collect email addresses.

## Two modes

- **Basic** finds facts with word patterns and fills in set email wording. It is free and needs no setup, but it can miss unusual wording.
- **AI** uses Claude to read pages and write a different email for each business. Use this for real lists. It needs an API key, and each run costs money.

## Run it on your computer

Needs Node 22.9 or newer.

```
npm install
npm run dev
```

Open http://localhost:3000 and the 20 samples are already sorted. Run the tests with `npm test`.

## Put it on Vercel

1. In Vercel, choose Add New > Project and import this GitHub repository. Leave the build settings as they are.
2. For AI mode, add two environment variables: `ANTHROPIC_API_KEY`, and `APP_PASSWORD` (a long password you choose). Without both, only Basic mode is available. `APP_PASSWORD` alone turns on website visits.
3. Deploy.

Anyone with the link can use Basic mode. AI mode and website visits need the password, so strangers cannot spend your credit.

## Good to know

- **Stop button:** it opens a ready-written STOP email to your reply address. Add each person who replies to the suppression list. "Copy email" includes the button; the CSV has plain text only.
- **Your lists** are saved in your own browser, not on a server. In AI mode, business names, trades and page text are sent to Claude. Email addresses are not sent, unless one appears in the page text.
- **Suburbs** come from the public [Australian postcodes dataset](https://github.com/matthewproctor/australianpostcodes). The Central Coast goes to "Check first", because people disagree on whether it is Greater Sydney. Listings are assumed to be in NSW.
- **Dates** are day/month/year.
- **Before sending,** check Australia's spam rules on consent and contact details: https://www.acma.gov.au/avoid-sending-spam

## Files

| File | Job |
|---|---|
| `public/lib/rules.js` | The decision rules |
| `public/lib/email.js` | Sign-off, Stop button and email checks |
| `public/lib/basic.js` | Basic mode |
| `api/ai.js` | AI mode (runs on Vercel) |
| `api/site.js`, `server/website.js` | Website visits (run on Vercel) |
| `tests/pipeline.test.mjs` | Tests, including the 20 samples and a 500-row run |
