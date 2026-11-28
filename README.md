# Scrap Ledger

A VR wave shooter for Meta Quest 2, running in the headset's browser (WebXR + three.js).

You are trapped in a machine-run pit. Enemies pour out of the walls in waves. Each one drops a piece of scrap with a barcode. Between waves you collect the scrap, type its code into the terminal, feed it to the hopper for credits, and spend the credits on weapons for the next wave.

Watching over all of it is **THE LEDGER**, the machine that runs the pit.

## The Ledger (the adaptive AI)

- **Moods:** anger, amusement, curiosity and boredom. They rise with what happens and fade back over time. The giant eye's colour and the wall screen show its current mood.
- **Interests:** precision, carnage, speed, suffering and commerce. Each Ledger starts with random tastes. New, exciting things make it care more; things you repeat make it bored and care less. When an interest gets strong it tells you.
- **Adapts the waves:** it changes the next wave based on how you play. Accurate players get faster, smaller enemies. Shotgun users get flying drones. Rifle users get tougher husks. When it's bored it sends a brute. When it's curious, some enemies carry gold scrap worth 3x.
- **Mood sets the economy:** an amused Ledger pays more for scrap; an angry one pays less and raises shop prices.
- **Memory:** it remembers you between sessions (stored in the browser), including your best wave and where you died. It greets you accordingly and taunts you on the wave that killed you last time.

## Controls (Quest 2)

| Action | How |
|---|---|
| Shoot | Right trigger |
| Press terminal or shop buttons | Point at the button and pull the trigger |
| Grab scrap | Reach it with your hand (it glows brighter when in reach) and squeeze grip |
| Throw scrap | Swing and let go of grip. Loose scrap floats back up to hand height once it settles |
| Sell scrap | Type its code on the keypad and press ENT, then drop or throw it into the hopper. The hatch only opens for scrap whose barcode you have entered; anything else bounces off |
| Teleport | Push the thumbstick forward, aim, release |
| Turn | Flick the thumbstick left or right |

Your health, credits and wave are on your left wrist. Scrap still lying around when you start the next wave is lost, and the Ledger notices.

On a computer you can open the same page to check it: drag to look, click to shoot or press buttons, type codes on the keyboard, and click logged scrap to send it to the hopper.

## Running it

The Quest only allows VR on HTTPS pages. GitHub Pages works: **Settings → Pages → Deploy from a branch**, choose the branch and `/ (root)`, then open the Pages URL in the Quest Browser and press **ENTER VR**.

## Files

- `index.html`: page and three.js import map
- `src/main.js`: the game (arena, enemies, weapons, scrap, terminal, shop, controls)
- `src/ledger.js`: the Ledger's moods, interests, memory, wave planning and dialogue
- `src/art.js`: procedural textures, barcodes and in-world buttons
