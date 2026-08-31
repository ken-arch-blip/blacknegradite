/* ===========================================================================
   BLACKMARK — floor generation.

   A floor is one continuous place, not a stack of separate boxes. Rooms sit on
   a coarse grid and are joined by corridors you actually walk down, which is
   how Soul Knight is built: the minimap draws squares for rooms and rectangles
   for the hallways between them, and the whole topology is visible from the
   start so every floor is a routing decision rather than an exploration chore.

   Two representations come out of here, on purpose:

     solid[]  a tile grid, used for collision. Sampling the tiles an entity
              overlaps is O(1); testing it against a list of six hundred wall
              rectangles is not, and with four players, thirty enemies and two
              hundred bullets that difference is the whole frame budget.

     walls[]  the same geometry run-merged into rectangles, used only for
              drawing. The renderer wants big rects it can shade as blocks with
              tops and sides; the simulation wants tiles. Neither one is forced
              to pretend to be the other.
   ======================================================================== */
'use strict';

const T = 32;                     // tile size: 16px art at 2x
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const rnd = (a, b) => a + Math.random() * (b - a);
const irnd = (a, b) => Math.floor(rnd(a, b + 1));
const pick = arr => arr[(Math.random() * arr.length) | 0];

const BIOMES = ['vault', 'overgrowth', 'furnace'];

// Cell grid the rooms are laid out on. A room never fills its cell — the slack
// is what the corridors and the open ground run through.
const CELL_W = 40, CELL_H = 30;   // in tiles
const GRID_W = 4, GRID_H = 3;
const CORRIDOR_W = 5;             // wide enough to fight in, not just pass through

// How many of each special room a floor tries to place, in priority order.
// A floor that cannot fit them all drops from the end of this list.
const SPECIALS = ['shop', 'treasure', 'forge', 'elite', 'rest', 'curse', 'challenge', 'ambush', 'vault'];

/* ------------------------------------------------------------------ layout
   Pick a connected subset of grid cells by random walk, which gives snaking,
   branching floors rather than the blob a flood fill produces. */
function pickCells(count) {
  const key = (x, y) => y * GRID_W + x;
  const chosen = new Map();
  let x = irnd(0, GRID_W - 1), y = GRID_H - 1;      // start on the bottom row
  chosen.set(key(x, y), { x, y });
  let guard = 0;
  while (chosen.size < count && guard++ < 400) {
    const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
    const [dx, dy] = pick(dirs);
    const nx = clamp(x + dx, 0, GRID_W - 1), ny = clamp(y + dy, 0, GRID_H - 1);
    if (nx === x && ny === y) continue;
    x = nx; y = ny;
    if (!chosen.has(key(x, y))) chosen.set(key(x, y), { x, y });
  }
  return [...chosen.values()];
}

// Manhattan distance in *cells*. This deliberately reads cx/cy rather than
// x/y: rooms do not get world coordinates until the very end of generation,
// and reading them here silently produced NaN for every distance, which made
// the spanning tree refuse to grow and left every room an island.
const cellDist = (a, b) => Math.abs(a.cx - b.cx) + Math.abs(a.cy - b.cy);

