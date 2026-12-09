# Chrome Web Store listing: Devotee Match Helper

Copy these into the Developer Dashboard.

## Name
Devotee Match Helper

## Summary (max 132 characters; this is the manifest description)
Chat windows for devoteematch.com. Message the people you are connected with; everyone else is read-only.

## Category
Social & Communication

## Language
English

## Detailed description
Devotee Match Helper adds small, Facebook-style chat windows to devoteematch.com, so you can keep your
conversations open while you browse the site.

WHAT YOU GET
• A 💬 button with an unread badge and a searchable list of your conversations
• Chat windows docked at the bottom of the page (up to three at once), which you can minimise or close
• A "Last online" line for people you are connected with
• A ✉ Message button on a connected member's profile that opens your existing chat

CONNECTED PEOPLE ONLY
You can send messages only to people you are connected with. Everyone else appears by member ID, their chat is
read-only, and the message box is disabled. Names are shown only for connected people.

PRIVATE BY DESIGN
No servers, no analytics, no ads. The extension talks only to devoteematch.com, using your own signed-in session,
and stores a few small items locally in your browser. See the privacy policy for details.

You need to be signed in to your own devoteematch.com account. This is an independent extension and is not
affiliated with, endorsed by, or sponsored by devoteematch.com.

## Single purpose
Show chat windows for the user's devoteematch.com conversations and allow messaging only with connected members.

## Permission justification
- No `permissions` are requested.
- Host access (content script on `https://devoteematch.com/*` and `https://www.devoteematch.com/*`): needed to draw the chat
  windows on that site and to call the site's own inbox endpoints with the user's existing session. It runs nowhere else.
- Remote code: none. All code is in the package.

## Privacy practices tab (suggested answers; confirm against the dashboard's wording)
- Data collected/transmitted to the developer or third parties: none.
- Handled locally on the user's device: names of connected members and read markers (in the site's local storage).
- Certify: data is not sold, not used for unrelated purposes, not used for creditworthiness or lending.
- Privacy policy URL: https://github.com/nipunpruthi/devotee-match/blob/main/PRIVACY.md

## Assets
- Store icon 128x128: `icons/icon128.png`
- Screenshots (required, 1280x800 or 640x400, at least 1): take real ones of the chat list and a chat window, with
  names and messages blurred or using a test account. Not generated here.
- Optional small promo tile 440x280.

## Before submitting
- Keep the "not affiliated" sentence; do not use the site's logo or call this "official".
- Zip only: `manifest.json`, `content.js`, `icons/` (not `.git`, `docs`, or these `.md` files).
