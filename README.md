# BLACKMARK

A co-op top-down roguelite for the browser. Build a character, pick a blade or a gun, and walk into a dungeon that was generated for you this morning. Up to four players, ball avatars with your own uploaded face, three floors of connected rooms and corridors, and a very large yellow sphere that will not stop smiling.

## The loop

Soul Knight's shape, on a floor you can walk around:

1. **A floor is a map.** Seven or eight rooms joined by corridors, generated fresh, three or four thousand pixels across. You can see the whole layout on the minimap from the moment you arrive — which room is a Shop, which is the Vault, where the boss is sitting — so routing is a decision rather than a guess.
2. **Walking into a fight starts it.** Step properly inside an uncleared combat room and its doors slam shut behind you. Kill everything and they open for good; a room you have cleared stays cleared, so backtracking for the chest you left is free.
3. **The boss holds the stairs.** Put VERITY down and the way to the next floor opens in its room. Three floors, then the run is over.

An arrow at the edge of the screen points at whatever you have not done yet — the boss while it lives, the stairs once it doesn't — so nobody stands still reading a map.

Die and the run resets — protocols, weapons, credits, curses, all of it. **Marks** are the exception: they are paid for every room you clear, win or lose, and they buy permanent unlocks in the armoury.

### The parry

**Space**, or right mouse. A short window in front of you that catches what is coming at it.

- **Perfect** — the first 110ms. The shot goes back the way it came, 2.2× harder and now yours, aimed at whatever is nearest. You get a third of a second of invulnerability and the cooldown is refunded, so a clean read costs nothing at all. An enemy that walks into it is thrown 520px and stunned for a second.
- **Late** — the back half of the window. The shot is eaten and you take nothing, but nothing comes back and you pay the full cooldown. You lived; that is all.
- **Missed** — nothing to catch. A third of a second of recovery and a one-second cooldown, which against an enemy that two-shots you is usually the hit.

Reflected rounds become player bullets with player crit rules, so a parried volley can kill the thing that fired it. That is the whole fantasy, and it is why enemies telegraph: every shooter plants itself and draws an aim line before firing, and every charger flashes before it commits. The tell is the invitation.

### Shield, then health

Straight from Soul Knight's armour rule: **shield soaks damage first and regenerates** after 4.5 quiet seconds. **Health does not come back on its own** — med kits, a Warden's Mend, a Rest room and Vitals protocols are the only ways.

### Down, not dead

At zero health you're **downed**, not out. A teammate stands next to you for three seconds and you're back at 45%. Bleed out for 28 seconds with nobody coming and you're out of the run. Everyone down at once ends it.

## The rooms

Every room announces itself on the minimap by colour and icon before you walk to it, and the furniture inside says the same thing again from the doorway. You cannot visit all of them — a floor holds seven or eight of a possible eleven — so the routing is the decision: not what you find, but what you walk past to find it.

| room | colour | what is in it |
|---|---|---|
| **Contested** | pale | Enemies. Clear it to move on. |
| **Elite** | red | One of them is six times the size. It always drops loot. |
| **Treasure** | gold | A chest, no fight. Take it and go. |
| **Supply** | jade | Six stalls: a gun, a blade, a protocol cache, a med kit, a plate, a vault key. |
| **Forge** | ember | Temper the weapon you are carrying (+18% damage), or hammer an affix into it. Costs a forge token or 260 credits. |
| **Curse** | violet | Two sigils. Each trades something permanent and bad for something permanent and good. Taken per player, not per squad. |
| **Rest** | cyan | Full health and shield, and your perks come free to move. |
| **Challenge** | yellow | One rule — untouched, on a clock, steel only, one health, or no dashing. Meet it for a large payout. |
| **Ambush** | dark red | It says TREASURE on the way in. It is not, until you survive it — then it pays like a vault. |
| **Vault** | blue | Locked. Needs a key found elsewhere on the floor. Best loot in the game. |

A Vault's chests stay shut without a key, and the game says so rather than saying nothing. Keys come from Supply stalls and high-tier drops.

## Building a character

There are no preset agents. You build a runner and the build is the game: a class, five attributes, four perks and a look. Three ideas hold it up.

**Attributes are scarce and capped per class.** You get 8 points at level 1 and 2 per level after. More importantly, every class caps every attribute differently — a GRUNT tops out at 6 TEMPO no matter how many levels you pour in, and a REAVER will never get past 5 GUARD. You cannot make the same character twice by accident, and you cannot fix a class's weakness by grinding. That scarcity is what turns a stat screen into a decision. It is the same reason NBA 2K's MyPlayer builder caps attributes against each other instead of handing out a flat pool.

**Perks are gated on attributes.** Every perk shows what it needs, and the ones you cannot afford are greyed out with the requirement lit up in red. Pick the perk you want first, then work backwards to the points — that inversion is what makes allocation a plan instead of five sliders and a shrug. 2K26 did the same thing with "Build via Badges".

**Weapons scale off different attributes.** Heavy melee rides POWER on a steeper curve; fast blades and most guns ride FINESSE. Two runs carrying the same katana feel different depending on where the points went. Dead Cells does this with Brutality/Tactics/Survival and it is why the same weapon can be a different weapon.

### The attributes

