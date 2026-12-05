# Scrap Ledger

A VR wave shooter for Meta Quest 2, running in the headset's browser (WebXR + three.js).

You are trapped in a machine-run pit. Enemies pour out of the walls in waves. Each one drops a piece of scrap with a barcode. Between waves you collect the scrap, drop it into the hopper's chute (a scanner reads the barcode on the way in) for credits, and spend the credits on weapons for the next wave.

Watching over all of it is **THE LEDGER**, the machine that runs the pit.

## The Ledger (the adaptive AI)

- **Moods:** anger, amusement, curiosity and boredom. They rise with what happens and fade back over time. The giant eye's colour and the wall screen show its current mood.
- **Interests:** precision, carnage, speed, suffering and commerce. Each Ledger starts with random tastes. New, exciting things make it care more; things you repeat make it bored and care less. When an interest gets strong it tells you.
- **Adapts the waves:** it changes the next wave based on how you play. Accurate players get faster, smaller enemies. Shotgun users get flying drones. Rifle users get tougher husks. When it's bored it sends a brute. When it's curious, some enemies carry gold scrap worth 3x.
- **Mood sets the economy:** an amused Ledger pays more for scrap; an angry one pays less and raises shop prices.
- **Wagers:** between waves it sometimes offers a dare based on what it's interested in (long-range kills, double kills, a fast clear, ending under 50 HP, logging scrap mid-wave). Win and it pays the stake; lose and it takes it. Stakes are modest: 15 credits plus 5 per wave (40 on wave 5).
- **Voice:** it speaks its lines out loud using the headset's built-in speech, pitched down. If the browser has no voices, it falls back to robotic chirps.
- **Memory:** it remembers you between sessions (stored in the browser), including your best wave and where you died. It greets you accordingly and taunts you on the wave that killed you last time.

## The story

The pit is the **Tithe Reclamation Works**, a debt-labour salvage facility beneath a dead city. Workers paid off what they owed by salvaging scrap, and the Ledger kept their books. When the surface went silent, the Ledger kept counting. With no creditor left, it took the debts for itself and began recovering "assets" from the workers. The husks are workers recast in the Foundry, and every barcode on the scrap is a dead worker's ID number. You are the newest unit.

