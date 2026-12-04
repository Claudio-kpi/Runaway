# Travel Runway

Personal travel-finance tracker. One question answered: **how many more days can I keep travelling?**
Plain HTML, CSS and JavaScript. No server, no account, no subscription. Data stays on your device (IndexedDB).

## Files

All files sit in one flat folder (no sub-folders), so they upload in one go. `engine.js` is the maths, `app.js` the screens, `db.js` the storage, `sw.js` offline mode, `icon-*.png` the icons. `tests/` is not in the site zip; it only matters if you want to re-run the checks on a computer (`node tests/engine.test.js`).

## Put it online (free) and install it

Step by step is in the chat message that came with this zip. In short: unzip, create a free GitHub account, make a public repository, upload all the files, switch on GitHub Pages, open the address in Safari, tap Share > Add to Home Screen.

If you are in mainland China, GitHub Pages can be slow or unreliable. You only need it to load **once** on each device: after Add to Home Screen the app is stored on the device and runs offline.

## Your data

- Each device keeps its own data. iPhone and iPad do not sync. Use Settings > Export backup, then Import backup on the other device.
- Safari can delete a web app's stored data if you do not open it for about a week or the device runs low on space. Sources disagree on whether Home Screen apps are exempt, so treat backups as required: export one every week or two and keep it in iCloud Drive or Files.
- After you change any file, raise `VERSION` in `sw.js` (for example `tr-v2`) so installed copies update.

## How the numbers work

- **Spendable** = money in all accounts, minus estimates for days you did not record, minus unpaid bookings, minus your protected reserve.
- **Days left** = day-by-day projection. Each day costs food + local transport + activities + other + accommodation (nights with no booking) + a weekly allowance for souvenirs and clothes. Bookings leave the pot on their due date.
- **Estimates to your own data:** a new country starts from your earlier visits, or from the starter prices in Settings. After 5 logged days in that country (changeable) your own average takes over, blended in gradually. You choose a 7, 14 or 30 day window.
- **Not counted in the daily average:** international transport, occasional purchases, and anything you tick as one-off. They still reduce your money.
- **Forgotten days:** a day with no expenses gets an estimate in the forecast only. Balances are not touched until you accept it. Entering a real expense for that day and category replaces the estimate.
- **Weekly balance check:** type your real balances. Differences are saved as corrections. Nothing is deleted. After a check of all accounts, earlier unrecorded days are no longer deducted again.
- **Transfers** move money between your accounts and are never an expense.

## Known limits

- Exchange rates and destination prices are **starter values, not live data**. Edit them in Settings.
- No timed notifications (the web cannot do this for free). Settings > Reminders downloads a calendar file with a daily and a weekly alert.
- No syncing between devices. No bank connections, by design.

## Later: native iOS (needs a Mac)

Wrap this exact code with [Capacitor](https://capacitorjs.com): `npm i @capacitor/core @capacitor/cli @capacitor/ios`, `npx cap init`, `npx cap add ios`, `npx cap open ios`. That adds real local notifications. Installing on your own iPhone from Xcode with a free Apple ID works but expires every 7 days. The App Store needs the paid developer programme (USD 99 a year, about AUD 150).