| | what it does |
|---|---|
| **POWER** | +3% damage, and +4.5% on melee with a wind-up |
| **FINESSE** | +2.5% attack speed, +0.9% crit, faster reloads |
| **VITALITY** | +9 max health |
| **GUARD** | +7 max shield, and it regenerates faster |
| **TEMPO** | +1.6% move speed, shorter cooldowns and dashes |

### The classes

| | caps | Ability (Q) | Ultimate (F) |
|---|---|---|---|
| **GRUNT** · free | VIT/GRD 20, TMP 6 | **Bulwark** — plant a shield that blocks fire from the front | **Hold the Line** — 8s unmovable, 60% less damage |
| **SWIFT** · free | TMP 20, FIN 18 | **Blink** — dash through anything, untouchable while moving | **Afterimage** — 7s: every dash leaves a copy that fires with you |
| **HEAVY** · 30 mk | POW 20 | **Quake** — slam the floor, knock back and stagger | **Overkill** — 8s: every hit explodes |
| **SCOUT** · 35 mk | FIN 20 | **Mark** — tag every enemy, tagged take +30% | **Killing Floor** — three sweeping energy lines |
| **WARDEN** · 45 mk | GRD 20 | **Mend** — heal yourself and every ally nearby | **Second Watch** — pick up every downed ally at half health |
| **REAVER** · 60 mk | POW 20, TMP 18, **GRD 5** | **Rush** — dash forward and cut everything you pass through | **Red Harvest** — 9s: kills heal you and reset your dash |

### Your character is a file

No accounts and no database. **Save character to file** writes a `.blackmark.json` you keep; **Load character** reads it back, on any machine. Marks and unlocks stay with the browser that earned them; the character itself travels with you.

Because the file is on your disk it is editable with a text editor, so the server treats every imported build as hostile input and **re-validates all of it**: the class must be unlocked, every attribute is clamped to its class cap, an over-spent sheet is trimmed from the highest attribute down until it fits the budget, and any perk whose requirement is no longer met is dropped. Nothing is rejected outright — a mangled save gets repaired and the game tells you in plain words what it had to change, because punishing someone for a bad copy-paste helps nobody.

## Weapons

Seventeen, in two families, one primary slot. You take a gun or you take a blade.

**Guns** — Classic, Hornet (three-round burst), Spectre, Sheriff, Judge, Vandal, Recurve (draw to full, punches through three), Odin, Operator. Real magazines, reloads, spread and fire modes.

**Blades** — Short Blade, Katana (each cut in a chain hits harder), Twin Fangs (fastest, doubles from behind), Spear (thrusts through everything in the line), Scythe (wide sweep, lifesteal), Greataxe (cuts the whole arc at once), Warhammer (no combo, a shockwave and a stagger), Chain Whip (longest reach, and shields do not stop it).

### How melee works

One swing is **wind-up → active → recovery**, with a combo window hanging off the end of the active frames. That shape is what every melee system worth copying has in common: the wind-up is the telegraph, the active frames are the promise, and the recovery is the price you pay for missing. All three are drawn differently — a thin outline, a bright filled sweep, a fading ghost — so a fight can be read instead of guessed at.

Each target can only be caught once per swing, so a slow weapon does not shred something just by overlapping it for longer. A swing **lunges** you forward, further on the last hit of a combo, so a blade user is not permanently one step short of the thing they are trying to hit.

The balance answer to "why would I ever walk into a bullet hell" is that a blade pays you for it: **+18% max health**, a **20% shorter dash cooldown**, and no ammo to run out of.

## Room drops

| | rarity | |
|---|---|---|
| Field Kit / Plate / Credits | common | heals 40 / restores shield / spending money |
| Weapon | rare | swap your primary; the old one stays on the floor |
| Protocol / Vault Key / Stat Shard | epic | a run upgrade now / opens one vault / +1 to an attribute for the rest of the run |
| Forge Token | legendary | one free upgrade at any forge |

A Stat Shard still respects your class cap. If the attribute is already maxed it converts to credits and says so, rather than silently doing nothing.

## The armoury — what carries over

A roguelike keeps nothing between attempts. A roguelite is defined by keeping *something*, and that something here is **marks**: 2 per room cleared, 10 per boss killed, 25 for finishing a run. They are paid out whether you win or die, because a failed run that banks nothing makes the early attempts feel wasted.

| | cost | effect |
|---|---|---|
| Recruit HEAVY / SCOUT / WARDEN / REAVER | 30 / 35 / 45 / 60 | Unlock the class. GRUNT and SWIFT are free. |
| Reinforced Plating | 12 / 22 / 36 | +12 max shield per level |
| Field Rations | 12 / 22 / 36 | +12 max health per level |
| Requisition | 10 / 18 / 28 | +70 starting credits per level |
| Armoury Access | 45 | Start with a tier-1 weapon of your family |
| Contingency | 60 | Start with one protocol already online |
| Deep Wiring | 55 / 90 | +1 perk slot per level |
| Training Regimen | 40 / 70 / 110 | +2 build points per level, on every character |

Progress is kept server-side in `data/profiles.json`, keyed to a profile id your browser generates and stores. There are no accounts — that id is all it takes, which is spoofable and completely fine for a co-op PvE game where the only person you could cheat is yourself. On Render's free tier the disk is ephemeral, so attach a persistent disk if you want progress to survive a redeploy.