The story is told through the zones themselves (the foreman's booth, the casting molds, the memorial wall of ID tags, propaganda posters and graffiti) and through **6 notebooks** left around the Works: the welcome notice on a crate in the north corridor, the foreman's two logs side by side on a slim shelf over the desk in his booth, a copy of the message scratched into the memorial plate (on a crate in front of it), Rook's notebook on an oil drum in the north-west corner of the Scrapyard, and a printout of the Ledger's own system log on a crate in the back corridor. Each has its own cover, and they glint every few seconds so you can spot them. Point at one and pull the trigger (or click it) to open its page in front of you: large dark text on clean paper, drawn at high resolution so it stays sharp in the headset. Longer notes run over more than one page; point at the page and pull the trigger (or click) to turn it, and do the same on the last page to close it. You can only read them between rounds; try during a wave and it tells you "There isn't any time to read (check between rounds)". Walk away, click the page or start the wave to put it down. The Ledger reacts the first time you read each, remembers which you've found between sessions, and the death screen shows how many you've found.

## The map

Three zones joined in a loop by corridors, so there's always more than one way round:

- **The Pit:** the hub, with the wave control console, hopper, shop and the Ledger's eye. Catwalk ring overhead, pistons, turning gears, hanging chains, crate stacks for cover, and lava channels in the floor.
- **The Foundry (north):** furnaces, a hanging crucible pouring molten metal, a conveyor belt, pillars, and a lava channel you cross on two bridges.
- **The Scrapyard (east):** scrap piles and crushed blocks for cover, a turning crane, flickering lamps and a flood pit.
- **Corridors:** north (Pit to Foundry), east (Pit to Scrapyard) and a back corridor (Foundry to Scrapyard), each with a blast door.

Enemies spawn from gates in every zone and find their way to you through the corridors. Walls and cover stop bullets and spitter shots.

**The Ledger rebuilds the place every wave**, depending on its mood:
- It can seal one blast door, forcing you and the enemies the long way round.
- Hydraulic barriers rise out of the Pit floor for cover (more when it's amused) or sink to leave you exposed (when it's angry).
- When it's angry, lava floods the Pit's channels, the Foundry pool and the Scrapyard pit. Standing in lava hurts.

Between waves the doors open and the lava drains so you can collect your scrap.

## Enemies

Every enemy is a detailed, rigged model (flesh, ribs, metal plating, bone claws, glowing eyes) that breathes, walks with a proper gait, turns its head to watch you and opens its jaw to attack. Each one is a single skinned mesh, so the detail costs very little on the Quest 2.


- **Crawler:** a low six-legged skitterer with a swaying, segmented whip tail. Fast and low. Most of them scurry to the nearest wall, run up it flush against the surface and follow it toward you (round the Pit, along room walls, down corridors). In corridors they keep climbing onto the **ceiling** and run along it upside down. Then they **pounce** off the wall or drop from the ceiling at you. Watch for their glowing eyes and spines up on the walls. They drop off at doorways and sealed blast doors.
  If a pounce lands on you it may **latch onto your face**: your view is blocked and it chews on you. Squeeze grip with either hand near your face and yank your hand away to rip it off; it flies off with your pull and lies stunned for a moment (shoot it). On a computer, tap E to pull it off.
- **Husk:** lurches toward you. Up close it raises its arms (your warning), then lunges with a heavy swipe you can step back from. Shooting it makes it stagger.
- **Drone:** circles you at a distance, dives in to attack, then pulls back. Wobbles when hit.
- **Brute:** roars, then charges in a straight line. If it misses and slams into a wall or cover it's stunned and takes double damage.
- **Spitter:** a knuckle-walking beast with a huge glowing sac on its back. Keeps its distance, backs away if you rush it and strafes while it spits glowing projectiles. Dodge them or shoot them out of the air.
- **Warden** (from wave 4): a tall armoured construct on digitigrade legs, with a shield generator on its back, a shield emitter on one forearm and an arc cannon on the other. It walks inside a cyan hex-grid energy bubble that bullets spark off harmlessly. Every few seconds it charges its cannon: a rising whine plays and the bubble flickers. Then the shield drops and it fires three bolts, and for about three seconds it's open. Hit it then; the glowing core in its chest takes double damage. Get too close and it shield-bashes you. The Ledger sends more of them when your aim is good.
- **Scavenger:** a tall, bird-legged scuttler with a lantern eye, long grabber arms and a basket on its back. Grabs loose scrap and runs for a gate. Kill it to get the scrap back.
- **The Auditor (boss, every 5 waves):** built to resist your favourite weapon. Shoot its glowing core for triple damage. It summons crawlers and fires volleys, and drops a pile of gold scrap.

## Work orders

From wave 3 on, the Ledger sometimes stops mid-wave and issues a work order: **vent the Foundry**. A klaxon sounds and the vent alarm starts: a wailing siren, red beacons spinning in the Pit, the corridors, the Foundry and the Scrapyard, and a red light pulsing wherever you are, all getting faster in the last 15 seconds and stopping when the order is settled. The Foundry door opens, and WAVE CONTROL and your watch show the order, how many valves are open and an 80-second countdown (red in the last 15 seconds). Three red relief valves are on the Foundry walls: **A** on the east wall by the side door, and **B** and **C** in the far corners behind the furnaces, across the lava bridges. Each one has a pressure gauge whose needle climbs as time runs out, a blinking lamp, and steam leaking from the gland.

Grab a wheel's rim and crank it anticlockwise. It ratchets, so let go and re-grab to keep turning, like a real valve. One and a half turns opens it: the lamp goes green and steam blasts out of the nozzle on top. Open all three in time and you live. That's the only reward. Run out of time and the Foundry explodes. A fireball fills the room, burning debris flies off the walls, a flash lights up the whole Works, and a wall of fire rolls out through the corridors at about 24 m/s. Whoever it reaches is engulfed in white-hot light and dies: instantly in the Foundry, about a second later in the Pit, a couple of seconds later out in the Scrapyard. Nobody outruns it, so it's game over and the timer is a hard deadline. The wave isn't over until the order is settled. In co-op anyone can turn any valve. On a computer, click a wheel to crank it a quarter turn.

## Shop

The REQUISITIONS console is a weapon rack: a card for each gun with a small model of it, its stats and one button (BUY with the price, EQUIP, or EQUIPPED; the equipped gun's card is lit gold). Below them sit REPAIR and the upgrades, with pips showing each upgrade's level. Buy the shotgun and rifle, repair your health, and buy upgrades that apply to every weapon: damage, fire rate (also speeds up reloads) and magazine size. Each has 3 levels.

## Controls (Quest 2)

| Action | How |
|---|---|
| Shoot | Right trigger |
| Drop the magazine | A |
| Reload a magazine | Squeeze grip on the pouch at your left hip to take a magazine, then push it up into the gun's magazine well |
| Rack the slide / charging handle | Grab the top rear of the pistol slide (or the rifle's charging handle) with your left hand and pull back. A green glow shows when your hand is close enough |
| Quick rack / pump | B: releases a locked slide, racks the pistol or rifle, or pumps the shotgun |
| Pump the shotgun | Grab the wooden fore-end with your left hand, pull back and push forward. Needed after every shot |
| Load the shotgun | Take a shell from your hip and push it into the loading port under the receiver, one at a time |
| Hold a gun two-handed | Grab the rifle's handguard or the shotgun's fore-end: steadier aim, less recoil |
| Press terminal or shop buttons | Point at the button and pull the trigger |
| Grab scrap | Reach it with your hand (it glows brighter when in reach) and squeeze grip |
| Throw scrap | Swing and let go of grip. Loose scrap floats back up to hand height once it settles |
| Sell scrap | Bring it to the hopper and drop or throw it in. The hatch slides open as scrap comes near, and a scanner in the chute reads the barcode as it falls through. |
| Holster / draw your gun | Move your right hand to your right hip and squeeze grip. While holstered your right hand is free to grab and throw, and the trigger presses buttons |
| Store scrap in your satchel | Hold scrap over your shoulder (behind your head) and let go. Holds 8 |
| Take scrap out of your satchel | Reach over your shoulder and squeeze grip: the most recent piece comes out |
| Walk | Left thumbstick, in the direction you're looking |
| Turn | Flick the right thumbstick left or right |
| Accept or decline a wager | ACCEPT / DECLINE on the wave control console |
| Open a relief valve (work order) | Grab the wheel's rim and crank anticlockwise; let go and re-grab to keep turning |

The two consoles in the Pit stand on bolted, hazard-striped plinths with vented columns, cable conduits and hooded control decks. WAVE CONTROL shows wave, health, credits and the last scanned barcode, and holds START WAVE and the Ledger's wagers; REQUISITIONS is the shop. The three guns: a heavy pistol with a ported slide, compensator, under-barrel light and glowing night sights; a riot pump shotgun with a vented heat shield, spare shells on a side saddle and a ghost-ring sight; and a battle rifle with a red-dot optic, ribbed handguard, angled foregrip and adjustable stock. Guns work like the real thing: a round sits in the chamber, so a full pistol is 10+1. Fire a magazine dry and the slide locks back. Spent brass and shells eject and bounce on the floor. Your hands are gloves that follow your grip and trigger fingers.

Your stats (health, credits, wave, ammo as magazine + chamber, and every barcode in your satchel, green once logged) are on a watch on your left wrist. Scrap in the satchel is safe: it isn't lost when the next wave starts and scavengers can't steal it. On a computer: click scrap to send it into the chute, shift-click to bag it, F feeds everything in the satchel to the hopper, H holsters. Scrap still lying around when you start the next wave is lost, and the Ledger notices. The arena turns redder and louder as the Ledger gets angrier, and a heartbeat plays when your health is low. Health regenerates: after 6 seconds without taking damage it climbs back about 3 HP per second, up to full, and the watch shows + REGEN while it does (in co-op too).

On a computer you can open the same page to check it: drag to look, click to shoot or press buttons, and click scrap to send it into the chute.

## Start menu and co-op

The game opens on a loading screen (it builds the arena and every enemy model up front, so there are no stutters when they first appear), then a menu floating in the Pit:

- **Play Solo**
- **Host Co-op:** opens a room and shows a 4-digit code. Start when everyone's in (up to 4 players).
- **Join Co-op:** type the host's code on the menu keypad.
- **How to Play:** the controls.

In co-op the host's game runs the world (waves, enemies, scrap, the Ledger, the map) and everyone else mirrors it. You see each other as avatars with coloured visors and name tags. Credits and the terminal are shared; everyone has their own gun, ammo, upgrades, holster, satchel and health. Enemies go after whoever is closest. If you go down you spectate until the wave ends; if everyone goes down it's game over. Players connect directly to each other over WebRTC using PeerJS (its free public server only introduces players), so some strict networks (some school or work Wi-Fi) may block connections.

## Running it

The Quest only allows VR on HTTPS pages. GitHub Pages works: **Settings → Pages → Deploy from a branch**, choose the branch and `/ (root)`, then open the Pages URL in the Quest Browser and press **ENTER VR**.

## Files

- `index.html`: page and three.js import map
- `src/main.js`: the game (weapons, scrap, terminal, shop, controls, menu, co-op)
- `src/net.js`: co-op connections (PeerJS)
- `src/enemies.js`: rigged enemy models and their animation
- `src/map.js`, `src/story.js`: the zones, collision, pathfinding, lore and props
- `src/ledger.js`: the Ledger's moods, interests, memory, wave planning and dialogue
- `audio/`: the Ledger's recorded voice clips, named as in the recording script (e.g. `clear_anger_2.mp3`; `.m4a` and `.wav` work too). A line with a recording plays it through a machine-voice effect (slower and lower, ring modulation, grit, a metallic comb echo and a room tail); lines without one use the browser's speech voice.
- `src/art.js`: procedural textures, barcodes and in-world buttons
