# BLACKMARK

A co-op top-down roguelite for the browser. Build a character, pick a blade or a gun, and choose which door you walk through. Up to four players, ball avatars with your own uploaded face, fifteen rooms across three floors, and a very large yellow sphere that will not stop smiling.

## The loop

Soul Knight's shape, one room at a time:

1. **Clear the room.** Doors stay shut until every enemy is dead. Enemies arrive in waves.
2. **Pick a door.** Two or three doors open in the top wall, each one a different **room type** — colour and icon, no reading required. Whoever walks into one starts a three-second countdown and the whole squad moves.
3. **Repeat.** Every fifth room is **VERITY**.

Four rooms then a boss, three times over. Die and the run resets — protocols, weapons, credits, curses, all of it. **Marks** are the exception: they are paid for every room you clear, win or lose, and they buy permanent unlocks in the armoury.

### Shield, then health

Straight from Soul Knight's armour rule: **shield soaks damage first and regenerates** after 4.5 quiet seconds. **Health does not come back on its own** — med kits, a Warden's Mend, a Rest room and Vitals protocols are the only ways.

### Down, not dead

At zero health you're **downed**, not out. A teammate stands next to you for three seconds and you're back at 45%. Bleed out for 28 seconds with nobody coming and you're out of the run. Everyone down at once ends it.

## The doors

Every door is a promise about what is behind it, and you only get to take one. That is the whole structure of a run: not what you find, but what you give up to find it.

| door | colour | what is behind it |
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

The Vault door is never offered unless someone in the squad is carrying a key, because a locked door you cannot open is a punishment for reading the UI.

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

## The environment

Three biomes, one per floor: **THE VAULT** (cold concrete, steel crates, blue strip lights), **OVERGROWTH** (moss, roots, bones, green light), **THE FURNACE** (iron, glowing floor seams, ash, orange light). Each room is generated fresh with structural cover, ruined blocks, crate clusters, prop dressing that runs along the architecture rather than scattering, wall lamps that cast real light cones, drifting dust, and doors cut into the top wall that visibly unlock when the room clears.

On top of that, every room type is **dressed** — a gold chest and candles for Treasure, an anvil and braziers for the Forge, shelves and crates for Supply, a barred gate for the Vault, a horned sigil and cobwebs for a Curse. The furniture is placed by the server so every client sees the same anvil in the same spot, and it is deliberately laid out above and below the band where the interactive stalls sit, because a prop underneath something you have to stand on is just clutter you walk through. Quiet room types also forbid cover blocks across their middle: a block landing on a sigil's label makes the room unreadable, and hoping the roll misses is not a plan.

The whole room fits on screen at once, the way Soul Knight reads.

## Art assets

The game reads a sprite atlas from `public/assets/tileset.png` — 0x72's **DungeonTileset II v1.7** (512×512, CC0). Every coordinate in `public/atlas.js` is taken from the official `tile_list_v1.7` index, so the real atlas is a straight drop-in: save it over `public/assets/tileset.png` and reload.

What ships in this folder right now is a **placeholder** atlas generated by `tools/make_standin_atlas.py` — coloured blobs at the correct coordinates, used to build and test the renderer. Replace it and the room becomes real pixel art.

If the file is missing or fails to load, everything falls back to the original code-drawn art. Nothing breaks either way.

The atlas drives the floors, walls, doors, columns, crates, banners, floor features, health flasks, and the five enemy types:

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

### The weapons — Oubliette

`public/assets/weapons.png` is packed by `tools/extract_weapons.py` from the **Oubliette weapon pack** by Timberwolf Games (free tier). Those sprites are drawn side-on with the grip at the left, which is exactly the orientation a held weapon needs, so each one is rotated straight to the aim angle. Every entry in `public/weapons_art.js` carries a `grip` fraction — where the hand closes on the shaft — and the weapon pivots about *that*, not about its own centre. Getting that pivot right is the difference between a sword being held and a sword being glued to a circle.

Only the eight blades the game actually has are packed. To change which sprite a weapon wears, edit `MAP` at the top of the script and rerun it.

### Attribution

| what | who | notes |
|---|---|---|
| Dungeon tileset | **0x72** — DungeonTileset II v1.7 | CC0 |
| Room furniture and characters | **Pixel Poem** — dungeon tileset | recovered from the pack's preview images |
| Weapon sprites | **Timberwolf Games** — Oubliette weapons (free tier) | |
| Music | **Clément Panchout** | *Time Flies* (2016), *The Sicko Gecko*, *Unrecord* (2023), *MW FUP — Chaotic Boss* |