function buildRooms(floorIdx) {
  const count = 7 + (floorIdx > 0 ? 1 : 0);
  const cells = pickCells(count);
  const rooms = cells.map((c, i) => {
    // Room size inside its cell, always leaving a margin for corridors. These
    // are big on purpose: a room you can back-pedal across is a room a melee
    // build can actually fight in, and a boss with a charge attack needs the
    // floor to charge over.
    const w = irnd(22, CELL_W - 8);
    const h = irnd(16, CELL_H - 6);
    const ox = c.x * CELL_W + irnd(3, CELL_W - w - 3);
    const oy = c.y * CELL_H + irnd(2, CELL_H - h - 2);
    return {
      id: i, cx: c.x, cy: c.y,
      tx: ox, ty: oy, tw: w, th: h,        // in tiles
      kind: 'fight', cleared: false, entered: false, links: [],
    };
  });

  // the start is the bottom-most room; the boss is whatever is furthest away
  let start = rooms[0];
  for (const r of rooms) if (r.cy > start.cy) start = r;
  start.kind = 'start';
  start.cleared = true;

  let boss = rooms[0], best = -1;
  for (const r of rooms) {
    if (r === start) continue;
    const d = cellDist(r, start);
    if (d > best) { best = d; boss = r; }
  }
  boss.kind = 'boss';

  // everything else takes a special, then falls back to a plain fight
  const rest = rooms.filter(r => r.kind === 'fight');
  const specials = SPECIALS.slice();
  // a Vault is pointless without a key on the floor, so it only appears if
  // there is somewhere for the key to come from
  const canVault = rest.length >= 5;
  for (const r of rest) {
    if (!specials.length) break;
    if (Math.random() < 0.34 && r !== rest[0]) continue;   // leave some plain
    let k = specials.shift();
    if (k === 'vault' && !canVault) k = 'fight';
    r.kind = k;
  }

  return { rooms, start, boss };
}

/* ----------------------------------------------------------- connectivity
   A minimum spanning tree over the rooms guarantees the floor is walkable,
   then a couple of extra edges add loops — a dungeon with no loops is a
   corridor with extra steps, and backtracking through one is miserable. */
function connect(rooms) {
  const inTree = new Set([rooms[0].id]);
  const edges = [];
  while (inTree.size < rooms.length) {
    let bestA = null, bestB = null, bestD = Infinity;
    for (const a of rooms) {
      if (!inTree.has(a.id)) continue;
      for (const b of rooms) {
        if (inTree.has(b.id)) continue;
        const d = cellDist(a, b);
        if (d < bestD) { bestD = d; bestA = a; bestB = b; }
      }
    }
    if (!bestB) break;
    inTree.add(bestB.id);
    edges.push([bestA, bestB]);
  }
  // extra edges between rooms that are already neighbours on the grid
  for (const a of rooms) {
    for (const b of rooms) {
      if (a.id >= b.id) continue;
      if (cellDist(a, b) !== 1) continue;
      if (edges.some(e => (e[0] === a && e[1] === b) || (e[0] === b && e[1] === a))) continue;
      if (Math.random() < 0.34) edges.push([a, b]);
    }
  }
  for (const [a, b] of edges) { a.links.push(b.id); b.links.push(a.id); }
  return edges;
}

/* ------------------------------------------------------------- rasterising */
const FLOOR = 0, WALL = 1, DOORTILE = 2;

// Clamped: corridors are wide and blobs are irregular, so a carve that runs
// off the edge of the grid must stop rather than wrap onto the opposite side.
function carve(grid, gw, x0, y0, w, h, v) {
  const gh = grid.length / gw;
  const xa = Math.max(0, x0), xb = Math.min(gw, x0 + w);
  const ya = Math.max(0, y0), yb = Math.min(gh, y0 + h);
  for (let y = ya; y < yb; y++) {
    for (let x = xa; x < xb; x++) grid[y * gw + x] = v;
  }
}

/* An L-shaped corridor between two room centres, five tiles wide, with the
   occasional bulge along it. A three-tile hallway is a queue; five is somewhere
   you can sidestep, and the bulges give the space between rooms a shape of its
   own so a floor reads as one place rather than boxes joined by pipes. */