## Protocols

Nineteen stacking upgrades, offered three at a time from protocol drops and the shop. Overclock, Hollow Point, Rail Rounds, Siphon, Reaper's Due, Backlash, Twin Barrel, Executioner and friends — several read for both weapon families, so Extended Mag is +40% magazine on a gun and +18% reach on a blade. They stack all run and vanish when it ends. That's the roguelite.

## Curses

Six of them, one door. Each is a real trade, taken by one player rather than the squad, and permanent for the run:

| | costs | gives |
|---|---|---|
| **Brittle** | −40% max shield | +30% damage |
| **Frail** | −30 max health | +25% attack speed |
| **Greedy** | shops cost 60% more | +80% credits from kills |
| **Blind** | the room is darker | +20% crit chance |
| **Leaden** | −18% move speed | +45 max health |
| **Exposed** | shields never regenerate | kills heal 6 |

## VERITY

A big yellow ball with a smiley face, exactly as ordered. Three phases, and it gets happier as its health drops:

- **Phase 1** — telegraphs a charge (squints, winds up, draws an aim line), hurls itself across the room, then slams out a ring of bullets. Simple smile.
- **Phase 2** — adds rotating bullet spirals and summons little smiling minions. Mouth opens into a grin.
- **Phase 3** — faster charges, three-armed spirals, and telegraphed ground slams that track wherever you're standing. Crescent eyes and a jagged manic grin.

Its eyes track the nearest player. It blinks. It squashes when it hits a wall. Adding a second boss is one entry in `spawnBoss` plus a draw function — the phase machine is generic.

## The world

A floor is generated in `world.js` and it is one connected place, not a chain of boxes.

Rooms are chosen by a random walk over a 4×3 grid of cells, sized inside their cell, then joined: a minimum spanning tree so everything is reachable, plus about a third again in extra edges between neighbours so the map has loops and is not a corridor with rooms hanging off it. Corridors are L-shaped and three tiles wide. All of it is rasterised into a tile grid and the solid tiles are merged back into a handful of rectangles — a whole floor comes out as roughly thirty of them, which is why collision is still the same cheap rectangle test it always was.

Doors are not recorded while carving, because a corridor that bends clips a corner and leaves the door in the wrong place. They are read back off the finished geometry instead: walk the ring one tile outside each room and group the contiguous floor runs. A shut door is appended to the wall list the physics already reads, so sealing a room needs no new code anywhere in the simulation.

Three biomes, one per floor: **THE VAULT** (cold concrete, steel crates, blue strip lights), **OVERGROWTH** (moss, roots, bones, green light), **THE FURNACE** (iron, glowing floor seams, ash, orange light). Wall lamps cast real light cones, each room carries its own pool of light, and dust drifts in a window that follows the camera rather than existing across the whole floor.

Every room type is **dressed** — a gold chest and candles for Treasure, an anvil and braziers for the Forge, shelves and crates for Supply, a barred gate for the Vault, a horned sigil and cobwebs for a Curse. The furniture is placed by the server so every client sees the same anvil in the same spot.

### Things you can touch

**E** is one verb: use the thing you are standing next to. It means something different everywhere, and it always takes the *nearest* thing rather than the first in some list, because in a tight room a smith can stand closer to you than his own anvil.

- **Chests.** Gold ones in Treasure, locked pairs in a Vault, plain ones scattered in ordinary fight rooms, and one in an Ambush that is the trap. Tier decides how much falls out.
- **People.** A quartermaster in the start room, a merchant at the shop, a smith at the forge, an oracle by the fire, and wanderers who turn up anywhere and hand over a weapon or a protocol once before they run out of things to say.
- **Stalls and sigils.** Same as before, but they now belong to a room rather than to a phase, so a shop three rooms away can never be bought from by accident.

The camera follows you and clamps hard at the world's edge, so you never pan into black. The minimap top-right is the whole floor from the start, Soul Knight style: room shapes, kinds, which are cleared, which is live, and where you are.

## Art assets

### The station — what the world is made of

`public/assets/station.png` is the tileset the world is actually built from: riveted deck plate, banded bulkheads, consoles and screens set into the walls, handrails and pipework. `public/station.js` holds the coordinates, picked by tiling each candidate and *looking* at it rather than by reading the sheet — several of the prettiest cells turn out to be the middle of a four-tile panel and repeat a seam every sixteen pixels when you lay them out as ground.

This replaced a fantasy dungeon set, and it was not only a look. BLACKMARK was always a facility — an arbitration engine in a vault, agents carrying protocols, a ledger printed in a furnace — and the brick fought that every frame. It also turned out to be cheaper to draw: fewer sprite calls per tile and a flat fill for rock too deep for anyone to stand next to took the worst frame while crossing a whole floor from 39ms to 22, and put the profiler's "disable a draw stage" bisect at +0 fps for every stage. The renderer is no longer the bottleneck for anything.

Rock deep in the mass is drawn as flat dark fill on purpose. Any pattern that far from a room is noise nobody will ever stand next to, and a repeating console stack out in the middle of solid plating reads as a corridor that is not there.

The fantasy dungeon atlas is still loaded as a fallback: if `station.png` is missing, the game draws the old set, and if that is missing too it falls back to code art. Nothing breaks either way.

