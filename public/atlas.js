/* ===========================================================================
   Sprite atlas — 0x72 DungeonTileset II (v1.7).
   Coordinates come straight from the official tile_list_v1.7 index, so the
   real 512x512 atlas drops in at public/assets/tileset.png and everything
   lines up. If the file is missing the game falls back to the code art.
   ======================================================================== */
'use strict';

const ATLAS_SRC = 'assets/tileset.png';

// name: [x, y, w, h]
const T = {
  // ---------------------------------------------------------------- floor
  floor_1: [16, 64, 16, 16], floor_2: [32, 64, 16, 16], floor_3: [48, 64, 16, 16],
  floor_4: [16, 80, 16, 16], floor_5: [32, 80, 16, 16], floor_6: [48, 80, 16, 16],
  floor_7: [16, 96, 16, 16], floor_8: [32, 96, 16, 16],
  floor_ladder: [48, 96, 16, 16], floor_stairs: [80, 192, 16, 16], hole: [96, 144, 16, 16],
  floor_spikes_anim_f0: [16, 192, 16, 16], floor_spikes_anim_f1: [32, 192, 16, 16],
  floor_spikes_anim_f2: [48, 192, 16, 16], floor_spikes_anim_f3: [64, 192, 16, 16],

  // ----------------------------------------------------------------- wall
  wall_top_left: [16, 0, 16, 16], wall_top_mid: [32, 0, 16, 16], wall_top_right: [48, 0, 16, 16],
  wall_left: [16, 16, 16, 16], wall_mid: [32, 16, 16, 16], wall_right: [48, 16, 16, 16],
  wall_banner_red: [16, 32, 16, 16], wall_banner_blue: [32, 32, 16, 16],
  wall_banner_green: [16, 48, 16, 16], wall_banner_yellow: [32, 48, 16, 16],
  wall_hole_1: [48, 32, 16, 16], wall_hole_2: [48, 48, 16, 16],
  wall_goo: [64, 80, 16, 16], wall_goo_base: [64, 96, 16, 16],
  edge_down: [96, 128, 16, 16],
  column: [80, 80, 16, 48], column_wall: [96, 80, 16, 48],

  wall_outer_top_left: [0, 136, 16, 16], wall_outer_top_right: [16, 136, 16, 16],
  wall_outer_mid_left: [0, 152, 16, 16], wall_outer_mid_right: [16, 152, 16, 16],
  wall_outer_front_left: [0, 168, 16, 16], wall_outer_front_right: [16, 168, 16, 16],
  wall_edge_top_left: [31, 120, 16, 16], wall_edge_top_right: [48, 120, 16, 16],
  wall_edge_left: [32, 136, 16, 16], wall_edge_right: [48, 136, 16, 16],
  wall_edge_mid_left: [32, 152, 16, 16], wall_edge_mid_right: [48, 152, 16, 16],
  wall_edge_bottom_left: [32, 168, 16, 16], wall_edge_bottom_right: [48, 168, 16, 16],

  // fountains + torch-ish wall dressing
  wall_fountain_top_1: [64, 0, 16, 16], wall_fountain_top_2: [80, 0, 16, 16], wall_fountain_top_3: [96, 0, 16, 16],
  wall_fountain_mid_red_anim_f0: [64, 16, 16, 16], wall_fountain_mid_red_anim_f1: [80, 16, 16, 16], wall_fountain_mid_red_anim_f2: [96, 16, 16, 16],
  wall_fountain_basin_red_anim_f0: [64, 32, 16, 16], wall_fountain_basin_red_anim_f1: [80, 32, 16, 16], wall_fountain_basin_red_anim_f2: [96, 32, 16, 16],
  wall_fountain_mid_blue_anim_f0: [64, 48, 16, 16], wall_fountain_mid_blue_anim_f1: [80, 48, 16, 16], wall_fountain_mid_blue_anim_f2: [96, 48, 16, 16],
  wall_fountain_basin_blue_anim_f0: [64, 64, 16, 16], wall_fountain_basin_blue_anim_f1: [80, 64, 16, 16], wall_fountain_basin_blue_anim_f2: [96, 64, 16, 16],

  // ----------------------------------------------------------------- door
  doors_frame_left: [16, 240, 16, 32], doors_frame_right: [64, 240, 16, 32],
  doors_frame_top: [32, 224, 32, 16],
  doors_leaf_closed: [32, 240, 32, 32], doors_leaf_open: [80, 240, 32, 32],

  // ---------------------------------------------------------------- props
  crate: [288, 408, 16, 24], skull: [288, 432, 16, 16],
  chest_full_open_anim_f0: [304, 416, 16, 16],
  chest_empty_open_anim_f0: [304, 400, 16, 16],
  coin_anim_f0: [289, 385, 6, 7], coin_anim_f1: [297, 385, 6, 7],
  coin_anim_f2: [305, 385, 6, 7], coin_anim_f3: [313, 385, 6, 7],
  flask_red: [288, 352, 16, 16], flask_blue: [304, 352, 16, 16],
  flask_green: [320, 352, 16, 16], flask_yellow: [336, 352, 16, 16],
  flask_big_red: [288, 336, 16, 16], flask_big_blue: [304, 336, 16, 16],
  button_red_up: [16, 208, 16, 16], button_blue_up: [48, 208, 16, 16],
  lever_left: [80, 208, 16, 16],
  ui_heart_full: [289, 370, 13, 12], ui_heart_half: [305, 370, 13, 12], ui_heart_empty: [321, 370, 13, 12],

  // -------------------------------------------------------------- enemies
  goblin_idle_anim_f0: [368, 40, 16, 16], goblin_idle_anim_f1: [384, 40, 16, 16],
  goblin_idle_anim_f2: [400, 40, 16, 16], goblin_idle_anim_f3: [416, 40, 16, 16],
  goblin_run_anim_f0: [432, 40, 16, 16], goblin_run_anim_f1: [448, 40, 16, 16],
  goblin_run_anim_f2: [464, 40, 16, 16], goblin_run_anim_f3: [480, 40, 16, 16],

  imp_idle_anim_f0: [368, 64, 16, 16], imp_idle_anim_f1: [384, 64, 16, 16],
  imp_idle_anim_f2: [400, 64, 16, 16], imp_idle_anim_f3: [416, 64, 16, 16],
  imp_run_anim_f0: [432, 64, 16, 16], imp_run_anim_f1: [448, 64, 16, 16],
  imp_run_anim_f2: [464, 64, 16, 16], imp_run_anim_f3: [480, 64, 16, 16],

  skelet_idle_anim_f0: [368, 88, 16, 16], skelet_idle_anim_f1: [384, 88, 16, 16],
  skelet_idle_anim_f2: [400, 88, 16, 16], skelet_idle_anim_f3: [416, 88, 16, 16],
  skelet_run_anim_f0: [432, 88, 16, 16], skelet_run_anim_f1: [448, 88, 16, 16],
  skelet_run_anim_f2: [464, 88, 16, 16], skelet_run_anim_f3: [480, 88, 16, 16],

  orc_warrior_idle_anim_f0: [368, 177, 16, 23], orc_warrior_idle_anim_f1: [384, 177, 16, 23],
  orc_warrior_idle_anim_f2: [400, 177, 16, 23], orc_warrior_idle_anim_f3: [416, 177, 16, 23],
  orc_warrior_run_anim_f0: [432, 177, 16, 23], orc_warrior_run_anim_f1: [448, 177, 16, 23],
  orc_warrior_run_anim_f2: [464, 177, 16, 23], orc_warrior_run_anim_f3: [480, 177, 16, 23],

  necromancer_anim_f0: [368, 225, 16, 23], necromancer_anim_f1: [384, 225, 16, 23],
  necromancer_anim_f2: [400, 225, 16, 23], necromancer_anim_f3: [416, 225, 16, 23],

  ogre_idle_anim_f0: [16, 380, 32, 36], ogre_idle_anim_f1: [48, 380, 32, 36],
  ogre_idle_anim_f2: [80, 380, 32, 36], ogre_idle_anim_f3: [112, 380, 32, 36],
  ogre_run_anim_f0: [144, 380, 32, 36], ogre_run_anim_f1: [176, 380, 32, 36],
  ogre_run_anim_f2: [208, 380, 32, 36], ogre_run_anim_f3: [240, 380, 32, 36],
};

