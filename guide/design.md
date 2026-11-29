# Design: a game for a swipe feed

The player did not choose your game. It appeared under their thumb. They hold the phone upright in one hand, often
with the sound off, and the next game is one swipe away. Design for that person.

## The first ten seconds

- **Play starts at once.** No splash screen, no main menu, no "choose a mode", no story text. The first thing on
  screen is the game itself, already alive. At most one "tap to start" over the live scene.
- **Teach by doing.** Show the one gesture with a small animated hint on the play field (a hand that drags, an
  arrow that pulses) and remove it after the first correct input. Never a page of instructions.
- **The goal is visible.** A player who has never seen the game must be able to say what to do from one look:
  what is me, what is dangerous, what do I collect, where is the score.
- **Something good happens on the first input.** The first tap must move, break, score or launch something.

## Controls

- **One thumb.** One gesture for the whole game is ideal: tap, hold, drag, or swipe. Two at most.
- **Portrait.** Design for a 390 x 694 point screen first, then let it stretch to taller and wider phones.
- **The play field is the controller.** Prefer touching the game directly over on-screen buttons. If you need
  buttons or a stick, keep them in the lower part of the screen and under one quarter of its area.
- **Big targets.** Anything the player must touch is at least 48 points wide and high.
- **Keep the top right corner free** (64 x 64 points): the app puts its own button there. Keep text and buttons
  inside the safe area (notch at the top, home bar at the bottom).
- **Forgiving input.** Accept a drag that starts next to the object. Buffer a tap made a moment too early.
- A keyboard may also work (it helps on the web), but the game must be fully playable by touch alone.

## Rounds

- **Short.** A round lasts 30 to 90 seconds for a new player. A level in a level game: under two minutes.
- **Restart in one tap, under a second.** After a loss, show the score, the best score and one big button. No
  walking back, no long animation that cannot be skipped.
- **Reward where it is earned.** When the player finishes something (a boss, a level), the next step appears right
  there. Never make them walk back across an empty level.
- **A reason to play again.** Best score, next level, a new unlock, a daily challenge. Show how close they were:
  "12 more for a new best".

## Difficulty

- The first 20 seconds cannot be lost by a player who does the obvious thing.
- Then raise one thing at a time: speed, count, or a new element. Introduce each new element alone and safe
  before mixing it with the rest.
- A loss must be the player's fault and they must see why: show what hit them, pause a beat, then the result.
- Level games: every level must be solvable. Test each one, or generate levels backwards from a solved state.
  A level that can reach a dead end without telling the player is a bug.
- Do not rely on luck alone. Skill must change the result.

## Feel

Small games win on feel. Budget time for it.

- Every input gets an answer within one frame: a squash, a flash, a sound, a particle burst, a short vibration.
- Numbers pop where they are earned ("+10" at the coin, not only in the corner).
- Use easing on everything that moves in the interface. Nothing snaps except on purpose.
- A short screen shake and a pause of two or three frames on a strong hit.
- One clear art style: a small palette (4 to 6 colours and their shades), one outline rule, one font. Shapes
  drawn in code can look excellent when the palette and the motion are consistent.
- Sound: a few short effects (tap, score, fail, win) and optional music. The game must be fully readable with
  the sound off.

## Keep

- Save the best score and progress, so the game remembers the player when the feed shows it again.
- Report the score (`GOOF.game.reportScore`) when a round ends.

## Avoid

- Menus before play, long loading, sign-up, links out of the game.
- Tiny text. Body text at least 14 points, the score at least 24.
- Copies of existing games (name, characters, look). Mechanics and genres are free to reuse; identities are not.
- Ads on load, on a timer or during play (see `sdk`).