### Guns, blades and everything on the floor

Three packed sheets, built by `tools/build_art.py`:

| sheet | what is in it |
|---|---|
| `guns.png` | the nine guns, side on — a 1911, a MAC-10, an MP5, a revolver, a Mossberg, an AK, an Enfield, a SCAR and an AWP |
| `blades.png` | the eight melee weapons, upright, cut out of a 384-weapon pack |
| `items.png` | every drop: spinning coins, potions, a key, a forge token, plus torch flames and scenery |

Anchors are the point of that script. A gun is held by its **grip** and fires from its **muzzle**, and neither of those is the middle of the image — the grip on an AWP is twenty pixels further back than on a 1911, and firing every gun from the player's chest is exactly why the old art read as "a rectangle stuck to a ball". The script measures both per weapon: the muzzle is the right-most solid pixel and the barrel line is the row it sits on; the grip is the lowest solid pixel in a band between 18% and 58% of the width, which lands on the pistol grip of a handgun and on the magazine of a rifle without landing on the butt of a stock. Blades are measured the same way and pivot about the pommel.

That measurement is what puts the muzzle flash on the end of the barrel, per gun, per aim angle.

### The shop

A stall used to be a yellow rounded rectangle with the name and the price printed inside it, which read as a browser tooltip that had wandered into the game. It is a steel plinth now, with the goods hovering in a holo-beam above it: blue for a purchase, orange for a forge favour, and the beam simply goes out on a stall you have already bought — an empty pedestal is a better record of what you took than the word SOLD.

The price appears within 150px and nothing else does, because the hint bar at the bottom of the screen already tells you the name and what the thing does at exactly that range. Printing it on the stall as well was saying everything twice.

### Loot you can read

Every drop used to be a coloured circle with its name printed underneath, which made the floor read as a list rather than as objects. Now credits spin, potions catch the light, and **a weapon drop draws the weapon** — you can tell a Katana from an Operator across the room without a word of text. Names only appear within 150px, close enough that you are actually deciding whether to take the thing; a floor with eight drops on it used to be eight captions competing with the fight.

### The typeface

`public/assets/blackmark.ttf` is built by `tools/make_font.py`: a 5×7 bitmap face, authored as glyph bitmaps and emitted as a real TTF with one square contour per lit pixel. At 8, 16 or 24px it lands on whole pixels and stays crisp, and everything set in it is rendered with font smoothing off — anti-aliasing a bitmap glyph puts grey fringes on shapes that are meant to be squares.

It is built rather than linked on purpose. A webfont is a network dependency that renders differently, or not at all, depending on where the page is opened, and it cannot be seen while working on it. This one ships in the repo, renders identically everywhere, and can be looked at.

Lowercase deliberately maps to the capitals. It is a display face — labels, numbers, headings, keycaps, the run readout — all of which are set in caps anyway. Body copy stays in the sans, because a 5×7 face is unreadable at paragraph length, and the two together give the interface a voice: shouted labels, spoken prose.

### The fallback atlas — DungeonTileset II

`public/assets/tileset.png` is 0x72's **DungeonTileset II v1.7** (512×512, CC0), with every coordinate in `public/atlas.js` taken from the official `tile_list_v1.7` index. It is the fallback world now rather than the primary one, and it still drives the five enemy types:

| enemy | sprite |
|---|---|
| grunt | orc_warrior (idle/run) |
| rusher | goblin (idle/run) |
| drone | imp (idle/run) |
| spitter | necromancer |
| brute | ogre (idle/run) |

Players stay as balls wearing your uploaded photo, and VERITY stays hand-drawn — there's no giant yellow smiley in a dungeon tileset. Arena geometry snaps to a 32px grid (16px art at 2×) so tiles line up exactly.

To point a different enemy at a different sprite, edit `ENEMY_SPRITE` in `public/atlas.js` — one line each.

### The room furniture — Pixel Poem

`public/assets/props.png` and `public/assets/chars.png` are built by `tools/extract_pixelpoem.py` from the **Pixel Poem** dungeon pack. The files that pack ships as previews are promo images rather than tilesheets, but they are clean nearest-neighbour upscales — the scene GIF is exactly 3×, the character sheet exactly 4× — so downscaling by that factor recovers the original pixels with nothing lost. The script does that, keys the floor (and, for wall-mounted pieces, the masonry) out from behind each prop, and writes both atlases plus the coordinate table in `public/pixelpoem.js`.

That gives 41 props — gold and silver chests, potions, shelves, crates, a forge bench, a sword, a ladder, a vault gate, a key, banners, skulls, bones, cobwebs, and animated torches, braziers and candles — plus 14 characters at two idle frames each. Rerun the script with `PP_UPLOADS=<dir>` pointing at the pack if you ever get the real sheets; the mapping is at the top of the file.

### Adding more art

`tools/build_art.py` is the whole pipeline. Drop new sheets in `tools/src/`, add a line to `GUN_MAP`, `BLADE_MAP` or the item rows, and rerun it — it repacks the three sheets, re-measures every anchor and rewrites `public/artpack.js`. Nothing downstream needs touching.

Only the eight blades the game actually has are packed. To change which sprite a weapon wears, edit `MAP` at the top of the script and rerun it.

### Attribution

