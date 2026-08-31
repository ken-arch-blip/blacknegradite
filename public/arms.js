/* ===========================================================================
   Weapons and loose items, drawn from the packed sheets.

   Two things this has to get right that a generic sprite blitter does not:

     the grip     A gun is held by its grip and a blade by its pommel, and
                  neither of those is the middle of the image. Rotating about
                  the centre makes a rifle pivot around its magazine and a
                  greataxe orbit its own head. Every sprite carries the anchor
                  it was measured with, so the hand goes in the right place.

     the muzzle   A round leaves an AWP forty pixels further out than it leaves
                  a 1911. Firing every gun from the player's chest is why the
                  old code art read as "a rectangle stuck to a ball" — the
                  flash has to come out of the actual barrel.

   Sheets are built by tools/build_art.py; artpack.js is its output.
   ======================================================================== */
'use strict';

const Arms = {
  ready: false,
  guns: null, blades: null, items: null,

  load() {
    const one = (src) => new Promise(res => {
      const im = new Image();
      im.onload = () => res(im);
      im.onerror = () => res(null);
      im.src = src;
    });
    return Promise.all([
      one('assets/guns.png'), one('assets/blades.png'), one('assets/items.png'),
    ]).then(([g, b, i]) => {
      Arms.guns = g; Arms.blades = b; Arms.items = i;
      Arms.ready = !!(g && b && i && window.ART);
      return Arms.ready;
    });
  },

  gun(id) { return (Arms.ready && ART.guns.items[id]) || null; },
  blade(id) { return (Arms.ready && ART.blades.items[id]) || null; },
  has(id) { return !!(Arms.gun(id) || Arms.blade(id)); },

  /* ---------------------------------------------------------------- guns
     `hx, hy` is the hand, in the caller's already-translated space. The gun is
     drawn pointing along `ang`; aiming left flips it about the barrel line so
     it never hangs upside down. Returns the muzzle offset from the hand, in
     the same space, so the caller can put the flash where the barrel ends. */
  drawGun(ctx, id, hx, hy, ang, scale) {
    const a = Arms.gun(id);
    if (!a) return null;
    const s = scale || 1.5;
    const flip = Math.abs(ang) > Math.PI / 2;
    ctx.save();
    ctx.translate(hx, hy);
    ctx.rotate(ang);
    if (flip) ctx.scale(1, -1);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(Arms.guns, a.x, a.y, a.w, a.h,
      -a.grip[0] * s, -a.grip[1] * s, a.w * s, a.h * s);
    ctx.imageSmoothingEnabled = true;
    ctx.restore();
    return Arms.muzzle(id, ang, s);
  },

  // where the barrel ends, relative to the hand
  muzzle(id, ang, scale) {
    const a = Arms.gun(id);
    if (!a) return null;
    const s = scale || 1.5;
    const flip = Math.abs(ang) > Math.PI / 2;
    const lx = (a.muzzle[0] - a.grip[0]) * s;
    const ly = (a.muzzle[1] - a.grip[1]) * s * (flip ? -1 : 1);
    const c = Math.cos(ang), sn = Math.sin(ang);
    return { x: lx * c - ly * sn, y: lx * sn + ly * c, a: ang };
  },

  /* -------------------------------------------------------------- blades
     The pack draws every blade pointing up, so held art is the sprite turned
     a quarter turn onto the aim. `len` is how long it should read on screen —
     the game already derives that from the weapon's reach, which is what keeps
     a spear looking like a spear. */
  drawBlade(ctx, id, hx, hy, ang, len, flip) {
    const a = Arms.blade(id);
    if (!a) return false;
    const s = Math.max(0.6, len / Math.max(8, a.len));
    ctx.save();
    ctx.translate(hx, hy);
    ctx.rotate(ang + Math.PI / 2);       // sprite points up, aim points right
    if (flip) ctx.scale(-1, 1);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(Arms.blades, a.x, a.y, a.w, a.h,
      -a.grip[0] * s, -a.grip[1] * s, a.w * s, a.h * s);
    ctx.imageSmoothingEnabled = true;
    ctx.restore();
    return true;
  },

  /* ---------------------------------------------------------------- flat
     For the floor, the shop and the results screen: the weapon lying still,
     centred on the point given, at a readable size. */
  drawFlat(ctx, id, x, y, size, ang) {
    const g = Arms.gun(id), b = Arms.blade(id);
    const a = g || b;
    if (!a) return false;
    const img = g ? Arms.guns : Arms.blades;
    const s = g ? size / a.w : size / Math.max(8, a.len);
    ctx.save();
    ctx.translate(x, y);
    if (ang) ctx.rotate(ang);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(img, a.x, a.y, a.w, a.h, -a.w * s / 2, -a.h * s / 2, a.w * s, a.h * s);
    ctx.imageSmoothingEnabled = true;
    ctx.restore();
    return true;
  },

  /* --------------------------------------------------------------- items
     One row per kind, frames across. `t` is seconds; anything with more than
     one frame spins on its own clock so two coins on the floor are never in
     lockstep, which is what makes a pile of loot look alive. */
  drawItem(ctx, row, x, y, scale, t, phase) {
    if (!Arms.ready) return false;
    const r = ART.items.rows[row];
    if (!r) return false;
    const cw = ART.items.cw, ch = ART.items.ch;
    const f = r.n > 1 ? Math.floor((t * 10 + (phase || 0)) % r.n) : 0;
    const s = scale || 2;
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(Arms.items, f * cw, r.y, cw, ch,
      x - cw * s / 2, y - ch * s / 2, cw * s, ch * s);
    ctx.imageSmoothingEnabled = true;
    return true;
  },

  // frame count for a row, so callers can drive one-shot animations
  frames(row) {
    const r = Arms.ready && ART.items.rows[row];
    return r ? r.n : 0;
  },
};

window.Arms = Arms;