function carveCorridor(grid, gw, gh, a, b, opens, protect) {
  const ax = a.tx + (a.tw >> 1), ay = a.ty + (a.th >> 1);
  const bx = b.tx + (b.tw >> 1), by = b.ty + (b.th >> 1);
  const W = CORRIDOR_W, H = (W >> 1);
  const horizFirst = Math.random() < 0.5;
  const hx0 = Math.min(ax, bx), hx1 = Math.max(ax, bx);
  const vy0 = Math.min(ay, by), vy1 = Math.max(ay, by);
  const bendY = horizFirst ? ay : by;
  const bendX = horizFirst ? bx : ax;
  carve(grid, gw, hx0 - 1, bendY - H, hx1 - hx0 + 2, W, FLOOR);
  carve(grid, gw, bendX - H, vy0 - 1, W, vy1 - vy0 + 2, FLOOR);

  // a widening somewhere along the run: a junction you might stop and fight in
  if (Math.random() < 0.6 && hx1 - hx0 > 10) {
    const cx = irnd(hx0 + 4, hx1 - 4), rw = irnd(7, 12), rh = irnd(6, 10);
    blob(grid, gw, gh, cx, bendY, rw, rh, opens, protect);
  }
  if (Math.random() < 0.6 && vy1 - vy0 > 10) {
    const cy = irnd(vy0 + 4, vy1 - 4), rw = irnd(7, 12), rh = irnd(6, 10);
    blob(grid, gw, gh, bendX, cy, rw, rh, opens, protect);
  }
}

/* An irregular open area: three overlapping rectangles around a point. Not a
   room — nothing spawns here and nothing seals — just ground, so the map has
   places that are neither a box nor a hallway.

   `protect` is the one-tile ring around every room. A blob may lap right up
   against a room but never through its wall: a clearing that ate a whole side
   of a room would leave that room with a twenty-tile doorway, and sealing it
   for a fight would look like a wall materialising out of nothing. Corridors
   are allowed through — a five-tile opening is a door, which is the point. */
function blob(grid, gw, gh, cx, cy, rw, rh, opens, protect) {
  let x0 = cx, y0 = cy, x1 = cx, y1 = cy;
  for (let i = 0; i < 3; i++) {
    const w = Math.max(4, Math.round(rw * rnd(0.55, 1)));
    const h = Math.max(4, Math.round(rh * rnd(0.55, 1)));
    const ox = clamp(cx - (w >> 1) + irnd(-3, 3), 1, gw - w - 2);
    const oy = clamp(cy - (h >> 1) + irnd(-2, 2), 1, gh - h - 2);
    for (let y = Math.max(0, oy); y < Math.min(gh, oy + h); y++) {
      for (let x = Math.max(0, ox); x < Math.min(gw, ox + w); x++) {
        const i2 = y * gw + x;
        if (protect && protect[i2]) continue;
        grid[i2] = FLOOR;
      }
    }
    x0 = Math.min(x0, ox); y0 = Math.min(y0, oy);
    x1 = Math.max(x1, ox + w); y1 = Math.max(y1, oy + h);
  }
  if (opens) opens.push({ tx: x0, ty: y0, tw: x1 - x0, th: y1 - y0 });
}

// the one-tile shell around every room, which only a corridor may punch
function roomShell(rooms, gw, gh) {
  const m = new Uint8Array(gw * gh);
  for (const r of rooms) {
    for (let x = r.tx - 1; x <= r.tx + r.tw; x++) {
      for (const y of [r.ty - 1, r.ty + r.th]) {
        if (x >= 0 && y >= 0 && x < gw && y < gh) m[y * gw + x] = 1;
      }
    }
    for (let y = r.ty - 1; y <= r.ty + r.th; y++) {
      for (const x of [r.tx - 1, r.tx + r.tw]) {
        if (x >= 0 && y >= 0 && x < gw && y < gh) m[y * gw + x] = 1;
      }
    }
  }
  return m;
}

/* Doorways are read back out of the finished geometry rather than recorded
   while carving. Corridors bend, overlap and sometimes clip a room's corner,
   so where a corridor *meant* to enter and where it actually opens are not
   always the same tile — and a door hung on the wrong tile is a door that
   seals nothing. Walking the ring one tile outside each room and looking for
   floor finds every real opening, including the ones the carver did by
   accident. Contiguous tiles become one door. */