| what | who | notes |
|---|---|---|
| Station tileset, coins, torches, canisters | supplied by the project owner | the world is built from this |
| Melee sprites | The Ultimate Pixel Sword Pack | 384 weapons; eight are used |
| Gun sprites | Gun Sprite Pack | nine used, plus alternates on the sheet |
| Dungeon tileset (fallback) | **0x72** — DungeonTileset II v1.7 | CC0 |
| Room furniture and characters | **Pixel Poem** — dungeon tileset | recovered from the pack's preview images |
| Music | **Clément Panchout** | *Time Flies* (2016), *The Sicko Gecko*, *Unrecord* (2023), *MW FUP — Chaotic Boss* |

**Check the licences before you ship this publicly.** The 0x72 set is CC0 and safe. The rest are not verified here — confirm what each pack allows for your use, including the station, sword and gun packs. Every one of them is optional: delete the files and the game falls back to code-drawn art and synthesised music without a single error.

## Running it

```bash
npm install
npm start
# http://localhost:3000
```

Two browser windows: one creates a squad, the other joins with the four-character code or the copied link.

**Controls** — WASD move, mouse aim, hold click to fire, R reload, Q ability, F ultimate, E buy/interact.

## Deploying to Render

1. Push this folder to a GitHub repo.
2. Render → **New → Web Service**, connect the repo. `render.yaml` supplies the rest:
   - Runtime **Node**, build `npm install`, start `node server.js`
3. Deploy. WebSockets work on the free tier over the same port, no extra config.

**Free-tier caveat:** the service sleeps after ~15 minutes idle and takes ~30s to wake, which kills a run in progress. Fine for playing with friends; upgrade if you share it around.

## Tests

All suites boot the server themselves:

```bash
node run-tests.js           # rules over raw websockets: character validation,
                            # floor generation, walking into rooms and sealing
                            # them, firing, reloads, abilities, all three parry
                            # outcomes, every room type, VERITY, the stairs
node run-smoke.js           # one quick end-to-end poke: build a floor, walk in,
                            # get shot at, parry it, open a chest, talk to an NPC
node run-visual.js          # two headless browsers through the whole flow,
                            # writes shot-*.png of the lobby, a sealed room, a
                            # parry, a chest, an NPC and VERITY
node run-stress.js          # four clients spamming abilities and fire while
                            # marching across a floor; measures bandwidth
node run-browser-stress.js  # ability-ring regression, frozen-loop detection,
                            # a bullet-flood frame-rate test, and worst-frame
                            # timing while crossing a whole floor
node run-polish.js          # hit stop, camera punch and clamp, music
                            # crossfades, mixer
node run-rooms.js           # screenshots every room type: shot-room-*.png
node run-profile.js         # bisects frame cost by disabling each draw stage
```

`run-profile.js` earns its keep: it caught both the `backdrop-filter` regression above and an earlier "optimisation" of mine that made things worse. Measure, don't guess.

## Sound

Every **effect** is synthesised at runtime with WebAudio — no files, no extra requests, nothing to 404. `public/audio.js` builds each one from oscillators and filtered noise: gunfire has a different character per weapon, hits and crits are distinct, VERITY has its own low roar and phase-change hit, and the UI has click and confirm tones. Sounds are throttled per type and voice-capped so a held Odin can't turn into a wall of noise.

The melee and the parry get their own family, because a blade that lands silently doesn't feel like it landed. A hit is weighted by what you're swinging — a greataxe thuds low and long, a shortblade is a bright short crack — with a separate brighter layer on a crit. The parry has three sounds for its three outcomes: a soft rising *shing* when the window opens, a bright ringing snap with a pitched-up tail on a perfect catch, and a duller thud when you were late. A blade slicing a bullet out of the air has its own short hiss, an enemy planting an aim line ticks, and a chest opening gets a wooden knock and a small chime.

The mix runs on three buses — `sfx` and `music` into a `master`, and the master through one compressor so a bullet-hell plus a boss track can't clip. Browsers block audio until the first gesture, so the context is created lazily on the first click or keypress. Mute with the button top-right or the **M** key; the choice is remembered. If a machine has no audio device the whole thing fails silently and the game plays on.

### Music

Four tracks, four states:

| Track | Where | What it is |
|---|---|---|
| `menu` | menu, lobby, results | *Time Flies* — the quietest, sparsest, darkest of the four |
| `shop` | start, supply, forge, rest, treasure, curse, vault — and corridors between fights | *Unrecord* — bright and atmospheric, safe but not comfortable |
| `combat` | fight, elite, challenge, ambush | *The Sicko Gecko* — the busiest and most driving |
| `boss` | once VERITY is actually in the room | *MW FUP — Chaotic Boss* — the loudest and harshest |

Which track went where was decided by measuring them, not by reading the titles: RMS, onset density and spectral centroid, and the ordering fell out cleanly. They ship as OGG with an MP3 fallback, normalised to −18 LUFS so music sits under the effects — 11MB for all four instead of 71MB of WAV.

Behind them sits a **synthesised fallback**: a four-track step sequencer at 104 BPM in A minor with a 120ms lookahead. If a file 404s or a browser refuses the codec, that track quietly plays the sequencer instead and nobody hears silence. Either way the crossfade is the same code.

