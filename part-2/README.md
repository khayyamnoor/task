# Part 2: Lead capture and follow-up

An enquiry form, a lead list and automatic follow-up emails for Harbour City Plumbing. It runs in one free Google account, using a Google Sheet, Gmail and Google Apps Script.

| Asked for | How it works |
|---|---|
| Form with name, mobile, email and need | A web page from `Form.html`. Other websites can also send enquiries to the same link as JSON |
| Saved as a lead | One row per person in the **Leads** sheet. Every submission is also kept in **Enquiries** |
| Owner alerted within a minute | An email goes as soon as the form is sent |
| Follow-up now, day 2, day 5 | The first email goes straight away. A timer sends the others, counted from the enquiry |
| Stops on reply or opt-out | Replies are checked at every timer run and again right before each send. People can reply STOP or use the stop link, and are then marked **Do not contact** |
| Interested customers (extra) | A reply such as "yes", "interested" or "call me" is marked **Interested**, and their details and reply are emailed to `INTERESTED_EMAIL` |
| No second lead, no restart | People are matched by email **or** mobile. A repeat enquiry updates the same row and alerts the owner |

## What was changed for testing

`TEST_MODE: true` makes day 2 and day 5 into **2 minutes and 5 minutes**. The timer runs every minute, so an email can be up to about a minute late. For real use, set `TEST_MODE: false` and run `setup` again: the waits become 2 and 5 days, checked every 10 minutes.

## Set it up (about 10 minutes)

Use your own Google account, not a work one.

1. Go to https://sheets.new and name the sheet "Harbour City leads".
2. Choose **Extensions > Apps Script**.
3. Delete what is in `Code.gs`, paste in everything from [Code.gs](Code.gs), and save.
   To send interested customers to someone other than the owner, put their address in `INTERESTED_EMAIL`.
4. Click **+ > HTML**, name it `Form`, paste in everything from [Form.html](Form.html), and save.
5. Pick `setup` in the menu at the top and click **Run**. Google asks for permission and warns that the app is unverified, because you just made it. Choose **Advanced > Go to project > Allow**.
6. Click **Deploy > New deployment**, choose **Web app**, set **Execute as: Me** and **Who has access: Anyone**, then click **Deploy**.
7. Open the web app link. That is the enquiry form.

After changing the code later, use **Deploy > Manage deployments > Edit > New version**, so the link stays the same.

## Try it

Use a second email address of your own as the customer.

1. **Main path:** send the form and do nothing. Expect an alert, then emails at 0, 2 and 5 minutes. Status becomes "Finished".
2. **Reply:** use a new email and mobile, then reply YES to the first email. Status becomes "Interested", the details are emailed on, and no more follow-ups go. A reply that is not clearly a yes becomes "Replied".
3. **Opt out:** use another new email and mobile, and reply STOP or use the stop link. Status becomes "Do not contact".
4. **Repeat:** send the form again with the same email. There is still one lead, "Enquiries" goes up, and the emails keep their original times.

## Good to know

- A lead is saved before any email is sent. If an email fails, the error shows under "Problem" and it is tried again.
- **Email 1**, **Email 2** and **Email 3** show "Waiting", "Done" with the time, or "Stopped". The script reads them to know which email is next.
- **Interested** and **Do not contact** are Yes or No. Set either to Yes by hand and the emails stop at the next check.
- Replies are sorted by simple word patterns, not AI. Any reply stops the emails, and an unclear one is left as "Replied" for a person to read.
- Late replies still count. After the emails stop, replies are checked for 30 more days (3 hours in test mode), so a late STOP or YES still updates the sheet.
- Out-of-office messages do not stop the follow-up. An address that rejects our email does.
- The customer's own words are not repeated in the emails, so nobody can use the form to send a message to someone else.
- A free Gmail account can only send to a limited number of people a day, so a busy business would need a paid email service.
- Times in the sheet are text on purpose. In the first live test, Google Sheets shifted real date cells by hours and an email went out early.
- `tests/part2.test.mjs` checks all of this with stand-ins for Google's services. It does not replace the live test above.
