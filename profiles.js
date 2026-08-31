/* ===========================================================================
   Persistent player profiles — the "what carries over between runs" half of
   a roguelite. Stored as one JSON file, written debounced.

   There are no accounts: the browser generates a profile id and keeps it in
   localStorage. That is spoofable, which is fine for a co-op PvE game where
   the only person you could cheat is yourself.
   ======================================================================== */
'use strict';

const fs = require('fs');
const path = require('path');
const { UNLOCKS } = require('./data');

const DIR = process.env.BM_DATA_DIR || path.join(__dirname, 'data');
const FILE = path.join(DIR, 'profiles.json');
const MAX_PROFILES = 20000;

let store = Object.create(null);
let dirty = false;
let saveTimer = null;

function load() {
  try {
    const raw = fs.readFileSync(FILE, 'utf8');
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object') store = parsed;
  } catch (e) {
    if (e.code !== 'ENOENT') console.error('[profiles] could not read store:', e.message);
    store = Object.create(null);
  }
}

function save() {
  try {
    fs.mkdirSync(DIR, { recursive: true });
    const tmp = FILE + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(store));
    fs.renameSync(tmp, FILE);          // atomic-ish, so a crash cannot truncate it
  } catch (e) {
    console.error('[profiles] could not write store:', e.message);
  }
}

function touch() {
  dirty = true;
  if (saveTimer) return;
  saveTimer = setTimeout(() => {
    saveTimer = null;
    if (!dirty) return;
    dirty = false;
    save();
  }, 4000);
  if (saveTimer.unref) saveTimer.unref();
}

const validId = id => typeof id === 'string' && /^[A-Za-z0-9_-]{8,64}$/.test(id);

function blank() {
  // `notes` is the ledger: the lore you have actually found. It survives death
  // along with marks, because what you carry back out of a failed run should
  // include what you learned in it.
  return { marks: 0, unlocks: {}, runs: 0, wins: 0, bestRoom: 0, kills: 0, notes: [] };
}

function get(pid) {
  if (!validId(pid)) return blank();
  let p = store[pid];
  if (!p) {
    if (Object.keys(store).length >= MAX_PROFILES) return blank();
    p = store[pid] = blank();
    touch();
  }
  // heal any missing field from an older save
  const base = blank();
  for (const k of Object.keys(base)) if (p[k] === undefined) p[k] = base[k];
  return p;
}

// Marks are earned per room cleared, not by luck. The paper's trials found
// that currency which only drops randomly leaves early runs with nothing to
// show for them, which reads as unfair.
function award(pid, { rooms = 0, bosses = 0, won = false, kills = 0 } = {}) {
  if (!validId(pid)) return { gained: 0, profile: blank() };
  const p = get(pid);
  const gained = rooms * 2 + bosses * 10 + (won ? 25 : 0);
  p.marks += gained;
  p.runs += 1;
  if (won) p.wins += 1;
  p.kills += kills;
  if (rooms > p.bestRoom) p.bestRoom = rooms;
  touch();
  return { gained, profile: p };
}

function levelOf(profile, id) { return profile.unlocks[id] || 0; }

/* Record a note as found. Returns null if this profile already had it, so the
   caller can roll again rather than handing out a duplicate. */
function addNote(pid, noteId) {
  if (!validId(pid) || typeof noteId !== 'string') return null;
  const p = get(pid);
  if (!Array.isArray(p.notes)) p.notes = [];
  if (p.notes.includes(noteId)) return null;
  p.notes.push(noteId);
  touch();
  return p;
}

function costOf(id, nextLevel) {
  const u = UNLOCKS[id];
  if (!u) return null;
  if (nextLevel > u.costs.length) return null;
  return u.costs[nextLevel - 1];
}

function buy(pid, id) {
  if (!validId(pid)) return { ok: false, err: 'No profile.' };
  const u = UNLOCKS[id];
  if (!u) return { ok: false, err: 'Unknown unlock.' };
  const p = get(pid);
  const have = levelOf(p, id);
  if (have >= u.costs.length) return { ok: false, err: 'Already maxed.' };
  const cost = costOf(id, have + 1);
  if (p.marks < cost) return { ok: false, err: `Need ${cost} marks.` };
  p.marks -= cost;
  p.unlocks[id] = have + 1;
  touch();
  return { ok: true, profile: p, name: u.name, level: have + 1 };
}

// what the client needs to render the armoury
function view(profile) {
  return {
    marks: profile.marks,
    unlocks: profile.unlocks,
    runs: profile.runs,
    wins: profile.wins,
    bestRoom: profile.bestRoom,
    notes: profile.notes || [],
  };
}

function flush() { if (dirty) { dirty = false; save(); } }

load();
process.on('exit', flush);

module.exports = { get, award, buy, view, levelOf, costOf, addNote, flush };