Streams are `<audio>` elements through `MediaElementAudioSourceNode`, not decoded buffers — three minutes of stereo is ~30MB decoded and there is no reason to hold that in memory to play it once. **Muting pauses the decoders**, not just the gain: an element held at zero volume still decodes every frame, which is real CPU taken from the renderer for no sound at all.

Nothing ever hard-cuts, and that is deliberate. Heqing Chen's *Polishing and Fitting Game Music and Sound Effects to Improve Player Immersion* (Northeastern, 2021) playtested exactly this game shape — a calm area track and a tense combat track — and the loudest complaint in the first round was the **switch between them**: "abrupt conversion", "too nervous". Every state change here is a 1.4–2.8s fade, and a track keeps playing notes all the way down rather than stopping the instant it's no longer current.

Two more findings from that study are wired in directly. Testers kept saying individual effects were too quiet or that they "did not notice" one — so every ability has its own *timbre* rather than its own pitch of the same sound (SWIFT is a rising whip of air, WARDEN a struck bell, SCOUT a scanning sweep, HEAVY an impact, REAVER an ignition), each melee family has its own swing (a heavy weapon moves air, a whip cuts it), and killing VERITY gets a dedicated fanfare that ducks the music under it instead of reusing the phase-change hit. And the study's other complaint was structural — there was no volume control at all — so the dock at top-right has master, music and effects sliders, remembered per browser, reachable from the menu as well as mid-fight.

## Game feel

Three layers on top of the hits, none of which touch the simulation — the server stays authoritative and none of this is sent over the wire.

**Hit stop.** A few frames of frozen picture on impact, which is where weight comes from. The loop keeps running and the server keeps simulating; only interpolation stops advancing, then catches up on its own. 42ms on a kill, 55ms on a crit, 70ms on a slam, 110ms on a phase change, 240ms when VERITY dies. There is a 120ms cooldown between freezes and a 260ms ceiling, because the failure mode here is a busy room chaining freezes into permanent slow motion — `run-polish.js` fires sixty kills back to back and asserts time still advances normally.

**Camera punch.** The camera follows you across the floor at a zoom wide enough to hold a room, leans about 120px toward where you're aiming, and punches in on big beats: up to 1.13× on a boss death, 1.09× on the entrance, 1.03× when you take a hit. It goes in fast and comes out slower — a punch that snaps back reads as a glitch.

The camera position is clamped against the world's edges, and — this is the part that bit once — the clamp is applied to where the camera *is*, not only to where it is heading. Coming out of a punch the safe box grows back faster than the follow lerp can, and one frame of that is a strip of black along the edge of the map. `run-polish.js` fires a boss entrance and asserts across ninety frames that the view rectangle never leaves the world.

**Everything at once.** A kill now lands as freeze → shake → flash → particles → sound, with the shake scaled to the event (7px on a player hit, 14 on a slam, 22 on a boss death) rather than one size for everything.

## Interface

Redesigned against standard HUD practice — primary state in the corners, the centre of the screen kept clear, and numbers backed up by something you can read at a glance:

- **Top-left** is run status: biome, rooms cleared out of the floor's total, a progress rail, and the name of the room you are standing in. Wave counter sits under it, only while a fight is live.
- **Top-right** is the minimap: the whole floor from the moment you arrive, rooms drawn as shapes with their kind's icon, cleared ones filled, the live one ringed, and you as a dot. Under it, when there is somewhere to be, an arrow at the screen edge points at it.
- **Top-centre** carries nothing but VERITY's health bar, and only during a boss.
- **Bottom-left** is your body: hex agent portrait tinted to your agent, plus segmented health and shield bars — chunks read faster under pressure than a smooth bar. Abilities are keycap tiles with a radial cooldown sweep, the parry sits alongside them with its own cooldown and a count of how many you have caught, and the ultimate pulses when it's up and plays a tone the moment it charges.
- **Bottom-right** is your gun: name, big ammo count, and a segmented magazine strip so you can read your rounds without reading digits. Credits are demoted to a small chip, since they're tertiary.

Visually everything is built from one part: **stamped plate**. A body that darkens downward, one bright pixel along the top edge, one black pixel along the bottom, a cut corner, rivets on the big panels. That is the same shading rule the tileset uses for a bulkhead, so a HUD plate and a wall are lit by the same imaginary lamp. Agent cards, protocol cards, roster tiles, buttons, inputs, feed items and the results rows all use it, so the menus and the HUD read as one system rather than a pile of rounded rectangles.

Every colour is sampled out of the art rather than picked by eye: the steel ramp straight from `station.png`, the gold off the coin sprite, the cyan off the shard, the ember off the torch flame. An interface mixed from a different palette than the game it sits on always reads as a website floating over a screenshot, however carefully it is drawn. The canvas half of the HUD — minimap, banners, floating labels — cannot read CSS variables, so the same values live in a `UI` table at the top of `client.js`, deliberately side by side with `:root` in the stylesheet.

Colour carries meaning and only one meaning each: **gold is money** (credits, marks, the squad code), **cyan is interactive** (focus, hover, the primary button, a shop beam), **ember is the forge**, **red is damage**, **violet is a curse**.

One thing worth knowing if you extend it: **do not put `backdrop-filter` on HUD elements.** It looks lovely and it forces the compositor to re-blur the live canvas behind every plate, every frame — it cut the frame rate from 60 to 28 on its own. The plates are near-opaque instead.