function findDoors(grid, gw, gh, rooms) {
  const doors = [];
  const at = (x, y) => (x < 0 || y < 0 || x >= gw || y >= gh ? WALL : grid[y * gw + x]);
  for (const r of rooms) {
    const ring = [];
    for (let x = r.tx; x < r.tx + r.tw; x++) {
      ring.push([x, r.ty - 1, 'n'], [x, r.ty + r.th, 's']);
    }
    for (let y = r.ty; y < r.ty + r.th; y++) {
      ring.push([r.tx - 1, y, 'w'], [r.tx + r.tw, y, 'e']);
    }
    // group by side, then split each side's open tiles into contiguous runs
    for (const side of ['n', 's', 'w', 'e']) {
      const open = ring.filter(t => t[2] === side && at(t[0], t[1]) === FLOOR)
        .sort((p, q) => (side === 'n' || side === 's' ? p[0] - q[0] : p[1] - q[1]));
      let run = [];
      const flush = () => {
        if (!run.length) return;
        const mid = run[(run.length / 2) | 0];
        doors.push({
          room: r.id, tx: mid[0], ty: mid[1], side,
          span: run.length, vert: side === 'w' || side === 'e', open: true,
        });
        run = [];
      };
      for (const t of open) {
        const prev = run[run.length - 1];
        const adjacent = prev && (side === 'n' || side === 's'
          ? t[0] === prev[0] + 1 : t[1] === prev[1] + 1);
        if (prev && !adjacent) flush();
        run.push(t);
      }
      flush();
    }
  }
  return doors;
}

/* --------------------------------------------------------- rect extraction
   Greedy horizontal runs merged vertically. Turns ~11 000 wall tiles into a
   few hundred rectangles the renderer can shade as blocks, without changing a
   single pixel of the geometry the simulation uses. */
function mergeRects(grid, gw, gh) {
  const seen = new Uint8Array(gw * gh);
  const out = [];
  for (let y = 0; y < gh; y++) {
    for (let x = 0; x < gw; x++) {
      const i = y * gw + x;
      if (grid[i] !== WALL || seen[i]) continue;
      let w = 0;
      while (x + w < gw && grid[y * gw + x + w] === WALL && !seen[y * gw + x + w]) w++;
      let h = 1;
      grow: while (y + h < gh) {
        for (let k = 0; k < w; k++) {
          const j = (y + h) * gw + x + k;
          if (grid[j] !== WALL || seen[j]) break grow;
        }
        h++;
      }
      for (let yy = y; yy < y + h; yy++) for (let xx = x; xx < x + w; xx++) seen[yy * gw + xx] = 1;
      out.push({ x: x * T, y: y * T, w: w * T, h: h * T, m: 'block' });
      x += w - 1;
    }
  }
  return out;
}

