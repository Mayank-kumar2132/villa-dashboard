# Villa morning dashboard

A manager with three villas sees, in one minute, what is wrong today and what to do.

**Online demo:** `https://mayank-kumar2132.github.io/villa-dashboard/`
Press "Load the day 1 sample files". All data is invented.

## What it does

- Upload bookings and payments (CSV). Shows problems, a 14-night villa calendar, arrivals and money.
- Problems are ranked and can be ticked. Uploading the same file again repeats nothing and keeps ticks.
- Morning email and a 2 pm "still open" email, to the owner unless the owner chooses another address, with Done links.
- "Ask" box using AI. The AI only picks facts that the code wrote, so it cannot make up an amount or date. If the files do not show it, it says "I don't know".
- Nothing is refunded, cancelled or sent to a guest.

## Two versions

| | Online demo (GitHub Pages) | Full app (Google Apps Script) |
|---|---|---|
| Upload, problems, ticks | Yes | Yes |
| Emails | Preview; really sent only to addresses the owner approved | Really sent |
| Ask box (AI) | Yes, through Apps Script (the key is never on the page; 100 questions a day) | Yes |

## Code

- `app/Logic.gs` all amounts, dates and problem rules
- `app/Code.gs` storage, AI call, emails, access check
- `app/Index.html` the screen
- `build.js` builds `docs/index.html` (the demo) from the files above
- `test/test.js` checks: `node test/test.js`

Setting up the full app: see [SETUP.md](SETUP.md).

## Limits

- Guest notes are matched by patterns (guest numbers, times, refund wording). Other notes are shown for a person to read.
- The rules give no Vrbo fee and no payout dates, so those show "I don't know" and unpaid future bookings are not called overdue.
