# BLACKMARK

A co-op top-down roguelite for the browser. Valorant's agents and gunplay, Soul Knight's run structure. Up to four players, ball avatars with your own uploaded face, fourteen rooms, and a very large yellow sphere that will not stop smiling.

## The loop

Soul Knight's shape, one room at a time:

1. **Clear the room.** Doors stay shut until every enemy is dead. Enemies arrive in waves.
2. **Pick a door.** Three doors open in the top wall, each labelled with what it promises — **PROTOCOL**, **CREDITS**, **REPAIR** or **WEAPON**. Whoever walks into one starts a three-second countdown and the whole squad moves.
3. **Repeat.** Every fourth room is **VERITY**. After each boss there's a **supply point** where you spend credits.

Fourteen rooms across three floors. Die and the run resets — protocols, guns, credits, all of it.

### Shield, then health

Straight from Soul Knight's armour rule: **shield soaks damage first and regenerates** after 4.5 quiet seconds. **Health does not come back on its own** — med kits, Warden's Mend, the REPAIR door, and Vitals protocols are the only ways.

### Down, not dead

At zero health you're **downed**, not out. A teammate stands next to you for three seconds and you're back at 45%. Bleed out for 28 seconds with nobody coming and you're out of the run. Everyone down at once ends it.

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

Both suites boot the server themselves:

```bash
node run-tests.js    # rules over raw websockets: agent stats, firing, reloads,
                     # abilities, room clearing, doors, protocols, all three
                     # VERITY phases, the shop, credits
node run-visual.js   # two headless browsers through the whole flow, writes
                     # shot-*.png screenshots of the lobby, a fight, and VERITY
```

`run-visual.js` needs `npm i -D playwright` and a Chromium; set `CHROME_PATH` if yours isn't where Playwright expects.

Both set `BM_TEST=1`, which enables a teleport/debug message so tests can place players, skip rooms and set boss health. **That hook does nothing in production** — it's gated on the env var.

## How it's built

- `server.js` — authoritative simulation at 30Hz, snapshots at 20Hz. Clients send intent only (movement bits, aim angle, "I pressed Q"). Positions, damage, loot, boss AI and the run state machine all live here, so a modified client can't shoot through walls or hand itself protocols.
- `data.js` — all the content: guns, agents, protocols, enemy archetypes. Tuning lives here, one file, plain numbers.
- `public/client.js` — canvas renderer. Snapshot interpolation, baked floor layers per room, biome palettes, particles, screen shake, and VERITY's face.
- Avatars are centre-cropped and downscaled to 128px JPEG in the browser, so they cost ~6KB and get relayed once, not per frame.

## Known rough edges

- No client-side prediction, so movement has a small delay at high ping. Fine within a continent.
- No mobile controls yet — needs virtual sticks.
- Floors 2 and 3 reuse VERITY at higher tiers until the next boss exists.