## Design grid

The design follows the five-criteria framework from Lemoine, Laforcade and George's *Designing Declarative Knowledge Training Games: An Analysis Framework Based on the Roguelite Genre* (CSEDU 2024). Their paper is about educational games, but the grid is a genre checklist and it works here. Filling it in is what surfaced the missing meta-layer — by Q9 this project had been a roguelike wearing a roguelite's name.

| | | BLACKMARK |
|---|---|---|
| **Generation** | Q1 What is generated? | The whole floor: which cells hold rooms, how big each one is, which room is which kind, the corridors joining them, the doors, the furniture, the interactables, plus each room's enemy roster and the shop stock. |
| | Q2 When? | Once per floor, when the squad takes the stairs. |
| | Q3 Based on what? | Floor number (size, biome, boss tier, enemy pool), room kind and depth (enemy budget, waves, loot tier), squad size (boss health). |
| **Death / Hurt** | Q4 How can you be hurt? | Enemy fire, contact with rushers and brutes, VERITY's charge, rings, spirals and telegraphed slams. Everything that can hurt you telegraphs first — an aim line, a wind-up flash — and a parry on that tell turns it around. |
| | Q5 Consequences? | Shield first and it regrows; health does not. At zero you are downed, not dead — a teammate picks you up in 3s. Bleed out over 28s and you are out of the run. Everyone down ends it. |
| | Q6 Where? | Inside the room you walked into, never outside it. Never in a quiet room, and never from a spawn placed within 300px of a living player. |
| **Variety** | Q7 What varies? | Floor layout, which room kinds turn up and where, biome, enemy mix, chest and NPC placement, protocol offers, shop stock, weapon drops, VERITY's attack order. |
| | Q8 How? | Random within constraints, steered by floor depth. Player choice steers the rest: which rooms you bother to walk to, which protocol, which gun, which agent. |
| **Progress** | Q9 What carries over? | Marks, and everything bought with them — agents, shield, health, starting credits, starting weapon, a free protocol. Runs, wins and best depth are recorded. Nothing else survives. |
| **Difficulty** | Q10 What raises it? | Enemy health scaling with depth, larger enemy budget, extra waves in Elite/Ambush/Challenge rooms, wider enemy pool further in, boss tier per floor, and carried loot slowing you down. Enemy damage is roughly double what it was — most things two- to four-shot you now, which is the point of having a parry. |
| | Q11 How is it sequenced? | Three floors. Within a floor difficulty rises with depth and with the room kind you choose to walk into; it steps up at each boss. |

Two of their empirical findings are implemented directly: enemies never spawn near a living player (their trials found children losing health before they could react, which reads as unfair rather than hard), and currency is paid per room cleared rather than dropped at random (they found luck-based coins left early runs with nothing to show).