// Which sprite each enemy archetype wears, and how big to draw it.
// `foot` is how far the sprite's feet sit below the entity's centre.
const ENEMY_SPRITE = {
  grunt: { set: 'orc_warrior', anim: true, h: 46, foot: 0.62 },
  rusher: { set: 'goblin', anim: true, h: 38, foot: 0.60 },
  drone: { set: 'imp', anim: true, h: 34, foot: 0.55 },
  spitter: { set: 'necromancer', anim: false, h: 50, foot: 0.62 },
  brute: { set: 'ogre', anim: true, h: 86, foot: 0.60 },
  // the new archetypes wear the Pixel Poem characters; `pp` means "look this
  // one up in the second atlas rather than the 0x72 one"
  wisp: { pp: 'flame', h: 34, foot: 0.55 },
  cultist: { pp: 'cultist_a', h: 46, foot: 0.62 },
  revenant: { pp: 'bones_c', h: 52, foot: 0.62 },
};

// Which Pixel Poem character each class wears in the lobby preview.
const CLASS_SPRITE = {
  grunt: 'bones_a', swift: 'scout', heavy: 'bones_c',
  scout: 'ranger', warden: 'elder', reaver: 'cultist_a',
};

const FLOORS = ['floor_1', 'floor_2', 'floor_3', 'floor_4', 'floor_5', 'floor_6', 'floor_7', 'floor_8'];

