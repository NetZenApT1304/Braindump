# Scrap Ledger

A VR wave shooter for Meta Quest 2, running in the headset's browser (WebXR + three.js).

You are trapped in a machine-run pit. Enemies pour out of the walls in waves. Each one drops a piece of scrap with a barcode. Between waves you collect the scrap, type its code into the terminal, feed it to the hopper for credits, and spend the credits on weapons for the next wave.

Watching over all of it is **THE LEDGER**, the machine that runs the pit.

## The Ledger (the adaptive AI)

- **Moods:** anger, amusement, curiosity and boredom. They rise with what happens and fade back over time. The giant eye's colour and the wall screen show its current mood.
- **Interests:** precision, carnage, speed, suffering and commerce. Each Ledger starts with random tastes. New, exciting things make it care more; things you repeat make it bored and care less. When an interest gets strong it tells you.
- **Adapts the waves:** it changes the next wave based on how you play. Accurate players get faster, smaller enemies. Shotgun users get flying drones. Rifle users get tougher husks. When it's bored it sends a brute. When it's curious, some enemies carry gold scrap worth 3x.
- **Mood sets the economy:** an amused Ledger pays more for scrap; an angry one pays less and raises shop prices.
- **Wagers:** between waves it sometimes offers a dare based on what it's interested in (long-range kills, double kills, a fast clear, ending under 50 HP, logging scrap mid-wave). Win and it pays the stake; lose and it takes it.
- **Voice:** it speaks its lines out loud using the headset's built-in speech, pitched down. If the browser has no voices, it falls back to robotic chirps.
- **Memory:** it remembers you between sessions (stored in the browser), including your best wave and where you died. It greets you accordingly and taunts you on the wave that killed you last time.

## Enemies

- **Crawler, husk, drone, brute:** close in and attack.
- **Spitter:** stops at range and spits glowing projectiles. Dodge them or shoot them out of the air.
- **Scavenger:** grabs loose scrap and runs for a gate. Kill it to get the scrap back.
- **The Auditor (boss, every 5 waves):** built to resist your favourite weapon. Shoot its glowing core for triple damage. It summons crawlers and fires volleys, and drops a pile of gold scrap.

## Shop

Buy the shotgun and rifle, repair your health, and buy upgrades that apply to every weapon: damage, fire rate (also speeds up reloads) and magazine size. Each has 3 levels.

## Controls (Quest 2)

| Action | How |
|---|---|
| Shoot | Right trigger. Your ammo count is on top of the gun |
| Reload | Press A, or point the gun at the floor for a moment |
| Press terminal or shop buttons | Point at the button and pull the trigger |
| Grab scrap | Reach it with your hand (it glows brighter when in reach) and squeeze grip |
| Throw scrap | Swing and let go of grip. Loose scrap floats back up to hand height once it settles |
| Sell scrap | Type its code on the keypad and press ENT, then drop or throw it into the hopper. The hatch only opens for scrap whose barcode you have entered; anything else bounces off |
| Walk | Left thumbstick, in the direction you're looking |
| Turn | Flick the right thumbstick left or right |
| Accept or decline a wager | ACCEPT / DECLINE on the keypad terminal |

Your health, credits and wave are on your left wrist. Scrap still lying around when you start the next wave is lost, and the Ledger notices. The arena turns redder and louder as the Ledger gets angrier, and a heartbeat plays when your health is low.

On a computer you can open the same page to check it: drag to look, click to shoot or press buttons, type codes on the keyboard, and click logged scrap to send it to the hopper.

## Running it

The Quest only allows VR on HTTPS pages. GitHub Pages works: **Settings → Pages → Deploy from a branch**, choose the branch and `/ (root)`, then open the Pages URL in the Quest Browser and press **ENTER VR**.

## Files

- `index.html`: page and three.js import map
- `src/main.js`: the game (arena, enemies, weapons, scrap, terminal, shop, controls)
- `src/ledger.js`: the Ledger's moods, interests, memory, wave planning and dialogue
- `src/art.js`: procedural textures, barcodes and in-world buttons
