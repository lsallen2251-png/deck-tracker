# Deck Tracker

Show it your deck, tell it your shuffles, and it tells you where each card probably is, with a 90% range.

Everything runs on your own computer. No internet, no account, no API, no cost.

## Start it

You need Node.js (already installed on this Mac). In Terminal:

```bash
cd ~/Desktop/CLAUDE/"Deck of Cards"
node server.js
```

Then open **http://localhost:5173** in Chrome or Safari. The page and the server both work with Wi-Fi turned off.

## Using your iPhone as the camera

The app runs on the Mac and uses your iPhone's camera through Apple's Continuity Camera. It doesn't need internet: the phone and Mac talk to each other directly.

1. Make sure the iPhone is signed in to the same Apple ID as the Mac, with Wi-Fi and Bluetooth switched **on** (they can be on with no network joined). On the iPhone: Settings → General → AirPlay & Continuity → Continuity Camera is on.
2. Put the iPhone near the Mac, locked, with its back camera facing where you'll hold the cards. A stand or a propped-up position works well; landscape or portrait both work.
3. In Deck Tracker, start teaching or scanning. The first time, the app switches to the iPhone camera by itself. After that it remembers the camera you last picked in the camera list next to *Auto-capture*.
4. Hold each card about 20–30 cm from the phone so it fills the box on screen.

If the iPhone doesn't appear in the list, unlock it, lock it again, and reopen the scanner. On the Mac, Safari or Chrome must be allowed to use the camera.

## How to use it

1. **Teach (once per deck).** The app asks for each card by name. Hold it face-up inside the box with the corner index at the top left. It takes the picture by itself when the card is steady, and beeps. If your deck is in new deck order, just flip through it.
2. **Starting order.** Either scan it (take the top card, show it, put it on the bottom, repeat 52 times), tap *Use new deck order*, or type it in (`AS 2S 3S …`). Position 1 is the top card with the deck face down.
3. **Shuffles.** Add each shuffle in order: riffle, overhand, cut, or perfect weave (faro). If you know details, set them: how many cards were in the top half, how many you cut, and how sure you are.
4. **Results.**
   - **By card**: each card's most likely spot, its 90% range, and a small chart of where it could be.
   - **By position**: for each spot in the deck, the three most likely cards.
   - **Heatmap**: the whole deck at once.
   - **Check it**: scan the shuffled deck, and the app shows how many cards really landed inside their range. About 47 of 52 means the ranges are accurate.

## How it works

- **Card reading** (`vision.js`): when you teach it, it saves a small fingerprint of each of your cards: the corner index, a low-resolution picture of the whole card, and how red the ink is. When scanning, it compares each card you show with those fingerprints. Then it picks the best match for all 52 together so that no card is used twice. Cards it isn't sure about turn orange, and you can tap one to fix it. It learns from your corrections.
- **Shuffle maths** (`engine.js`): it tracks 10,000 possible versions of the deck. Each shuffle you log is applied to every version, each time with random details drawn from how real shuffles behave. For riffles it uses the standard Gilbert–Shannon–Reeds model. Counting where each card ends up across the 10,000 versions gives its chances for each position.

## Good to know

- The camera reads cards. It does **not** watch your hands while you shuffle. You log each shuffle with the buttons. No camera can follow individual cards falling during a riffle.
- Positions blur fast. After 1 riffle most cards are narrowed down to a small section of the deck. After about 3 good riffles each card's range covers almost the whole deck. That is real randomness, not a bug.
- Card fingerprints are stored in this browser only. If you clear site data or use a different browser, teach it again.

## Tests

```bash
node test/engine.test.js
```
