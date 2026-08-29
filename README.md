# BLACKMARK

Top-down 2D melee extraction PvP. Ball avatars with your own uploaded face. Grab loot, get out alive — and if you're the richest runner on the map, everyone can see you.

## The loop

1. **Scavenge.** Hold `E` over a crate to take it. What you carry slows you down and it is *not* yours until you extract. Die and it drops on the floor for whoever killed you.
2. **The mark.** Every 50 seconds the richest living runner is **marked**. The whole lobby sees them through walls and on the minimap. Survive the full cycle while marked and the bounty is added to your carry — get killed and your killer takes your loot *and* the bounty. Each cycle a mark survives, the next bounty gets bigger.
3. **Extract.** One pad is open at a time and it rotates every 75s. Stand in it for 5 seconds without being cut down. Extracting while marked pays the bounty on top.

Round is 7 minutes. Highest banked value wins. Death isn't the end of your round — you respawn in 12 seconds with nothing.

## Combat

Melee only, no guns. One weapon: a blade.

- Left click swings a cone in front of you. ~42 damage, 0.55s cooldown.
- **Hitting someone from behind does triple damage — that's a one-hit kill.** Positioning is the whole skill.
- `Shift` / `Space` dashes. 3.2s cooldown. Use it to close a gap or break line of sight.
- Bushes hide you from anyone more than ~155px away. The mark is never hidden.

## Running it

```bash
npm install
npm start
# http://localhost:3000
```

Open two browser windows. One creates a lobby, the other joins with the 4-character code (or the copied link).

## Tests

Two suites, both self-contained (they boot the server themselves):

```bash
node run-tests.js    # game rules over raw websockets: looting, backstab kill,
                     # loot transfer, wall blocking, extraction, respawn
node run-visual.js   # two headless browsers: lobby, join, start, movement,
                     # rendering. Writes shot-*.png screenshots.
```

`run-visual.js` needs `npm i -D playwright` and a Chromium. Set `CHROME_PATH` if yours isn't in Playwright's default location.

Both set `BM_TEST=1`, which enables a teleport message so tests can place players precisely, and shortens the first-extraction wait. **That hook is off in production** — it does nothing unless the env var is set.

## Deploying to Render

1. Push this folder to a GitHub repo.
2. On Render: **New → Web Service**, connect the repo.
3. Settings — Render picks most of this up from `render.yaml`:
   - Runtime: **Node**
   - Build command: `npm install`
   - Start command: `node server.js`
4. Deploy. WebSockets work on Render's free tier over the same port, no extra config.

**Free-tier caveat:** the service sleeps after ~15 minutes idle and takes ~30s to wake. A match in progress dies with it. Fine for playing with friends, not fine for a public launch — bump to a paid instance if it matters.

## How it's built

- `server.js` — authoritative game server. 30Hz simulation, 20Hz snapshots. Clients send *intent* only (movement keys, aim angle, "I swung"); the server owns position, damage, loot and bounty. A modified client can't teleport or hit through walls.
- Vision culling happens server-side: you are only sent players within 900px, and anyone in a bush is withheld beyond 155px. The map isn't in the client's memory to be datamined — except the marked player, who is always sent.
- `public/client.js` — canvas renderer with snapshot interpolation, fog of war, particles, screen shake, minimap.
- Avatars are centre-cropped and downscaled to 128px JPEG in the browser before upload, so they cost ~6KB each and get relayed once, not per frame.

## Tuning

Everything that matters lives in the `CFG` object at the top of `server.js` — round length, bounty cycle, melee damage, backstab multiplier, respawn timer, loot count. Change a number, restart, play. That's the fastest way to find the feel you want.

## Known rough edges

- Movement is server-authoritative with no client-side prediction, so at high ping you'll feel a small delay before your ball moves. Fine on the same continent; add prediction if you go global.
- No accounts, no persistence — lobbies vanish when empty.
- No mobile controls yet (needs virtual sticks).
