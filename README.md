# BLACKMARK

A co-op top-down roguelite for the browser. Valorant's agents and gunplay, Soul Knight's run structure. Up to four players, ball avatars with your own uploaded face, fourteen rooms, and a very large yellow sphere that will not stop smiling.

## The loop

Soul Knight's shape, one room at a time:

1. **Clear the room.** Doors stay shut until every enemy is dead. Enemies arrive in waves.
2. **Pick a door.** Three doors open in the top wall, each labelled with what it promises — **PROTOCOL**, **CREDITS**, **REPAIR** or **WEAPON**. Whoever walks into one starts a three-second countdown and the whole squad moves.
3. **Repeat.** Every fourth room is **VERITY**. After each boss there's a **supply point** where you spend credits.

Fourteen rooms across three floors. Die and the run resets — protocols, guns, credits, all of it. **Marks** are the exception: they are paid for every room you clear, win or lose, and they buy permanent upgrades in the armoury.

### Shield, then health

Straight from Soul Knight's armour rule: **shield soaks damage first and regenerates** after 4.5 quiet seconds. **Health does not come back on its own** — med kits, Warden's Mend, the REPAIR door, and Vitals protocols are the only ways.

### Down, not dead

At zero health you're **downed**, not out. A teammate stands next to you for three seconds and you're back at 45%. Bleed out for 28 seconds with nobody coming and you're out of the run. Everyone down at once ends it.

## The armoury — what carries over

A roguelike keeps nothing between attempts. A roguelite is defined by keeping *something*, and that something here is **marks**: 2 per room cleared, 10 per boss killed, 25 for finishing a run. They are paid out whether you win or die, because a failed run that banks nothing makes the early attempts feel wasted.

Marks are spent in the lobby armoury on permanent unlocks:

| | cost | effect |
|---|---|---|
| Recruit WARDEN / SIGHT / EMBER | 20 / 35 / 50 | Unlock the agent. DART is free from the start. |
| Reinforced Plating | 12 / 22 / 36 | +12 max shield per level |
| Field Rations | 12 / 22 / 36 | +12 max health per level |
| Requisition | 10 / 18 / 28 | +70 starting credits per level |
| Sidearm Licence | 45 | Start every run with the Spectre |
| Contingency | 60 | Start every run with one protocol already online |

Progress is kept server-side in `data/profiles.json`, keyed to a profile id your browser generates and stores. There are no accounts — that id is all it takes, which is spoofable and completely fine for a co-op PvE game where the only person you could cheat is yourself. On Render's free tier the disk is ephemeral, so attach a persistent disk if you want progress to survive a redeploy.

## The agents

| | Ability (Q) | Ultimate (F) |
|---|---|---|
| **DART** · 90hp, fast | **Updraft** — blink forward, briefly untouchable | **Bladestorm** — 7s of piercing rounds at double fire rate |
| **WARDEN** · 130hp, slow | **Mend** — heal yourself and every ally nearby | **Resurrection** — instantly pick up every downed ally |
| **SIGHT** · 105hp | **Recon** — pulse marks every enemy, marked take +30% | **Hunter's Fury** — three sweeping energy lines |
| **EMBER** · 115hp | **Blaze** — wall of fire, burns them, heals you | **Run It Back** — 10s: your next death sends you back here instead |

Ultimates charge on kills. Everything else is a cooldown.

## Guns

Seven, Valorant-flavoured: Classic, Spectre, Sheriff, Judge, Vandal, Odin, Operator. Real magazines, reloads, spread and fire modes — the Operator punches through two bodies, the Judge wants you uncomfortably close. You find them behind WEAPON doors and buy them at supply points. Picking one up drops your old one on the floor for a teammate.

## Protocols

Eighteen stacking upgrades, offered three at a time behind PROTOCOL doors and in the shop. Overclock, Hollow Point, Rail Rounds, Siphon, Backlash, Twin Barrel, Executioner and friends. They stack all run and vanish when it ends. That's the roguelite.

## VERITY

A big yellow ball with a smiley face, exactly as ordered. Three phases, and it gets happier as its health drops:

- **Phase 1** — telegraphs a charge (squints, winds up, draws an aim line), hurls itself across the room, then slams out a ring of bullets. Simple smile.
- **Phase 2** — adds rotating bullet spirals and summons little smiling minions. Mouth opens into a grin.
- **Phase 3** — faster charges, three-armed spirals, and telegraphed ground slams that track wherever you're standing. Crescent eyes and a jagged manic grin.

