# Making a game for GOOF

GOOF is a phone app where people swipe through a feed of small games, the way they swipe through short videos.
A game has about three seconds to be understood and ten to be fun. This guide tells you how to build a game that
works there, and how to publish it with the tools of this server.

## The work, in order

1. Read `design` and `technical` (and `sdk` if the game saves progress, shows ads or sells items).
2. Write the game. Start from `template` if you have nothing yet: it is a complete, working page.
3. Run `goof_check_game` on your files and fix every error. Read the warnings.
4. `goof_create_game` once per game (name, description, category, orientation). Keep the game id.
5. `goof_upload_version` with the files. It runs the same checks, stores the build and gives a test link
   that works for 2 hours on any phone or browser. Give that link to the person you work for and ask them to play.
6. Fix what they report and upload again. Each upload is a new version.
7. When they are happy: ask them to confirm that they own the rights to everything in the game, then
   `goof_update_game` with `declare_content_rights: true`, then `goof_submit_for_review`.
8. A person at GOOF reviews every version. `goof_game_status` shows the state and, if rejected, the reason.

## Guide topics

| Topic | What it covers |
| --- | --- |
| `design` | What makes a game work in a swipe feed: first seconds, controls, round length, feedback, difficulty |
| `technical` | Page rules: files, sizes, screen, input, sound, performance, what the apps block |
| `sdk` | The GOOF SDK: ready signal, pause and resume, storage, scores, ads, purchases |
| `template` | A complete small game page that follows every rule; copy it and replace the game |
| `checklist` | The list a reviewer goes through; run it yourself before submitting |
| `publishing` | Versions, states, limits, review, what gets a game rejected |

## What you need

A developer API key (`gk_...`). The account owner makes it on https://developer.goof.gg, signed in, under
Account > API keys. Keys are available once the account's business verification is approved. The guide and
`goof_check_game` work without a key.

A key can create games, edit their information, upload versions, get test links, submit for review and read
analytics. It cannot delete a game, create ad units or products, see earnings or change the account: those are done
on developer.goof.gg.
