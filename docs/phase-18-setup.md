# Phase 18: review of the remaining code

Read in the code, no browser run: Inbox, the live-data hook (`useLive`), reply and assign actions, sign-in and route guard, top bar, admin tabs, CSV reader and the `import_m3` database function.

## Fixed
| Screen | Problem | Fix |
|---|---|---|
| Inbox thread | Switching conversation showed the previous customer's messages under the new name until the new thread loaded. A slow earlier load could also overwrite a newer one. | Thread data is cleared on switch and only the newest load is kept. |
| Inbox reply | "Use template" copied the raw text with `{{1}}` markers into the free-text box, so a customer could get the markers. | It now fills in the values typed in the template panel, and stays off until all values are filled. |
| Inbox window text | "Reply window open, X h left" only refreshed when a message arrived, so it could say open after the 24 h window had closed. | The page refreshes every minute. The server still enforces the window. |
| Admin → M3 sync | A repeated account or invoice number inside one file made the whole import fail with a database message about a row affected twice. | "Check files" now names the row: "account X appears more than once". |

## Read and left as is
- An import with a blank phone column clears the phone of existing customers (the database sets phone from the file). Keep the column filled.
- The CSV reader treats a stray `"` in the middle of an unquoted cell as the start of a quoted cell. Rare.
- A sign-in profile fetch that fails shows "Waiting for approval", which is safe but not the true reason.
- Credit notes (negative totals) are refused by both the screen and the database.
- Sign-in, route guard, top bar, admin tabs: no defects found.

## Not checked
- No screen was opened in a browser, so none of these fixes was seen running.
- `tsc -b` and `vite build` pass.

## Manual check for you (about 5 minutes)
1. Open the Inbox and click between two conversations. The old messages must not flash under the new name.
2. Pick a template with values, leave one blank: **Use template** must stay grey. Fill all: the text appears with your values.
3. Admin → M3 sync: import a customers file with the same account on two rows and press **Check files**. A row-numbered message must appear.
