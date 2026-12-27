# Setup

About 15 minutes. Use your **personal** Google account for all of it.

## 1. The sheet

1. Open [sheets.new](https://sheets.new) and name the sheet `Two Pots`.
2. **Extensions → Apps Script**. Delete what's there, paste all of [sheet/Code.gs](../sheet/Code.gs), and save.
3. Pick `setup` in the function list at the top and press **Run**. Google asks for permission. Because it's your own script it says the app isn't verified: choose **Advanced → Go to (project name)** and allow it. It can only reach this one sheet.
4. Go back to the sheet tab. A box shows your **app key** and **SMS key**. To see them again: **Two Pots → Show my keys** in the sheet's menu (reload the sheet if the menu isn't there).
5. In Apps Script: **Deploy → New deployment**, gear icon → **Web app**. Set **Execute as: Me** and **Who has access: Anyone**. Deploy, and copy the address ending in `/exec`.

"Anyone" means anyone can knock; without the app key they get nothing. Don't share either key.

## 2. The laptop

Open <https://anoushahwasif.github.io/two-pots/> in Chrome, paste the address and the **app key**, and connect. Then type the balance from your bank statement and split it.

## 3. The phones

Do this on each phone. All of them show the same data, and anyone connected can see and change **both** pots.

1. On the laptop: **Settings → Connect another device**.
2. Scan the code with the phone's camera, open it in **Chrome** and press **Connect**. The Android app uses this same connection, so Chrome has to stay installed.
3. On the phone, open the [latest release](https://github.com/AnoushahWasif/two-pots/releases/latest), download `two-pots.apk` and open it. Android asks to allow installs from Chrome: allow it for this one install.
4. Open **Two Pots**.

On Samsung, **Settings → Security and privacy → Auto Blocker** may have to be off while installing. Turn it back on afterwards.

An iPhone, or a phone without the APK, can use the web page: Chrome menu **⋮ → Add to Home screen → Install**.

## 4. Other banks (optional)

**Settings → Other banks**: type the name as it's written in the bank's messages, and what's in it now. All of that money counts as the first pot's.

If it asks you to update the sheet first, the script is from before this feature. On a laptop:

1. Press **Copy the new script** there.
2. In the sheet: **Extensions → Apps Script**. Select everything in `Code.gs`, paste over it and save.
3. **Deploy → Manage deployments → pencil → Version: New version → Deploy**. Not "New deployment": that makes a second address, and your phones would keep using the old one.
4. Press **Sync now** in the app.

The keys and the address stay the same, and so does everything already in the sheet.

## 5. Bank messages

Copy one message or many and press **Paste message**. It splits them up, reads who, how much and when, and asks what each payment was for. You tap the pot, or save them all together. Messages from before your opening balance are added to the history without changing today's balance.

### The version that reads messages by itself

`two-pots-sms.apk` in the same release shows a notification when BAHL texts about a payment. **Play Protect blocks it when it's installed from a download**, because scam apps ask for SMS too. It's there for people who build and install it themselves. Don't turn Play Protect off for it.

It asks whether to read BAHL messages on this phone. Say **yes only on the phone that gets the shared account's messages**, or someone's own bank messages end up in these pots. To change the choice later, long-press the app's icon and tap **Bank messages**.

It takes a message when it has an amount and mentions BAHL or AL Habib. If card payments come from a number whose messages don't say that, add the number under **Bank messages** (long-press the icon).

### Other ways in

Automation apps such as [MacroDroid](https://www.macrodroid.com/) can send messages straight to the sheet: `POST` the plain text to `YOUR_EXEC_ADDRESS?key=YOUR_SMS_KEY&from=bank`. Use the **SMS key**, which can only add messages.

## If something goes wrong

| The app says | Do this |
|---|---|
| The sheet refused this device | The key is wrong or was changed. Copy it again. |
| Can't reach your sheet, or it didn't answer properly | Redo the deployment with **Who has access: Anyone**. |
| These rows can't be read | Fix those rows in the sheet, for example a word in an amount column. |

**Lost phone:** run `changeKeys` in Apps Script, then connect your devices again.

**After changing Code.gs:** Deploy → **Manage deployments** → edit → **New version**. A new deployment would give a new address.