Its eyes track the nearest player. It blinks. It squashes when it hits a wall. Adding a second boss is one entry in `spawnBoss` plus a draw function — the phase machine is generic.

## The environment

Three biomes, one per floor: **THE VAULT** (cold concrete, steel crates, blue strip lights), **OVERGROWTH** (moss, roots, bones, green light), **THE FURNACE** (iron, glowing floor seams, ash, orange light). Each room is generated fresh with structural cover, ruined blocks, crate clusters, prop dressing that runs along the architecture rather than scattering, wall lamps that cast real light cones, drifting dust, and doors cut into the top wall that visibly unlock when the room clears.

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
node run-profile.js         # bisects frame cost by disabling each draw stage
```

`run-profile.js` earns its keep: it caught both the `backdrop-filter` regression above and an earlier "optimisation" of mine that made things worse. Measure, don't guess.

## Sound

Every sound is synthesised at runtime with WebAudio — no audio files, no extra requests, nothing to 404. `public/audio.js` builds each effect from oscillators and filtered noise: gunfire has a different character per weapon, hits and crits are distinct, VERITY has its own low roar and phase-change hit, and the UI has click and confirm tones. Sounds are throttled per type and voice-capped so a held Odin can't turn into a wall of noise.

The mix runs on three buses — `sfx` and `music` into a `master`, and the master through one compressor so a bullet-hell plus a boss track can't clip. Browsers block audio until the first gesture, so the context is created lazily on the first click or keypress. Mute with the button top-right or the **M** key; the choice is remembered. If a machine has no audio device the whole thing fails silently and the game plays on.

### Music

Four tracks, all synthesised the same way, all on one shared clock at 104 BPM in A minor:

| Track | Where | What it is |
|---|---|---|
| `menu` | menu, lobby, results | a slow breathing pad, nothing percussive |
| `shop` | supply rooms | soft arpeggio over a heartbeat kick — the safe beat between fights |
| `combat` | fight rooms | driving eighths, hat grid, a minor riff on top |
| `boss` | once VERITY is actually in the room | half-time weight, a sixteenth sub line, a tritone stab |

It's a step sequencer with a 120ms lookahead, not a set of loop files, which is what makes the transitions work: because every track shares the clock and the key, a crossfade lands in time and in tune, and nothing ever hard-cuts. That's deliberate. Heqing Chen's *Polishing and Fitting Game Music and Sound Effects to Improve Player Immersion* (Northeastern, 2021) playtested exactly this game shape — a calm area track and a tense combat track — and the loudest complaint in the first round was the **switch between them**: "abrupt conversion", "too nervous". Every state change here is a 1.4–2.8s fade, and a track keeps playing notes all the way down rather than stopping the instant it's no longer current.

Two more findings from that study are wired in directly. Testers kept saying individual effects were too quiet or that they "did not notice" one — so the ability sounds are now four distinct *timbres* rather than four pitches of the same sound (DART is a rising whip of air, WARDEN a struck bell, SIGHT a scanning sweep, EMBER an ignition), and killing VERITY gets a dedicated fanfare that ducks the music under it instead of reusing the phase-change hit. And the study's other complaint was structural — there was no volume control at all — so the dock at top-right has master, music and effects sliders, remembered per browser, reachable from the menu as well as mid-fight.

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

- `server.js` — authoritative simulation at 30Hz, snapshots at 30Hz. Clients send intent only (movement bits, aim angle, "I pressed Q"). Positions, damage, loot, boss AI and the run state machine all live here, so a modified client can't shoot through walls or hand itself protocols.
- `data.js` — all the content: guns, agents, protocols, enemy archetypes. Tuning lives here, one file, plain numbers.
- `public/client.js` — canvas renderer. Snapshot interpolation, baked floor layers per room, biome palettes, particles, screen shake, hit stop, camera punch, and VERITY's face.
- `public/audio.js` — the whole mix: synthesised effects, the four-track music sequencer, and the three volume buses.
- Avatars are centre-cropped and downscaled to 128px JPEG in the browser, so they cost ~6KB and get relayed once, not per frame.

## Known rough edges

- No client-side prediction, so movement has a small delay at high ping. Fine within a continent.
- No mobile controls yet — needs virtual sticks.
- Floors 2 and 3 reuse VERITY at higher tiers until the next boss exists.
