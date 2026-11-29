# Checklist before you submit

`goof_check_game` checks the lines marked (auto). The others need a person, or you, playing the test link on a phone.

## Loads

- (auto) `index.html` is at the top; sizes are inside the limits.
- (auto) Has the viewport tag.
- (auto) Loads nothing from another site except the GOOF SDK; no paths from the domain root; every file it
  refers to is in the upload.
- First playable frame within 2 seconds on mobile data.
- No error in the browser console during a full round.
- Still runs when the SDK script is blocked.

## Plays

- Play starts at once: no menu, no splash, at most one tap to start.
- Fully playable with one thumb in portrait, by touch alone.
- A new player understands the goal without reading.
- Cannot lose in the first 20 seconds by doing the obvious thing.
- A round lasts 30 to 90 seconds for a new player; restart is one tap.
- Every level can be finished; no dead end without a message and a retry.
- Top right corner (64 x 64 points) is free; nothing is under the notch or the home bar.
- Works on a small phone (360 x 640) and on a tablet; survives rotation and resize.
- Holds 60 frames per second on a mid-range phone.

## Behaves

- (auto) Calls `GOOF.game.gameReady()`.
- (auto) Pauses on `GOOF.game.onHide` and resumes on `onShow`: loop and sound both stop.
- (auto) No `alert`, `confirm` or `prompt`.
- Sound starts only after the first touch; the game is readable with the sound off.
- (auto) Progress and best score are saved with `GOOF.game.setStorage` and survive a reload.
- Score reported with `GOOF.game.reportScore` at the end of a round.

## Ads and purchases (if any)

- No ad on load, on a timer or during play.
- Each rewarded button says it shows an ad and what the reward is.
- Reward given only when the ad was watched to the end, and always then.
- The game is fully playable when no ad is available.
- Purchases only through `GOOF.game.requestPayment`; every paid item is granted, then consumed.

## Content

- Everything in the game (code, art, sound, fonts, names) is yours or licensed for this use.
- Not a copy of another game's name, characters or look.
- No hate, harassment, sexual content or real violence; no collecting of personal data; no links out to other
  stores or payment pages.
- Name, description and category are filled in; a cover picture (portrait 3:4, at least 390 wide) is uploaded
  on developer.goof.gg or with `goof_upload_cover`.