const Atlas = {
  img: null,
  ready: false,
  failed: false,
  load() {
    return new Promise(resolve => {
      const im = new Image();
      im.onload = () => { Atlas.img = im; Atlas.ready = true; resolve(true); };
      im.onerror = () => { Atlas.failed = true; resolve(false); };
      im.src = ATLAS_SRC;
    });
  },
  has(name) { return Atlas.ready && !!T[name]; },
  // draw a tile with its top-left at (x,y), scaled by s
  draw(ctx, name, x, y, s) {
    const t = T[name];
    if (!t || !Atlas.ready) return false;
    ctx.drawImage(Atlas.img, t[0], t[1], t[2], t[3], x, y, t[2] * s, t[3] * s);
    return true;
  },
  // draw centred on (x,y) at a target height, optionally mirrored
  drawSprite(ctx, name, x, y, height, flip, footBias) {
    const t = T[name];
    if (!t || !Atlas.ready) return false;
    const s = height / t[3];
    const w = t[2] * s;
    ctx.save();
    ctx.translate(x, y + height * (footBias === undefined ? 0.5 : footBias) - height * 0.5);
    if (flip) ctx.scale(-1, 1);
    ctx.drawImage(Atlas.img, t[0], t[1], t[2], t[3], -w / 2, -height / 2, w, height);
    ctx.restore();
    return true;
  },
  frame(set, moving, t, anim) {
    const f = Math.floor(t * 12) % 4;
    if (!anim) return `${set}_anim_f${f}`;
    return `${set}_${moving ? 'run' : 'idle'}_anim_f${f}`;
  },
};

/* ---------------------------------------------------------------------------
   The second atlas: props and characters recovered from the Pixel Poem dungeon
   pack. Two sheets, both 16px cells, both optional — every caller checks first
   and the code art still stands in if they are missing.
   ------------------------------------------------------------------------ */
