# Two Pots

[![CI](https://github.com/AnoushahWasif/two-pots/actions/workflows/ci.yml/badge.svg)](https://github.com/AnoushahWasif/two-pots/actions/workflows/ci.yml)

My bank account holds my money and money I look after for family, and the bank only shows one number. This app splits that number into two pots and keeps track of where each one goes. It runs on my phone and laptop with the same data, stored in a Google Sheet I own.

**[Try the demo](https://anoushahwasif.github.io/two-pots/?demo)** (made-up numbers, nothing is saved)

![Home screen with two pots, money owed between them and recent entries](docs/home-laptop.png)

## Features

- Two pots that always add up to the bank balance
- Other banks and wallets: each has its own balance, and moving money between them isn't counted as spending
- Money in (to one pot or split), money out, and moves between pots
- What came in and went out between any two dates, by pot, bank, type or category
- Summary per pot for a month or any two dates, which can be shared as text without the other pot's amounts
- A PDF statement for any dates, for one pot or both
- Spending compared with the month before, and a tap on a category to see what's in it
- Payments that come back every month are offered when they're due
- One-tap fill for things entered before
- Borrowing between pots, tracked until it's paid back
- Plans: set money aside, pay from it, and send someone the list of payments
- Paste bank SMS, one or a whole chat of old ones: it reads who, how much and when, asks what it was for, and I tap the pot
- Match with bank: type the real balance and see what's missing
- An Android app, with a second version that notices the bank's SMS by itself
- Works offline and sends changes later
- Light and dark mode
- Backup to a file, or download the sheet as Excel

<img src="docs/statement.png" alt="A one-page statement with totals, spending by category and every payment" width="420">

## Stack

React 19, TypeScript, Vite, zod, jsPDF. Java for the Android shell. Google Apps Script and Sheets. GitHub Pages. Vitest.

## How it fits together

```mermaid
flowchart LR
    SMS[Bank SMS] --> Android[Android app] --> App[Web app: phones and laptop]
    App <--> Script[Apps Script] <--> Sheet[(Google Sheet)]
```

[Architecture and threat model](docs/ARCHITECTURE.md)

## Quick start

To use it, follow [docs/SETUP.md](docs/SETUP.md). To work on it (Node 22.12+):

```sh
npm install
npm run dev      # open /two-pots/?demo
npm test
npm run lint
npm run build
```

## Structure

```
src/domain/   money rules and message reading
src/data/     sync, offline queue, demo data
src/ui/       screens
sheet/        the Google Sheet script
android/      the Android app
test/         tests, with a fake sheet that runs the real script
```

## Results

192 web tests, plus Java tests for the message filter and an emulator run in CI that texts the app. The web tests run the real sheet script against a fake sheet: two devices syncing, offline changes, repeated requests, and hand-edited rows.

## Limitations

- Every connected device can see and change everything. There are no separate users.
- Play Protect blocks the SMS version of the Android app when it's downloaded, so most phones will use the plain one.
- Only the main bank can hold both pots. Money in other banks is all the first pot's.
- It can't see the bank account. It knows what messages and I tell it.
- The message reader has only been checked against one real message, for money coming in.
- If the same entry is edited on two offline devices, the last one to sync wins.
- Every sync sends the whole sheet back, which is fine for a few thousand rows.

## License

MIT