**Check the licences before you ship this publicly.** The 0x72 set is CC0 and safe. The other three are not verified here — confirm what Pixel Poem, Timberwolf Games and Clément Panchout allow for your use. Every one of them is optional: delete the files and the game falls back to code-drawn art and synthesised music without a single error.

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
node run-tests.js           # rules over raw websockets: agent stats, firing,
                            # reloads, abilities, room clearing, doors,
                            # protocols, all three VERITY phases, shop, credits
node run-visual.js          # two headless browsers through the whole flow,
                            # writes shot-*.png of the lobby, a fight, VERITY
node run-stress.js          # four clients spamming abilities and fire; asserts
                            # the server survives and measures bandwidth
node run-browser-stress.js  # ability-ring regression, frozen-loop detection,
                            # and a bullet-flood frame-rate test
node run-polish.js          # hit stop, camera punch, music crossfades, mixer
node run-rooms.js           # screenshots every room type: shot-room-*.png
node run-profile.js         # bisects frame cost by disabling each draw stage
```

`run-profile.js` earns its keep: it caught both the `backdrop-filter` regression above and an earlier "optimisation" of mine that made things worse. Measure, don't guess.

## Sound

Every **effect** is synthesised at runtime with WebAudio — no files, no extra requests, nothing to 404. `public/audio.js` builds each one from oscillators and filtered noise: gunfire has a different character per weapon, hits and crits are distinct, VERITY has its own low roar and phase-change hit, and the UI has click and confirm tones. Sounds are throttled per type and voice-capped so a held Odin can't turn into a wall of noise.

The mix runs on three buses — `sfx` and `music` into a `master`, and the master through one compressor so a bullet-hell plus a boss track can't clip. Browsers block audio until the first gesture, so the context is created lazily on the first click or keypress. Mute with the button top-right or the **M** key; the choice is remembered. If a machine has no audio device the whole thing fails silently and the game plays on.

### Music

Four tracks, four states:

| Track | Where | What it is |
|---|---|---|
| `menu` | menu, lobby, results | *Time Flies* — the quietest, sparsest, darkest of the four |
| `shop` | supply, forge, rest, treasure, curse, vault | *Unrecord* — bright and atmospheric, safe but not comfortable |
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

**Camera punch.** The base framing is still "the whole room fits", which is what makes this read like Soul Knight, so the punch rides on top of it: up to 1.13× on a boss death, 1.09× on the entrance, 1.03× when you take a hit. It goes in fast and comes out slower — a punch that snaps back reads as a glitch. The pan is clamped to exactly the slack the zoom created, so at 1× it collapses to the old framing and the room edge can never leave the frame. When there is slack, the camera leans ~130px toward where you're aiming.

The zoom deliberately does **not** re-bake the floor and wall layers. Those are pre-scaled once per room at the base zoom and blitted; the punch is applied as a blit scale instead, so zooming costs one scaled `drawImage` rather than re-rasterising two room-sized surfaces every frame. At 1× the blit is sized off the bitmap, so it stays an exact 1:1 copy and nothing is resampled while nothing is happening.

**Everything at once.** A kill now lands as freeze → shake → flash → particles → sound, with the shake scaled to the event (7px on a player hit, 14 on a slam, 22 on a boss death) rather than one size for everything.

## Interface

Redesigned against standard HUD practice — primary state in the corners, the centre of the screen kept clear, and numbers backed up by something you can read at a glance:

- **Top-left** is run status: biome, room count, and a progress rail. Wave counter sits under it, only while a fight is live.
- **Top-centre** carries nothing but VERITY's health bar, and only during a boss.
- **Bottom-left** is your body: hex agent portrait tinted to your agent, plus segmented health and shield bars — chunks read faster under pressure than a smooth bar. Abilities are keycap tiles with a radial cooldown sweep; the ultimate pulses when it's up and plays a tone the moment it charges.
- **Bottom-right** is your gun: name, big ammo count, and a segmented magazine strip so you can read your rounds without reading digits. Credits are demoted to a small chip, since they're tertiary.

Visually everything is built from one part: a notched plate with clipped corners, an accent spine in the relevant colour, and faint scanlines. Agent cards, protocol cards, roster tiles, buttons, inputs and the results rows all use it, so the menus and the HUD read as one system rather than a pile of rounded rectangles.

One thing worth knowing if you extend it: **do not put `backdrop-filter` on HUD elements.** It looks lovely and it forces the compositor to re-blur the live canvas behind every plate, every frame — it cut the frame rate from 60 to 28 on its own. The plates are near-opaque instead.

## Design grid

The design follows the five-criteria framework from Lemoine, Laforcade and George's *Designing Declarative Knowledge Training Games: An Analysis Framework Based on the Roguelite Genre* (CSEDU 2024). Their paper is about educational games, but the grid is a genre checklist and it works here. Filling it in is what surfaced the missing meta-layer — by Q9 this project had been a roguelike wearing a roguelite's name.

| | | BLACKMARK |
|---|---|---|
| **Generation** | Q1 What is generated? | The arena: size, cover blocks, ruined walls, crate clusters, props, lamps, three doors, plus the enemy roster and the shop stock. |
| | Q2 When? | Once per room, at the moment the squad walks through a door. |
| | Q3 Based on what? | Room index (size, enemy budget, waves, enemy pool), floor number (biome, boss tier), squad size (boss health). |
| **Death / Hurt** | Q4 How can you be hurt? | Enemy fire, contact with rushers and brutes, VERITY's charge, rings, spirals and telegraphed slams. |
| | Q5 Consequences? | Shield first and it regrows; health does not. At zero you are downed, not dead — a teammate picks you up in 3s. Bleed out over 28s and you are out of the run. Everyone down ends it. |
| | Q6 Where? | Anywhere in a fight or boss room. Never in a shop room, and never from a spawn placed within 300px of a living player. |
| **Variety** | Q7 What varies? | Arena layout, biome, enemy mix, door rewards, protocol offers, shop stock, weapon drops, VERITY's attack order. |
| | Q8 How? | Random within constraints, steered by the room index. Player choice steers the rest: which door, which protocol, which gun, which agent. |
| **Progress** | Q9 What carries over? | Marks, and everything bought with them — agents, shield, health, starting credits, starting weapon, a free protocol. Runs, wins and best depth are recorded. Nothing else survives. |
| **Difficulty** | Q10 What raises it? | Enemy health +11% per room, larger enemy budget, a third wave after room 5, wider enemy pool (spitters from room 3, brutes from 6), boss tier per floor, and carried loot slowing you down. |
| | Q11 How is it sequenced? | Three floors of three fights then a boss, with a shop after each boss. Difficulty rises monotonically within a floor and steps up at each boss. |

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

Measured on the profiler: **60 fps with ~80 bullets on screen during VERITY's phase-3 bullet hell**, and disabling any single draw stage changes nothing — the renderer is no longer the bottleneck. Particles, floaters and rings all have hard caps so no effect can snowball.

The server tick is wrapped so one bad frame logs and continues instead of throwing inside `setInterval`, which in Node would take down every lobby on the box.

`run-visual.js` needs `npm i -D playwright` and a Chromium; set `CHROME_PATH` if yours isn't where Playwright expects.

Both set `BM_TEST=1`, which enables a teleport/debug message so tests can place players, skip rooms and set boss health. **That hook does nothing in production** — it's gated on the env var.

## How it's built

- `server.js` — authoritative simulation at 30Hz, snapshots at 30Hz. Clients send intent only (movement bits, aim angle, "I pressed Q"). Positions, damage, melee arcs, loot, room types, boss AI and the run state machine all live here, so a modified client can't shoot through walls, hand itself protocols, or arrive with an illegal character sheet.
- `data.js` — all the content: classes, attributes, perks, weapons, room types, curses, challenges, protocols, enemy archetypes. Tuning lives here, one file, plain numbers.
- `public/client.js` — canvas renderer. Snapshot interpolation, baked floor layers per room, biome palettes, particles, screen shake, hit stop, camera punch, and VERITY's face.
- `public/audio.js` — the whole mix: synthesised effects, the four-track music sequencer, and the three volume buses.
- Avatars are centre-cropped and downscaled to 128px JPEG in the browser, so they cost ~6KB and get relayed once, not per frame.

## Known rough edges

- No client-side prediction, so movement has a small delay at high ping. Fine within a continent.
- No mobile controls yet — needs virtual sticks.
- Floors 2 and 3 reuse VERITY at higher tiers until the next boss exists.
- Levelling is manual: a character's level lives in its file and nothing raises it yet, so every build starts at 8 points until Training Regimen is bought. Wiring marks into levels is a few lines in `endRun` when you want it.
- Guns have no sprites — the Oubliette pack is a melee pack, so guns are still drawn as code art in the hand.