/* =========================================================== the generator */
function buildFloor(floorIdx) {
  const biome = BIOMES[clamp(floorIdx, 0, 2)];
  const { rooms, start, boss } = buildRooms(floorIdx);
  const edges = connect(rooms);

  const gw = GRID_W * CELL_W + 4, gh = GRID_H * CELL_H + 4;
  const grid = new Uint8Array(gw * gh).fill(WALL);

  for (const r of rooms) { r.tx += 2; r.ty += 2; }        // margin
  for (const r of rooms) carve(grid, gw, r.tx, r.ty, r.tw, r.th, FLOOR);

  const opens = [];
  const shell = roomShell(rooms, gw, gh);
  for (const [a, b] of edges) carveCorridor(grid, gw, gh, a, b, opens, shell);

  /* Caverns in the cells no room took. A floor laid out on a grid with nothing
     in the gaps reads as a diagram; a couple of wide irregular clearings out
     there make it read as a place, and they give the corridors somewhere to
     open out into rather than just meeting at right angles. */
  const used = new Set(rooms.map(r => r.cy * GRID_W + r.cx));
  for (let cy = 0; cy < GRID_H; cy++) {
    for (let cx = 0; cx < GRID_W; cx++) {
      if (used.has(cy * GRID_W + cx)) continue;
      // only worth carving next to something, or it is a room nobody reaches
      const near = [...used].some(k => Math.abs((k % GRID_W) - cx) + Math.abs(((k / GRID_W) | 0) - cy) === 1);
      if (!near || Math.random() < 0.35) continue;
      const px = cx * CELL_W + (CELL_W >> 1) + 2, py = cy * CELL_H + (CELL_H >> 1) + 2;
      blob(grid, gw, gh, px, py, irnd(16, 24), irnd(12, 18), opens, shell);
      // and a way in, from the nearest room
      let best = rooms[0], bd = Infinity;
      for (const r of rooms) {
        const d = Math.abs(r.cx - cx) + Math.abs(r.cy - cy);
        if (d < bd) { bd = d; best = r; }
      }
      carveCorridor(grid, gw, gh, best, { tx: px, ty: py, tw: 0, th: 0 }, null, shell);
    }
  }

  const doors = findDoors(grid, gw, gh, rooms);

  // Trim the world to what was actually carved, so the camera never pans into
  // a hundred tiles of solid nothing.
  let minX = gw, minY = gh, maxX = 0, maxY = 0;
  for (let y = 0; y < gh; y++) {
    for (let x = 0; x < gw; x++) {
      if (grid[y * gw + x] !== FLOOR) continue;
      if (x < minX) minX = x; if (x > maxX) maxX = x;
      if (y < minY) minY = y; if (y > maxY) maxY = y;
    }
  }
  const pad = 2;
  minX = Math.max(0, minX - pad); minY = Math.max(0, minY - pad);
  maxX = Math.min(gw - 1, maxX + pad); maxY = Math.min(gh - 1, maxY + pad);
  const tw = maxX - minX + 1, th = maxY - minY + 1;
  const solid = new Uint8Array(tw * th);
  for (let y = 0; y < th; y++) {
    for (let x = 0; x < tw; x++) solid[y * tw + x] = grid[(y + minY) * gw + (x + minX)];
  }
  for (const r of rooms) { r.tx -= minX; r.ty -= minY; }
  for (const d of doors) { d.tx -= minX; d.ty -= minY; }
  for (const o of opens) { o.tx -= minX; o.ty -= minY; }

  const walls = mergeRects(solid, tw, th);

  // world-space room bounds, which is what everything downstream wants
  for (const r of rooms) {
    r.x = r.tx * T; r.y = r.ty * T;
    r.w = r.tw * T; r.h = r.th * T;
    r.cxw = r.x + r.w / 2; r.cyw = r.y + r.h / 2;
  }
  for (const d of doors) { d.x = d.tx * T; d.y = d.ty * T; }

  const W = tw * T, H = th * T;

  // world-space bounds for the open ground, so the minimap can show it
  for (const o of opens) { o.x = o.tx * T; o.y = o.ty * T; o.w = o.tw * T; o.h = o.th * T; }

  const F = {
    w: W, h: H, tw, th, T, biome, floor: floorIdx,
    solid, walls, rooms, doors, opens,
    start: { x: start.cxw, y: start.cyw },
    startRoom: start.id, bossRoom: boss.id,

    /* ---- collision, straight off the tile grid.

       `cgrid` is the grid the simulation collides against: the static rock,
       plus whatever doors are shut this instant. The server rewrites it when a
       room seals. Everything that moves reads two or three tiles out of it per
       axis instead of testing sixty rectangles, which is the difference
       between a floor this size costing nothing and costing the tick. */
    cgrid: solid.slice(),
    solidTile(tx, ty) {
      if (tx < 0 || ty < 0 || tx >= tw || ty >= th) return 1;
      return F.cgrid[ty * tw + tx];
    },
    tileAt(x, y) {
      const i = (y / T) | 0, j = (x / T) | 0;
      if (j < 0 || i < 0 || j >= tw || i >= th) return WALL;
      return F.cgrid[i * tw + j];
    },
    blocked(x, y) { return F.tileAt(x, y) !== FLOOR; },
    // is a circle clear of walls?
    free(x, y, r) {
      const r0 = r || 0;
      for (let dy = -r0; dy <= r0; dy += Math.max(1, r0)) {
        for (let dx = -r0; dx <= r0; dx += Math.max(1, r0)) {
          if (F.blocked(x + dx, y + dy)) return false;
        }
      }
      return !F.blocked(x, y);
    },
    roomAt(x, y) {
      for (const r of rooms) {
        if (x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h) return r;
      }
      return null;
    },
    room(id) { return rooms[id]; },
  };

  decorate(F);
  return F;
}

