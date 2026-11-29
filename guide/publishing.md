# Publishing and review

## Games and versions

- `goof_create_game` makes a game in the `draft` state and returns its id (`d` + 14 hex characters) and, once,
  a server secret. The secret is only needed for checking purchases from your own server; tell the account owner
  to store it. An account can hold up to 20 games.
- Each `goof_upload_version` makes a new numbered version. A key can upload 60 times a day.
- `goof_preview_link` gives a test link for a version: valid 2 hours, no sign-in, works on a phone.

| Version state | Meaning |
| --- | --- |
| `uploaded` | Stored. Can be tested and submitted. |
| `in_review` | Submitted. Only one version of a game can be in review at a time. |
| `approved` | Passed review. |
| `live` | Played on GOOF. |
| `rejected` | Did not pass. The reason is in `review_note`; fix it and upload a new version. |

A game is `draft`, `in_review`, `live`, `rejected` or `suspended`.

## Before submitting

1. The person you work for has played the test link on a phone.
2. `checklist` is done.
3. The game has a name, a description and a category (`goof_update_game`).
4. The content declaration is made: the account owner confirms that they own or have licensed everything in the
   game and that it follows the policies. Ask them in plain words, and only after a clear yes call
   `goof_update_game` with `declare_content_rights: true`. Never set it on your own.

## Review

A person reviews every game and every new version before it goes live. They check that it loads, plays on a phone,
follows the ad rules and the policies. Rejected for:

- It does not load, shows a blank screen or crashes.
- It cannot be played on a phone in the chosen orientation.
- An ad on load, on a timer or during play; a reward button that does not say what the player gets; a reward not
  given; a game that stops when no ad is available.
- Content the developer has no rights to; a copy of another game's name, characters or look.
- Links or prompts that send players to other stores or payment pages.
- Content against the policies: https://developer.goof.gg/docs/policies

## After it is live

`goof_analytics` shows players, sessions, play time, retention and reactions for 7, 28 or 90 days. Earnings, ad
units and products are on developer.goof.gg.
