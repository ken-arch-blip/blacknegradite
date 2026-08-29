/* ===========================================================================
   BLACKMARK — content catalog. Agents, guns, protocols, enemies.
   Shared by the server (authoritative) and shipped to the client for UI text.
   ======================================================================== */
'use strict';

// ------------------------------------------------------------------- guns
// rpm = rounds per minute, spread in radians, speed in px/s
const WEAPONS = {
  classic: { id: 'classic', name: 'Classic', tier: 0, cost: 0, dmg: 13, rpm: 420, mag: 12, reload: 1.3, spread: 0.045, speed: 950, pellets: 1, auto: false, blurb: 'Free sidearm. Always in the bag.' },
  spectre: { id: 'spectre', name: 'Spectre', tier: 1, cost: 320, dmg: 11, rpm: 780, mag: 30, reload: 1.7, spread: 0.075, speed: 950, pellets: 1, auto: true, blurb: 'Fast SMG, sloppy at range.' },
  sheriff: { id: 'sheriff', name: 'Sheriff', tier: 1, cost: 400, dmg: 38, rpm: 190, mag: 6, reload: 1.9, spread: 0.018, speed: 1150, pellets: 1, auto: false, blurb: 'Heavy revolver. One shot, one problem solved.' },
  judge: { id: 'judge', name: 'Judge', tier: 2, cost: 620, dmg: 8, rpm: 320, mag: 7, reload: 2.4, spread: 0.24, speed: 820, pellets: 7, auto: true, blurb: 'Automatic shotgun. Get uncomfortably close.' },
  vandal: { id: 'vandal', name: 'Vandal', tier: 2, cost: 700, dmg: 22, rpm: 620, mag: 25, reload: 2.2, spread: 0.05, speed: 1100, pellets: 1, auto: true, blurb: 'The rifle. No excuses left.' },
  odin: { id: 'odin', name: 'Odin', tier: 3, cost: 900, dmg: 15, rpm: 820, mag: 60, reload: 3.2, spread: 0.095, speed: 1000, pellets: 1, auto: true, blurb: 'Sixty rounds of poor decision making.' },
  operator: { id: 'operator', name: 'Operator', tier: 3, cost: 950, dmg: 105, rpm: 48, mag: 5, reload: 3.4, spread: 0.004, speed: 1750, pellets: 1, auto: false, pierce: 2, blurb: 'Punches through two bodies. Miss and you die.' },
};
const WEAPON_LIST = Object.values(WEAPONS);

// ----------------------------------------------------------------- agents
// One signature ability on a cooldown, one ultimate charged by kills.
const AGENTS = {
  jett: {
    id: 'jett', name: 'DART', color: '#5aa9ff',
    hp: 90, shield: 50, speed: 1.12,
    ability: { name: 'Updraft', cd: 6, blurb: 'Blink forward. Briefly untouchable.' },
    ult: { name: 'Bladestorm', charge: 10, blurb: '7s: your gun fires piercing blades at double rate.' },
    blurb: 'Fastest body on the floor. Trade space for safety.',
  },
  sage: {
    id: 'sage', name: 'WARDEN', color: '#3fd6a8',
    hp: 130, shield: 50, speed: 0.94,
    ability: { name: 'Mend', cd: 11, blurb: 'Heal yourself and every ally nearby.' },
    ult: { name: 'Resurrection', charge: 12, blurb: 'Instantly pick up every downed ally at half health.' },
    blurb: 'The reason the squad gets to the boss at all.',
  },
  sova: {
    id: 'sova', name: 'SIGHT', color: '#8b7bf0',
    hp: 105, shield: 50, speed: 1.0,
    ability: { name: 'Recon', cd: 8, blurb: 'Pulse marks every enemy. Marked targets take +30%.' },
    ult: { name: 'Hunter\'s Fury', charge: 11, blurb: 'Three sweeping energy lines across the room.' },
    blurb: 'Nothing in the room gets to be a surprise.',
  },
  phoenix: {
    id: 'phoenix', name: 'EMBER', color: '#ff8a5c',
    hp: 115, shield: 50, speed: 1.0,
    ability: { name: 'Blaze', cd: 9, blurb: 'Lay a wall of fire. Burns them, heals you.' },
    ult: { name: 'Run It Back', charge: 10, blurb: '10s: the next time you go down, you come back here instead.' },
    blurb: 'Trades health like it grows back. It does.',
  },
};
const AGENT_LIST = Object.values(AGENTS);