/* ------------------------------------------------------------- decoration
   Lamps, floor decals and the per-room-type furniture. Everything here is
   cosmetic except the interactables, which the server turns into entities. */
function decorate(F) {
  const { rooms } = F;
  const decals = [], lamps = [], lights = [], dressing = [], spots = [];

  for (const r of rooms) {
    // lamps along the top wall of each room
    const n = clamp(Math.round(r.w / 300), 1, 5);
    for (let i = 0; i < n; i++) {
      lamps.push({
        x: Math.round(r.x + (r.w * (i + 1)) / (n + 1)), y: r.y + 4,
        dir: 1, s: +rnd(0.85, 1.15).toFixed(2),
      });
    }
    lights.push({
      x: Math.round(r.cxw), y: Math.round(r.cyw),
      r: Math.round(Math.min(r.w, r.h) * 0.7), h: r.kind === 'boss' ? 1 : 0,
    });
    // a big room needs more than one lamp or the corners are caves
    if (r.w > 800 || r.h > 640) {
      lights.push({ x: Math.round(r.x + r.w * 0.22), y: Math.round(r.y + r.h * 0.3), r: Math.round(Math.min(r.w, r.h) * 0.45), h: 0 });
      lights.push({ x: Math.round(r.x + r.w * 0.78), y: Math.round(r.y + r.h * 0.72), r: Math.round(Math.min(r.w, r.h) * 0.45), h: 0 });
    }

    for (let i = 0; i < Math.round((r.w * r.h) / 90000) + 3; i++) {
      const x = rnd(r.x + 20, r.x + r.w - 20), y = rnd(r.y + 20, r.y + r.h - 20);
      decals.push({
        x: Math.round(x), y: Math.round(y), r: Math.round(rnd(18, 74)),
        a: +rnd(0, Math.PI).toFixed(2), k: (Math.random() * 4) | 0,
      });
    }

    dressRoom(F, r, dressing, spots);
  }

  // the open ground between rooms gets light too — a clearing you cannot see
  // the far side of is a clearing nobody walks into
  for (const o of (F.opens || [])) {
    lights.push({
      x: Math.round(o.x + o.w / 2), y: Math.round(o.y + o.h / 2),
      r: Math.round(Math.max(o.w, o.h) * 0.6), h: 0,
    });
  }

  F.decals = decals;
  F.lamps = lamps;
  F.lights = lights;
  F.dressing = dressing;
  F.spots = spots;     // interactables the server instantiates
  F.props = [];        // the old scatter layer is gone; rooms carry their own
}

/* Per-room-type furniture, plus the interactables that go with it. A room has
   to say what it is from the doorway, before anything else happens. */
