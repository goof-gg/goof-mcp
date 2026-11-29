# The GOOF SDK

One script, no dependency. Put it in `<head>` before your own script:

```html
<script src="https://developer.goof.gg/sdk/v1/goof.js"></script>
```

Outside the GOOF apps (a file, localhost, a test link, or `?goof_mock=1`) the SDK runs a built-in test host:
ads show a "Test ad" with a countdown, payments show a test sheet, storage uses the browser. So the same build
runs everywhere.

Guard against the script not loading, so the game never dies on it:

```js
const G = (window.GOOF && window.GOOF.game) || null;
```

## Minimum every game needs

```js
// 1. Tell the app the first screen can be played (hides the app's loading screen).
GOOF.game.setLoadingProgress(0.5);     // optional, 0..1 while loading
GOOF.game.gameReady();

// 2. Pause and resume in one place. Fires on swipe away, app switch, and around every ad or payment.
GOOF.game.onHide(() => { running = false; audioCtx && audioCtx.suspend(); });
GOOF.game.onShow(() => { running = true;  audioCtx && audioCtx.resume(); last = performance.now(); });

// 3. Keep progress.
const best = (await GOOF.game.getStorage('best')) || 0;
await GOOF.game.setStorage('best', score);

// 4. Report the score at the end of a round.
GOOF.game.reportScore(score);
```

## All calls

| Call | Result |
| --- | --- |
| `GOOF.game.init({gameId?, mock?})` | `{host, sdk, gameId, can:{rewarded, interstitial, pay, share, vibrate}}`. Optional: every other call waits for it. |
| `GOOF.game.gameReady()`, `setLoadingProgress(0..1)` | loading signals |
| `GOOF.game.onHide(cb)` / `onShow(cb)` / `offHide` / `offShow` | pause and resume |
| `getStorage(key)` / `setStorage(key, value)` / `removeStorage(key)` | Promises; saved by the app |
| `reportScore(n)`, `logEvent(name, params)` | score and your own events |
| `login()` | `{code, anonymousId}`: a stable anonymous id for this player in your game |
| `getSystemInfoSync()` | `{platform, language, screenWidth, screenHeight, pixelRatio, safeArea, SDKVersion, host}` |
| `vibrateShort()`, `vibrateLong()`, `shareAppMessage({title})` | |
| `GOOF.ads.showRewarded({adUnitId})` | `{rewarded, error?}`, never rejects |
| `GOOF.ads.showInterstitial({adUnitId})` | `{shown, error?}`, never rejects |
| `GOOF.game.getProducts()` | `[{sku, name, price_cents, type, priceLabel}]` |
| `GOOF.game.requestPayment({sku})` | `{orderId, sku, state}`; grant the item, then `consumePurchase({orderId})` |

All `GOOF.game.*` calls above are methods of `GOOF.game`.

## Ads

Ads are optional. A game with no ads is fine. Ad unit ids (`au_` + 12 hex characters) are created by the account
owner on developer.goof.gg, in the game's Monetization tab; an API key cannot create them. Until you have a real
id, leave ads out, or keep the id in one constant so it is easy to fill in.

```js
// Rewarded: only after the player pressed a button that says what they get.
reviveButton.onclick = async () => {
  const { rewarded } = await GOOF.ads.showRewarded({ adUnitId: AD_REVIVE });
  if (rewarded) revive();           // watched to the end
  else showToast('No ad right now'); // closed early or no ad: no reward, game goes on
};

// Interstitial: only at a natural break (after game over, between levels).
await GOOF.ads.showInterstitial({ adUnitId: AD_BREAK });
startNextLevel();
```

Rules, checked in review:

- Never an ad on load, on a timer or during play.
- A rewarded button says that it shows an ad and what the reward is ("Watch an ad: +1 life").
- Give the reward only when `rewarded` is true, and always give it then.
- The game works the same when no ad is available. Never block progress on an ad.
- The SDK calls `onHide` before an ad and `onShow` after: your pause code handles it.

## Purchases

Products (skus) are created on developer.goof.gg. Sell only through `GOOF.game.requestPayment`.

```js
try {
  const order = await GOOF.game.requestPayment({ sku: 'coins_100' }); // rejects with code 60002 on cancel
  addCoins(100);
  await GOOF.game.consumePurchase({ orderId: order.orderId });
} catch (e) { /* cancelled or failed: grant nothing */ }
```

## Error codes

11001 bad adUnitId, 11004 interstitial too soon, 20001 ad unit unknown, 20002 unit of another game, 20003 unit
paused, 30001 closed before the end, 30002 no ad, 40001 not supported on this host, 40002 an ad is already showing,
50000 system error, 60001 unknown product, 60002 payment cancelled, 60003 payment failed.

Full reference: https://developer.goof.gg/docs/api
