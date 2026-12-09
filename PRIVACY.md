# Privacy Policy: Devotee Match Helper

_Last updated: 2026-12-09_

Devotee Match Helper is a browser extension that adds chat windows to devoteematch.com.
It is an independent project and is not affiliated with, endorsed by, or sponsored by devoteematch.com.

## What it is for
The extension improves the chat experience on devoteematch.com. It gives you a standard, familiar chat list and
standard chat windows, as an easier way to read and reply to your conversations than the site's own chat screen.
It changes how your existing conversations are displayed and does not add any new data collection.

## Short version
The extension does not collect, sell, share, or transmit your data to the developer or to any third party.
It has no servers, no analytics, no ads and no tracking.

## What the extension does with your data
The extension runs only on `devoteematch.com` and `www.devoteematch.com`, inside your already signed-in session.

- **Requests it makes:** only to devoteematch.com itself, and only to the same pages the website uses for your inbox:
  loading your conversations, marking a conversation as read, sending a message you typed, and loading the profile
  of a connected person (to show their name and "last online"). These requests carry your normal site session, exactly as
  if you had used the website. The extension reads the site's `csrftoken` and `myaccount` cookies for this (to authorise
  requests and to know your own username). It does not read or store your password.
- **Messages and names** are shown on the page and held in the page's memory. They are not sent anywhere else.

## What is stored in your browser
All storage is local to your browser, under the devoteematch.com site, and is never uploaded:

| Key | What | How long |
|---|---|---|
| `dmh_names` | Names of people you are connected with, so they need not be looked up again | Each name expires after 0–15 days; names of people who are no longer connected are removed |
| `dmh_chat_read` | A short hash of the newest message in each conversation, to remember what you have read | Until the site marks it read |
| `dmh_chats` (session storage) | Which chat windows are open | Until you close the tab |

You can remove this data by clearing site data for devoteematch.com. Uninstalling the extension does not by itself
clear a website's storage, so clear site data if you want it gone.

## Who you can message
The extension lets you send messages only to people you are connected with on the website. Other conversations
are shown by their member ID and are read-only. The website's own server remains the final authority on what is allowed.

## Permissions
The extension requests no browser API permissions. Its only access is the content script that runs on
devoteematch.com pages.

## Children
The extension is intended for adults and is not directed at children.

## Changes
If this policy changes, the date above will change and the new version will be published in this repository.

## Contact
Questions or concerns: open an issue at https://github.com/nipunpruthi/devotee-match/issues