function dressRoom(F, r, out, spots) {
  const cx = r.cxw, cy = r.cyw;
  // props carry the room they belong to so a room that changes kind can have
  // its old furniture taken back out again
  const put = (k, x, y, s) => out.push({ k, x: Math.round(x), y: Math.round(y), s: s || 2.4, room: r.id });
  const flank = (k, dx, y, s) => { put(k, cx - dx, y, s); put(k, cx + dx, y, s); };
  const spot = (type, x, y, extra) =>
    spots.push(Object.assign({ type, room: r.id, x: Math.round(x), y: Math.round(y) }, extra || {}));

  const up = cy - Math.min(150, r.h * 0.24);
  const down = cy + Math.min(160, r.h * 0.26);
  const side = Math.min(280, r.w * 0.32);

  switch (r.kind) {
    case 'start':
      put('brazier', cx, up, 3);
      flank('candlelit', side, up, 2.4);
      spot('npc', cx + 150, down, { role: 'quartermaster' });
      break;

    case 'treasure':
      put('chest_gold', cx, up, 4.2);
      flank('candlelit', side * 0.7, up, 2.6);
      spot('chest', cx, up + 4, { tier: 2, locked: 0 });
      break;

    case 'shop':
      put('shelf_a', cx - side, up, 3); put('shelf_b', cx + side, up, 3);
      flank('crate_a', side * 1.15, down, 2.6);
      spot('npc', cx, up - 40, { role: 'merchant' });
      break;

    case 'forge':
      put('bench', cx, up, 3.4);
      put('sword', cx, up - 58, 3);
      flank('brazier', side, up + 16, 3);
      spot('npc', cx, up + 60, { role: 'smith' });
      break;

    case 'rest':
      put('brazier', cx, cy, 3.6);
      flank('candle', side * 0.7, down, 2.6);
      put('potion_red', cx - 110, down, 2.6); put('potion_blue', cx + 110, down, 2.6);
      spot('npc', cx + 170, cy, { role: 'oracle' });
      break;

    case 'curse':
      put('horn', cx, up, 3.6);
      put('skull', cx, up + 70, 2.8);
      flank('candlelit', side * 0.55, up + 20, 2.4);
      break;

    case 'vault':
      put('gate_l', cx - 26, up, 3.4); put('gate_r', cx + 26, up, 3.4);
      flank('torch', side * 0.6, up - 20, 2.6);
      spot('chest', cx - 150, down, { tier: 3, locked: 1 });
      spot('chest', cx + 150, down, { tier: 3, locked: 1 });
      break;

    case 'elite':
      flank('banner', side, r.y + 60, 3);
      put('skull', cx, up, 2.8);
      break;

    case 'challenge':
      flank('flag', side, r.y + 60, 2.8);
      flank('torch', side * 0.6, up, 2.6);
      break;

    case 'ambush':
      put('chest_open', cx, up, 3.6);
      flank('web_a', side, r.y + 55, 2.8);
      put('bone', cx - 110, down, 2.4); put('skull', cx + 110, down - 4, 2.6);
      spot('chest', cx, up + 4, { tier: 1, locked: 0, trap: 1 });
      break;

    case 'boss':
      flank('banner', side * 1.2, r.y + 60, 3.2);
      flank('torch', side * 0.8, r.y + 90, 2.6);
      break;

    default: {
      // an ordinary fight room gets scatter, and sometimes a chest worth the
      // detour — a room with nothing in it is a room you resent walking into
      for (let i = 0; i < 3; i++) {
        const x = rnd(r.x + 80, r.x + r.w - 80), y = rnd(r.y + 90, r.y + r.h - 60);
        if (F.free(x, y, 30)) put(pick(['bone', 'skull', 'web_b', 'crate_a']), x, y, 2.2);
      }
      if (Math.random() < 0.45) {
        put('chest_shut', cx, down, 2.8);
        spot('chest', cx, down, { tier: 1, locked: 0 });
      }
      if (Math.random() < 0.22) spot('npc', cx + rnd(-160, 160), up, { role: 'wanderer' });
    }
  }
}

/* The tile grid, run-length encoded, for the client's wall renderer.

   The renderer needs to know what is solid *per tile*, not per merged
   rectangle: a rectangle is an arbitrary slice of a rock field, and drawing
   each one as a block with its own lit top edge and its own drop shadow is how
   the middle of solid rock ends up covered in bright seams. With the tile grid
   it can ask the only question that matters — is the neighbour floor? — and
   light the edges of the rock instead of the edges of the bookkeeping.

   First character is the value of the first run, then run lengths in base 36.
   A floor comes out around 4KB, sent once when the floor is generated. */
function packGrid(solid) {
  let out = solid[0] ? '1' : '0';
  let cur = solid[0], run = 0;
  for (let i = 0; i < solid.length; i++) {
    const v = solid[i] ? 1 : 0;
    if (v === cur) { run++; continue; }
    out += run.toString(36) + ',';
    cur = v; run = 1;
  }
  return out + run.toString(36);
}

module.exports = { buildFloor, dressRoom, packGrid, T, FLOOR, WALL, BIOMES };
