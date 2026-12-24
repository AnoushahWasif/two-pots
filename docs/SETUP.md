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

## 3. The phone

1. On the laptop: **Settings → Connect another device**.
2. Scan the code with the phone's camera, open it in **Chrome** and press **Connect**.
3. Chrome menu **⋮ → Add to Home screen → Install**.

## 4. Bank messages, captured automatically (optional)

A web page can't read SMS, so [MacroDroid](https://www.macrodroid.com/) forwards them. One macro is enough.

1. Install MacroDroid from the Play Store and add a macro.
2. **Trigger:** SMS Received. Add every number or name your bank's messages come from: money in and out, app transfers, and card payments.
3. **Action:** HTTP Request.
   - Method: `POST`
   - URL: `YOUR_EXEC_ADDRESS?key=YOUR_SMS_KEY&from=bank`
   - Content type: `text/plain`
   - Body: the **SMS message** magic text, picked from the `...` menu
   - Turn on following redirects if there's a setting for it.
4. Save it, and turn off battery optimisation for MacroDroid so Android doesn't stop it.

Use the **SMS key** here, not the app key. It can only add messages.

To check it, put some plain text in the body, run MacroDroid's **Test actions**, and press **Sync now** in the app. Then put the SMS message text back. With the real setting a test run has no message to send. "1 bank message needs a pot" should appear.

It only works for ordinary SMS, not RCS chat messages. Without MacroDroid you can still share a message to Two Pots from the Messages app, or paste it.

## If something goes wrong

| The app says | Do this |
|---|---|
| The sheet refused this device | The key is wrong or was changed. Copy it again. |
| Can't reach your sheet, or it didn't answer properly | Redo the deployment with **Who has access: Anyone**. |
| These rows can't be read | Fix those rows in the sheet, for example a word in an amount column. |

**Lost phone:** run `changeKeys` in Apps Script, then connect your devices and MacroDroid again.

**After changing Code.gs:** Deploy → **Manage deployments** → edit → **New version**. A new deployment would give a new address.
