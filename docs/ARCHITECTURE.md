# Architecture

## What it's for

One bank account holds two people's money. The bank shows one balance; this app keeps track of whose it is. The rule everything follows: **pot one + pot two = the bank balance**.

Other banks can be added next to it, for the first pot's money only. Then both pots add up to all the banks together.

A household: a few phones and a laptop, all trusted with both pots.

## Parts

```mermaid
flowchart LR
    Bank[Bank SMS] --> Android[Android app]
    Android -->|after the # in the address| Phone
    subgraph Google[Owner's Google account]
        Script[Apps Script web app] <--> Sheet[(Google Sheet)]
    end
    Phone[Web app on phone] <-->|app key| Script
    Laptop[Web app on laptop] <-->|app key| Script
    Pages[GitHub Pages] -.->|code only| Phone
    Pages -.->|code only| Laptop
```

| Part | Where | Job |
|---|---|---|
| Money rules | `src/domain` | Amounts, pots, loans, plans, reading messages. No screens, no network. |
| Store | `src/data` | Last copy of the sheet, queue of unsent changes, syncing. |
| Screens | `src/ui` | React. |
| Android app | `android/` | Catches the bank's SMS, notifies, and opens the web app in Chrome. |
| Sheet script | `sheet/Code.gs` | Checks keys, applies changes to the sheet. |

## How a change travels

1. The change goes into a queue in the browser and shows on screen at once.
2. The queue is sent as batches. The script applies them under a lock and answers with everything in the sheet.
3. The browser replaces its copy and clears what it sent. Anything added in the meantime stays queued.

Offline, step 2 waits. Each batch has an id and the script remembers the last 200, so a batch sent twice after a lost reply is applied once.

## Decisions

- **Google Sheet as the database.** The owner can read, fix and export the data without the app, and it's free. It would be the wrong choice for more than one person or many thousands of rows.
- **An entry stores what it did to each pot** (`mine`, `other`), not a type with special cases. Balances are plain sums, and a move that doesn't add up to zero is refused.
- **The bank is a separate fact from the pot.** An entry names its bank, and the main one is an empty name, so everything saved before there were other banks still reads correctly. Moving money between banks is its own kind of entry: it leaves both pots alone, so it never shows up as spending. Overdraw warnings are per bank, because money in another bank can't cover the second pot being spent from the main one.
- **The script says which version it is.** Google doesn't update a pasted script, and an old one would silently drop which bank an entry belongs to. The app won't add a bank until the sheet answers with version 2.
- **Old payments don't change today's balance.** The opening balance is what the bank showed that day, so it already includes everything before it. Saving an older payment corrects the opening balance by the same amount. For the opening day itself, the app asks.
- **Statements are made on the device.** The PDF is drawn in the browser, so no payment leaves for a PDF service. The library is loaded only when a statement is asked for. Every page says it's the owner's own record and not a bank document.
- **Whole paisa in the app, rupees in the sheet.** Integers don't drift.
- **The Android app is a shell around the web app** (a Trusted Web Activity). Web changes reach it without a new APK, and it shares Chrome's connection to the sheet. It holds no keys.
- **Two versions of the Android app.** A web page can't read SMS, so one version does. Play Protect blocks downloaded apps that ask for SMS, so the main one doesn't ask. Same id and key: either installs over the other.
- **One extra repo for the proof file.** Android opens the page without an address bar only if `anoushahwasif.github.io/.well-known/assetlinks.json` names the app's signing key, and that has to sit at the root of the site.
- **The person picks the pot.** A bank message doesn't say whose money it was. Unclear directions, amounts and dates are left empty too.
- **Bad rows in the sheet are listed on screen, not skipped quietly.** They're left out of the totals until fixed.
- **Last sync wins** if the same entry is edited on two offline devices.

## Threat model (STRIDE)

| Threat | Example | What's done | What's left |
|---|---|---|---|
| Spoofing | Someone finds the script's address | 244-bit random keys; nothing is returned without one | A key is a password: whoever has it is in |
| Spoofing | A fake "bank" SMS | Nothing counts until a person picks a pot; the app only takes payment messages that name the bank or come from a listed number | A convincing fake can still be saved by mistake; "Match with bank" shows it |
| Tampering | Note or SMS starting with `=` | Stored as text, never as a formula | |
| Tampering | A connect link to someone else's sheet | Only Google script addresses; asks before switching | |
| Repudiation | "Who changed this?" | Google Sheets version history | |
| Information disclosure | The Android app sees every SMS that arrives | It checks and drops others without storing them; off until turned on; no amounts in notifications | The filter is only as good as its rules |
| Spoofing | A link with made-up messages after the # | Checked for shape and size, and they wait for a pot like any message | |
| Tampering | A fake update of the APK | Android refuses one signed with another key | The key must be kept safe |
| Information disclosure | Shared bank message in the page address | The service worker drops it before the request leaves | Before the first full load there's no worker yet |
| Information disclosure | Another page on the same `github.io` address reads the app's storage | Content security policy, no third-party scripts | Pages published by the same GitHub account share storage |
| Information disclosure | Lost phone | Phone lock; `changeKeys` cuts off every device | Data already on the phone stays there |
| Denial of service | Flooding the script | Google's own limits; unsent changes wait on the device | |
| Elevation of privilege | Script reaches other files | `@OnlyCurrentDoc` limits it to this one sheet | |

Google can read the sheet, as with any Google file.
