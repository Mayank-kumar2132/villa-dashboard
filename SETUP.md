# Villa morning dashboard

Google Apps Script app. Code is in `app/`. Tests: `node test/test.js`.

## Put it online (about 10 minutes)

1. Open https://script.google.com with the account that should receive the emails. New project.
2. Project Settings (gear): tick **Show "appsscript.json" manifest file in editor**.
3. Copy the files from `app/` into the project:
   - `appsscript.json` replaces the existing one
   - `Code.gs` replaces `Code.gs`
   - add a Script file named `Logic`, paste `Logic.gs`
   - add an HTML file named `Index`, paste `Index.html`
4. Project Settings > Script properties > add `OPENAI_API_KEY` with your own key from https://platform.openai.com. Never put the key in the code or in an email. To use another model, add `OPENAI_MODEL`.
5. In the editor choose the function `setup` and press Run. Allow the permissions. This sets the 8 am and 2 pm emails (Dublin time).
6. Deploy > New deployment > Web app. Execute as **Me**, access **Only myself**. Copy the URL.
7. Script properties > add `WEBAPP_URL` with that URL (used by the Done links).
8. Open the URL, upload the two CSVs and `house_rules.txt`.

After changing code: Deploy > Manage deployments > edit > New version (the URL stays the same).

## The demo call

Before the call:
- Run `resetAll` in the editor, upload the day 1 files, tick one item, send both emails.
- Ask two questions: one the data answers, one it does not ("What is the wifi password?" should give "I don't know").

During the call:
1. Do **not** run `resetAll`. Ticked items must stay ticked.
2. **Change "Today is" to the new day**, unless they give a new house rules file.
3. Look at the new files. If they hold everything (old rows too), leave the box unticked. If they hold only new rows, tick "add to what is there".
4. Upload, read out the top problems, tick one, upload the same files again to show it stays ticked.
5. Send the morning email, tick an item from its Done link, send the 2 pm email.

## Limits

- Guest notes are matched by patterns (guest numbers, times, refund wording). Other notes are shown as "read the guest note".
- Fees for Vrbo and typed-by-hand bookings are not in the rules, so expected amounts show "I don't know".
- The rules give no payout dates, so an unpaid future booking is listed but not called overdue.
- The Ask box can only answer with facts the app already holds. A wrong choice of fact is possible; a made-up amount or date is not.

## Letting reviewers open the full app (optional)

1. Script properties: add `ACCESS_CODE` with a long code of your own. Without it only the owner gets in.
2. Deploy > Manage deployments > edit > **Who has access: Anyone**, New version.
3. Send the URL and the code. Visitors can upload files, ask questions (uses your OpenAI credit) and send emails to you only.
4. After the interview set access back to **Only myself** and delete the code.