const Props = {
  img: null, chars: null, ready: false, charsReady: false,
  load() {
    const one = (src, key, flag) => new Promise(resolve => {
      const im = new Image();
      im.onload = () => { Props[key] = im; Props[flag] = true; resolve(true); };
      im.onerror = () => resolve(false);
      im.src = src;
    });
    return Promise.all([
      one('assets/props.png', 'img', 'ready'),
      one('assets/chars.png', 'chars', 'charsReady'),
    ]).then(r => r[0] || r[1]);
  },
  // draw a 16x16 prop centred on (x, y) at scale s
  draw(ctx, name, x, y, s) {
    if (!Props.ready || !window.PP) return false;
    const c = PP.props[name];
    if (!c) return false;
    const w = 16 * s;
    ctx.drawImage(Props.img, c[0], c[1], 16, 16, Math.round(x - w / 2), Math.round(y - w / 2), w, w);
    return true;
  },
  // an animated prop: torch0..3, brazier0..3, candlelit0..3
  drawAnim(ctx, base, x, y, s, t) {
    return Props.draw(ctx, base + (Math.floor(t * 6) % 4), x, y, s);
  },
  drawChar(ctx, name, x, y, height, flip, t) {
    if (!Props.charsReady || !window.PP) return false;
    const f = Math.floor((t || 0) * 4) % 2;
    const c = PP.chars[name + f] || PP.chars[name + '0'];
    if (!c) return false;
    const s = height / 16;
    const w = 16 * s;
    ctx.save();
    ctx.translate(x, y);
    if (flip) ctx.scale(-1, 1);
    ctx.drawImage(Props.chars, c[0], c[1], 16, 16, -w / 2, -height / 2, w, height);
    ctx.restore();
    return true;
  },
  has(name) { return Props.ready && window.PP && !!PP.props[name]; },
  hasChar(name) { return Props.charsReady && window.PP && !!PP.chars[name + '0']; },
};

/* ---------------------------------------------------------------------------
   Weapon art. The sprites are drawn side-on with the grip at the left, so a
   held weapon is just the sprite rotated about the hand — which is why every
   entry carries a `grip` fraction rather than being centred. Getting that
   pivot right is the difference between a sword being held and a sword being
   glued to a circle.
   ------------------------------------------------------------------------ */
const Weapons = {
  img: null, ready: false,
  load() {
    return new Promise(resolve => {
      const im = new Image();
      im.onload = () => { Weapons.img = im; Weapons.ready = true; resolve(true); };
      im.onerror = () => resolve(false);
      im.src = 'assets/weapons.png';
    });
  },
  has(id) { return Weapons.ready && window.WEP_ART && !!WEP_ART[id]; },
  // draw held: (x, y) is the hand, `ang` the aim, `len` the on-screen length
  drawHeld(ctx, id, x, y, ang, len, flipY) {
    if (!Weapons.has(id)) return false;
    const a = WEP_ART[id];
    const s = len / a.w;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(ang);
    if (flipY) ctx.scale(1, -1);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(Weapons.img, a.x, a.y, a.w, a.h,
      -a.w * s * a.grip, -a.h * s / 2, a.w * s, a.h * s);
    ctx.imageSmoothingEnabled = true;
    ctx.restore();
    return true;
  },
  // draw flat, centred, for the floor and the shop
  drawIcon(ctx, id, x, y, len, ang) {
    if (!Weapons.has(id)) return false;
    const a = WEP_ART[id];
    const s = len / a.w;
    ctx.save();
    ctx.translate(x, y);
    if (ang) ctx.rotate(ang);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(Weapons.img, a.x, a.y, a.w, a.h,
      -a.w * s / 2, -a.h * s / 2, a.w * s, a.h * s);
    ctx.imageSmoothingEnabled = true;
    ctx.restore();
    return true;
  },
};
window.Weapons = Weapons;

window.Atlas = Atlas;
window.Props = Props;
window.ATLAS_TILES = T;
window.ENEMY_SPRITE = ENEMY_SPRITE;
window.CLASS_SPRITE = CLASS_SPRITE;
window.ATLAS_FLOORS = FLOORS;