Reference: Lemoine, B., Laforcade, P., George, S. (2024). *Designing Declarative Knowledge Training Games: An Analysis Framework Based on the Roguelite Genre.* Communications in Computer and Information Science 2052, Springer. [hal-04639000](https://hal.science/hal-04639000v1)

## If the game ever looks wrong after an update

Two things used to make that happen, both fixed:

**Stale files.** Static assets were served with a one-hour cache, so after a code change a browser could end up running new HTML against an old stylesheet — half the HUD unstyled, elements missing. HTML, JS and CSS now revalidate on every load (`Cache-Control: no-cache`), and the asset links carry a `?v=` so any copy already cached from the old header is bypassed. Only the tileset image is cached hard. If you deploy an update and something still looks off, a hard refresh (Ctrl/Cmd+Shift+R) clears it.

**The canvas resizing itself.** `resize()` read `canvas.clientWidth`, but when CSS hasn't sized a canvas its layout box comes *from its own width/height attributes* — so writing the attributes changed what the next read returned. Every resize doubled the canvas (or collapsed it to nothing), the clear only covered part of the growing surface, and the scene smeared into a staircase of half-erased frames. It now sizes from the viewport, pins the layout size inline, clamps to sane bounds, clears the entire backing store, and re-checks the size each frame. A test sabotages the stylesheet and asserts the canvas holds steady.

## Performance and stability

An earlier build stuttered badly and could lock up when an ability was used. Both are fixed, and each fix has a test guarding it.

**The lock-up.** Ability rings were drawn with a life of 0.55s but a duration the draw code guessed at 0.5s, so the animation ran past its end, the arc radius went negative, and `ctx.arc` threw. Because `requestAnimationFrame` was re-scheduled at the *end* of the frame, that single throw killed the render loop permanently — the game froze with no way back. Three of the four agents triggered it, on every client that could see the ability, not just the caster's. Rings now carry their own duration and clamp their radius, the frame loop re-schedules *first* and catches exceptions, and `run-browser-stress.js` fires all four ability effects and asserts nothing throws.

**The lag.** Three separate causes:

- Every shot, hit, wall spark and enemy shot was its own websocket frame — about 200 messages a second across four players. Events now ride inside the next snapshot, damage numbers are aggregated per target per snapshot, and cosmetic events are dropped first if a frame gets busy. Bandwidth went from **62 KB/s to 20 KB/s per client**.
- SIGHT's ultimate was 78 `setTimeout` calls each pushing a damage zone. They piled up past 120 live zones, leaked across room transitions, and hammered both the server and the renderer. It is now three beam entities advanced by the tick, and all zone creation goes through a hard cap.
- Each bullet built a radial gradient every frame. Bullet sprites are now baked once per kind and blitted; walls, floors and lamp cones are baked per room and pre-scaled to their on-screen size so nothing arena-sized gets rescaled per frame.

**Choppy motion.** Bullets were drawn straight from snapshot positions, so they jumped once per snapshot instead of moving every frame — visibly stepping, especially on fast rounds. The server now sends only bullet *births and deaths* with velocity, and the client flies them itself at frame rate. Straight lines, so the simulation matches exactly, and the client culls on wall impact locally so nothing appears to pass through a wall while waiting for confirmation. Snapshots also moved from 20Hz to 30Hz, position interpolation was tightened, and sprite animation came off 8fps, which had been reading as "on twos".

Bullets are drawn as **tracers** now — a hot head with a streak fading out behind it, oriented along travel — instead of round glows floating in place. VERITY's projectiles stay legible orbs, because you have to dodge those.

**Drawing a world instead of a room.** A floor is far bigger than the screen, so the old "bake the whole arena once" trick would mean a 3700×2000 bitmap per layer. The world is baked into 512px chunks instead, cached with an LRU, and only the slice of each chunk that is actually on screen gets blitted. Three things keep it from hitching:

- **At most one chunk is baked per frame.** A region that is not ready yet draws as flat ground for a frame rather than stalling the game while it rasterises.
- **One chunk is baked ahead**, in the ring just outside the view, on any frame that did not already bake something. Walking is continuous, so the ground you are about to see is usually ready before you see it.
- **Floor tiles under walls are skipped.** The wall rectangles are rasterised into a tile mask once per floor, and about two thirds of the tile draws in a chunk turn out to be under solid rock nobody will ever see.

The other two things worth knowing: full-screen radial gradients are **baked to a canvas and blitted**, not evaluated per pixel per frame. The vignette alone was costing more than the floor, the walls and every enemy in the room put together; the low-health pulse is the same picture faded with `globalAlpha`.

Measured in the headless sandbox (software rasteriser, no GPU): **worst frame 22ms while teleporting across an entire floor and baking eighty chunks**, and a steady 60fps in an ordinary fight. Under a deliberate flood — a hundred to a hundred and fifty rounds on screen at once, denser than VERITY's spiral actually manages in a room this size — it holds **30–39fps in that software rasteriser**, which on any real GPU is not the number you would see. The profiler's stage bisect reports +0 fps for disabling the floor, the walls, the bullets, the enemies or anything else, which is the honest way of saying the renderer has stopped being the bottleneck. Most of that last step came from the art rather than the code: the station tileset needs fewer sprite calls per tile than the dungeon set it replaced. Bandwidth is **36 KB/s per client with four players** — the door, room and interactable state only rides along when it changes, with a resync every two seconds, which is a fifth of the traffic saved on its own.

The server tick is wrapped so one bad frame logs and continues instead of throwing inside `setInterval`, which in Node would take down every lobby on the box.

`run-visual.js` needs `npm i -D playwright` and a Chromium; set `CHROME_PATH` if yours isn't where Playwright expects.

Both set `BM_TEST=1`, which enables a teleport/debug message so tests can place players, skip rooms and set boss health. **That hook does nothing in production** — it's gated on the env var.

## How it's built

- `server.js` — authoritative simulation at 30Hz, snapshots at 30Hz. Clients send intent only (movement bits, aim angle, "I pressed Q"). Positions, damage, melee arcs, loot, room types, boss AI and the run state machine all live here, so a modified client can't shoot through walls, hand itself protocols, or arrive with an illegal character sheet.
- `data.js` — all the content: classes, attributes, perks, weapons, room types, curses, challenges, protocols, enemy archetypes. Tuning lives here, one file, plain numbers.
- `world.js` — floor generation: room placement, the spanning tree and its extra edges, corridor carving, tile rasterisation, rectangle merging, door detection and per-room dressing. Nothing in here knows about players.
- `public/client.js` — canvas renderer. Snapshot interpolation, chunked world baking, the follow camera, the minimap, biome palettes, particles, screen shake, hit stop, camera punch, and VERITY's face.
- `public/audio.js` — the whole mix: synthesised effects, the four-track music sequencer, and the three volume buses.
- Avatars are centre-cropped and downscaled to 128px JPEG in the browser, so they cost ~6KB and get relayed once, not per frame.

## Known rough edges

- No client-side prediction, so movement has a small delay at high ping. Fine within a continent.
- No mobile controls yet — needs virtual sticks, and the parry needs a button.
- Floors 2 and 3 reuse VERITY at higher tiers until the next boss exists.
- Enemies stay inside the room they were spawned in. They will not chase you down a corridor, which is a deliberate simplification and also the next thing worth fixing.
- Levelling is manual: a character's level lives in its file and nothing raises it yet, so every build starts at 8 points until Training Regimen is bought. Wiring marks into levels is a few lines in `endRun` when you want it.
- Guns have no sprites — the Oubliette pack is a melee pack, so guns are still drawn as code art in the hand.