// -------------------------------------------------------------- protocols
// Stacking run upgrades, offered three at a time. `apply` mutates player stats.
const PROTOCOLS = [
  { id: 'rapid', name: 'Overclock', rarity: 1, blurb: '+18% fire rate', max: 4, apply: p => { p.mods.rate *= 1.18; } },
  { id: 'punch', name: 'Hollow Point', rarity: 1, blurb: '+15% weapon damage', max: 4, apply: p => { p.mods.dmg *= 1.15; } },
  { id: 'mag', name: 'Extended Mag', rarity: 1, blurb: '+40% magazine size', max: 3, apply: p => { p.mods.mag *= 1.4; } },
  { id: 'reload', name: 'Quick Hands', rarity: 1, blurb: '-25% reload time', max: 3, apply: p => { p.mods.reload *= 0.75; } },
  { id: 'boots', name: 'Light Frame', rarity: 1, blurb: '+12% move speed', max: 3, apply: p => { p.mods.speed *= 1.12; } },
  { id: 'plate', name: 'Heavy Plate', rarity: 1, blurb: '+40 max shield', max: 4, apply: p => { p.maxShield += 40; p.shield += 40; } },
  { id: 'vitals', name: 'Vitals', rarity: 1, blurb: '+30 max health, heals 30', max: 4, apply: p => { p.maxHp += 30; p.hp = Math.min(p.maxHp, p.hp + 30); } },
  { id: 'crit', name: 'Weak Point', rarity: 2, blurb: '+12% crit chance (crits deal double)', max: 4, apply: p => { p.mods.crit += 0.12; } },
  { id: 'pierce', name: 'Rail Rounds', rarity: 2, blurb: 'Bullets pass through one extra enemy', max: 2, apply: p => { p.mods.pierce += 1; } },
  { id: 'vamp', name: 'Siphon', rarity: 2, blurb: 'Crits heal you for 4', max: 3, apply: p => { p.mods.vamp += 4; } },
  { id: 'cool', name: 'Cold Circuit', rarity: 2, blurb: '-25% ability cooldown', max: 3, apply: p => { p.mods.cd *= 0.75; } },
  { id: 'charge', name: 'Signal Boost', rarity: 2, blurb: 'Ultimate charges 35% faster', max: 3, apply: p => { p.mods.ult *= 1.35; } },
  { id: 'regen', name: 'Nanoweave', rarity: 2, blurb: 'Shield regenerates twice as fast', max: 2, apply: p => { p.mods.shieldRegen *= 2; } },
  { id: 'thorn', name: 'Backlash', rarity: 2, blurb: 'Taking a hit fires 6 rounds back out', max: 2, apply: p => { p.mods.thorns += 1; } },
  { id: 'double', name: 'Twin Barrel', rarity: 3, blurb: 'Fire one extra round per shot, wider spread', max: 2, apply: p => { p.mods.extra += 1; p.mods.spread += 0.03; } },
  { id: 'bounty', name: 'Bounty Chip', rarity: 3, blurb: '+50% credits from kills', max: 3, apply: p => { p.mods.greed *= 1.5; } },
  { id: 'phase', name: 'Phase Step', rarity: 3, blurb: 'Ability grants 1s of invulnerability', max: 1, apply: p => { p.mods.phase = 1; } },
  { id: 'exec', name: 'Executioner', rarity: 3, blurb: 'Deal +45% damage to enemies below 30% health', max: 2, apply: p => { p.mods.exec += 0.45; } },
];

// ------------------------------------------------------------- meta / hub
// What carries over between runs. A roguelike keeps nothing; a roguelite is
// defined by this table existing at all.
const UNLOCKS = {
  agent_sage: {
    id: 'agent_sage', kind: 'agent', agent: 'sage', name: 'Recruit WARDEN',
    costs: [20], blurb: 'Unlock the medic. Most health, revives the squad.',
  },
  agent_sova: {
    id: 'agent_sova', kind: 'agent', agent: 'sova', name: 'Recruit SIGHT',
    costs: [35], blurb: 'Unlock the scout. Marks every enemy in the room.',
  },
  agent_phoenix: {
    id: 'agent_phoenix', kind: 'agent', agent: 'phoenix', name: 'Recruit EMBER',
    costs: [50], blurb: 'Unlock the firestarter. Trades health and gets it back.',
  },
  plating: {
    id: 'plating', kind: 'stat', name: 'Reinforced Plating', costs: [12, 22, 36],
    blurb: '+12 max shield per level',
    apply: (p, n) => { p.maxShield += 12 * n; p.shield = p.maxShield; },
  },
  rations: {
    id: 'rations', kind: 'stat', name: 'Field Rations', costs: [12, 22, 36],
    blurb: '+12 max health per level',
    apply: (p, n) => { p.maxHp += 12 * n; p.hp = p.maxHp; },
  },
  requisition: {
    id: 'requisition', kind: 'stat', name: 'Requisition', costs: [10, 18, 28],
    blurb: '+70 starting credits per level',
    apply: (p, n) => { p.credits += 70 * n; },
  },
  sidearm: {
    id: 'sidearm', kind: 'stat', name: 'Sidearm Licence', costs: [45],
    blurb: 'Start every run with the Spectre instead of the Classic',
    apply: (p) => { p.weapon = 'spectre'; },
  },
  contingency: {
    id: 'contingency', kind: 'stat', name: 'Contingency', costs: [60],
    blurb: 'Start every run with one protocol already online',
    apply: null,          // handled at run start, it needs the protocol roll
  },
};
const UNLOCK_LIST = Object.values(UNLOCKS);
const FREE_AGENT = 'jett';

// ---------------------------------------------------------------- enemies
const ENEMIES = {
  grunt: { id: 'grunt', hp: 42, r: 15, speed: 92, contact: 0, fireCd: 1.7, range: 560, keep: 300, bullet: { dmg: 11, speed: 340, r: 5 }, credits: 12, color: '#c05a5a' },
  rusher: { id: 'rusher', hp: 34, r: 13, speed: 205, contact: 16, fireCd: 0, range: 0, keep: 0, credits: 10, color: '#e0703c' },
  spitter: { id: 'spitter', hp: 62, r: 18, speed: 48, contact: 0, fireCd: 2.3, range: 640, keep: 420, spread: 3, bullet: { dmg: 10, speed: 300, r: 6 }, credits: 16, color: '#9c5ac0' },
  drone: { id: 'drone', hp: 28, r: 12, speed: 160, contact: 0, fireCd: 0.85, range: 480, keep: 260, strafe: 1, bullet: { dmg: 7, speed: 400, r: 4 }, credits: 12, color: '#4fa3c7' },
  brute: { id: 'brute', hp: 165, r: 26, speed: 74, contact: 22, fireCd: 2.6, range: 520, keep: 0, bullet: { dmg: 18, speed: 260, r: 11 }, credits: 34, color: '#b8863c' },
};

module.exports = {
  WEAPONS, WEAPON_LIST, AGENTS, AGENT_LIST, PROTOCOLS, ENEMIES,
  UNLOCKS, UNLOCK_LIST, FREE_AGENT,
};
