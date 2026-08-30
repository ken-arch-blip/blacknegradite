/* ===========================================================================
   BLACKMARK — content catalog. Classes, stats, perks, weapons, rooms, drops.
   Shared by the server (authoritative) and shipped to the client for UI text.

   The build system is the spine of the game now. Three ideas hold it up:

   1. STATS ARE SCARCE AND CAPPED PER CLASS. You cannot max everything, and a
      GRUNT can never be fast. That scarcity is what gives a build an identity
      rather than a score — the same reason NBA 2K's MyPlayer builder caps
      attributes against each other instead of handing out a flat pool.
   2. PERKS ARE GATED ON STATS. A perk you want tells you where to spend, so
      allocation is a plan instead of a shrug. (2K26 inverted this the same way:
      pick the badge, and the attribute minimums lock themselves in.)
   3. WEAPONS SCALE OFF DIFFERENT STATS. Heavy melee wants POWER, fast melee
      and guns want FINESSE. Dead Cells does this with Brutality/Tactics/
      Survival and it is why two runs with the same weapon can feel different.
   ======================================================================== */
'use strict';

/* ---------------------------------------------------------------- stats
   Five, deliberately. Fewer than five and builds converge; more and nobody
   reads them. Every one of these has to be felt within a room of play, so
   each maps to something you can see: numbers on screen, speed under hand,
   or how long you live. */
const STATS = {
  power:   { id: 'power',   name: 'POWER',   short: 'POW', color: '#e2624a', blurb: '+3% damage. Heavy weapons scale off this hardest.' },
  finesse: { id: 'finesse', name: 'FINESSE', short: 'FIN', color: '#e6b450', blurb: '+2.5% attack speed, +0.9% crit, faster reloads.' },
  vitality:{ id: 'vitality',name: 'VITALITY',short: 'VIT', color: '#3fd6a8', blurb: '+9 max health.' },
  guard:   { id: 'guard',   name: 'GUARD',   short: 'GRD', color: '#5aa9ff', blurb: '+7 max shield, and it comes back faster.' },
  tempo:   { id: 'tempo',   name: 'TEMPO',   short: 'TMP', color: '#8b7bf0', blurb: '+1.6% move speed, shorter cooldowns and dashes.' },
};
const STAT_KEYS = ['power', 'finesse', 'vitality', 'guard', 'tempo'];

// One place that turns a stat sheet into the numbers the simulation uses.
// The server owns this; the client calls it only to preview a build.
function deriveStats(cls, stats) {
  const s = k => Math.max(0, (stats && stats[k]) || 0);
  return {
    dmg:        1 + 0.030 * s('power'),
    heavyDmg:   1 + 0.045 * s('power'),     // melee with a wind-up
    rate:       1 + 0.025 * s('finesse'),
    crit:       0.009 * s('finesse'),
    reload:     1 / (1 + 0.030 * s('finesse')),
    maxHp:      (cls ? cls.hp : 100) + 9 * s('vitality'),
    maxShield:  (cls ? cls.shield : 40) + 7 * s('guard'),
    shieldRegen:1 + 0.040 * s('guard'),
    speed:      (cls ? cls.speed : 1) * (1 + 0.016 * s('tempo')),
    cd:         1 / (1 + 0.030 * s('tempo')),
    dashCd:     Math.max(0.55, 1.6 - 0.045 * s('tempo')),
  };
}

const STAT_MIN = 1;          // nothing starts at zero; a zero stat is a bug magnet
const STAT_MAX = 20;         // hard ceiling before class caps
const START_POINTS = 8;      // spend at creation
const POINTS_PER_LEVEL = 2;
const XP_PER_LEVEL = 100;    // marks earned also feed levels 1:1

/* -------------------------------------------------------------- classes
   Six archetypes. The `caps` are the whole design: they are what stops every
   build drifting toward the same safe middle. A GRUNT tops out at 6 TEMPO no
   matter how many levels you pour in, so if you want to move you play someone
   else — and that is the choice the builder is actually asking you to make. */
const CLASSES = {
  grunt: {
    id: 'grunt', name: 'GRUNT', color: '#b8863c', sprite: 'bones_a',
    hp: 130, shield: 60, speed: 0.92,
    base:  { power: 6, finesse: 3, vitality: 8, guard: 7, tempo: 2 },
    caps:  { power: 16, finesse: 11, vitality: 20, guard: 20, tempo: 6 },
    affinity: 'melee',
    ability: { name: 'Bulwark', cd: 9, blurb: 'Plant a shield. Blocks fire from the front for 4s.' },
    ult: { name: 'Hold the Line', charge: 10, blurb: '8s: you cannot be moved and take 60% less damage.' },
    blurb: 'Walks in first, walks out last. Slow as a door.',
  },
  swift: {
    id: 'swift', name: 'SWIFT', color: '#5aa9ff', sprite: 'scout',
    hp: 88, shield: 45, speed: 1.16,
    base:  { power: 3, finesse: 7, vitality: 4, guard: 3, tempo: 9 },
    caps:  { power: 11, finesse: 18, vitality: 10, guard: 10, tempo: 20 },
    affinity: 'any',
    ability: { name: 'Blink', cd: 5, blurb: 'Dash through anything. Untouchable while moving.' },
    ult: { name: 'Afterimage', charge: 9, blurb: '7s: every dash leaves a copy that fires with you.' },
    blurb: 'Never where the bullet went. Dies if that stops being true.',
  },
  heavy: {
    id: 'heavy', name: 'HEAVY', color: '#e2624a', sprite: 'bones_c',
    hp: 120, shield: 50, speed: 0.9,
    base:  { power: 9, finesse: 3, vitality: 7, guard: 4, tempo: 2 },
    caps:  { power: 20, finesse: 10, vitality: 16, guard: 13, tempo: 7 },
    affinity: 'melee',
    ability: { name: 'Quake', cd: 8, blurb: 'Slam the floor. Knocks back and staggers everything near.' },
    ult: { name: 'Overkill', charge: 11, blurb: '8s: every hit explodes.' },
    blurb: 'One swing, one funeral. Getting there is the hard part.',
  },
  scout: {
    id: 'scout', name: 'SCOUT', color: '#e6b450', sprite: 'ranger',
    hp: 96, shield: 45, speed: 1.04,
    base:  { power: 4, finesse: 9, vitality: 4, guard: 3, tempo: 6 },
    caps:  { power: 12, finesse: 20, vitality: 11, guard: 11, tempo: 16 },
    affinity: 'gun',
    ability: { name: 'Mark', cd: 8, blurb: 'Pulse tags every enemy. Tagged targets take +30%.' },
    ult: { name: 'Killing Floor', charge: 10, blurb: 'Three sweeping energy lines across the room.' },
    blurb: 'Nothing in the room gets to be a surprise.',
  },
  warden: {
    id: 'warden', name: 'WARDEN', color: '#3fd6a8', sprite: 'elder',
    hp: 112, shield: 70, speed: 0.96,
    base:  { power: 3, finesse: 5, vitality: 6, guard: 9, tempo: 3 },
    caps:  { power: 11, finesse: 14, vitality: 16, guard: 20, tempo: 10 },
    affinity: 'gun',
    ability: { name: 'Mend', cd: 10, blurb: 'Heal yourself and every ally nearby.' },
    ult: { name: 'Second Watch', charge: 12, blurb: 'Instantly pick up every downed ally at half health.' },
    blurb: 'The reason the squad gets to the boss at all.',
  },
  reaver: {
    id: 'reaver', name: 'REAVER', color: '#c05ad0', sprite: 'cultist_a',
    hp: 92, shield: 20, speed: 1.10,
    base:  { power: 8, finesse: 6, vitality: 4, guard: 1, tempo: 7 },
    caps:  { power: 20, finesse: 16, vitality: 12, guard: 5, tempo: 18 },
    affinity: 'melee',
    ability: { name: 'Rush', cd: 6, blurb: 'Dash forward and cut everything you pass through.' },
    ult: { name: 'Red Harvest', charge: 10, blurb: '9s: kills heal you and reset your dash.' },
    blurb: 'Almost no shield. Heals by killing. Do the maths.',
  },
};
const CLASS_LIST = Object.values(CLASSES);
const FREE_CLASSES = ['grunt', 'swift'];   // the rest are bought with marks

/* ---------------------------------------------------------------- perks
   Gated on stats, which is what makes the stat screen a plan instead of a
   shrug: you pick the perk you want and it tells you where the points go.
   `req` is the stat floor. `tier` is cost in perk slots. */
const PERKS = {
  // --- power
  cleave:    { id: 'cleave',    name: 'Cleave',        tier: 1, req: { power: 6 },    blurb: 'Melee arcs hit 2 extra targets.' },
  crush:     { id: 'crush',     name: 'Crush',         tier: 1, req: { power: 8 },    blurb: '+25% damage to anything that is not moving.' },
  sunder:    { id: 'sunder',    name: 'Sunder',        tier: 2, req: { power: 12 },   blurb: 'Hits strip 10 shield before they touch health.' },
  overkill:  { id: 'overkill',  name: 'Overkill',      tier: 2, req: { power: 15 },   blurb: 'Killing blows explode for 40% of the hit.' },
  // --- finesse
  quickdraw: { id: 'quickdraw', name: 'Quickdraw',     tier: 1, req: { finesse: 5 },  blurb: '-30% reload, and swapping is instant.' },
  weakpoint: { id: 'weakpoint', name: 'Weak Point',    tier: 1, req: { finesse: 7 },  blurb: '+10% crit chance.' },
  ramp:      { id: 'ramp',      name: 'Ramp',          tier: 2, req: { finesse: 11 }, blurb: 'Each consecutive hit on one target adds +8% damage, to +40%.' },
  doubletap: { id: 'doubletap', name: 'Double Tap',    tier: 2, req: { finesse: 14 }, blurb: 'Crits fire a free second shot.' },
  // --- vitality
  thickskin: { id: 'thickskin', name: 'Thick Skin',    tier: 1, req: { vitality: 5 }, blurb: '-12% damage taken.' },
  secondwind:{ id: 'secondwind',name: 'Second Wind',   tier: 1, req: { vitality: 8 }, blurb: 'Clearing a room heals 25.' },
  laststand: { id: 'laststand', name: 'Last Stand',    tier: 2, req: { vitality: 12 },blurb: 'Below 30% health you deal +35%.' },
  refuse:    { id: 'refuse',    name: 'Refuse to Die', tier: 3, req: { vitality: 16 },blurb: 'Once per room, a killing blow leaves you at 1 health.' },
  // --- guard
  bulwark:   { id: 'bulwark',   name: 'Bulwark',       tier: 1, req: { guard: 5 },    blurb: 'Shield regenerates 2x faster.' },
  deflect:   { id: 'deflect',   name: 'Deflect',       tier: 1, req: { guard: 7 },    blurb: '15% chance to take no damage at all.' },
  backlash:  { id: 'backlash',  name: 'Backlash',      tier: 2, req: { guard: 11 },   blurb: 'Losing shield fires 8 rounds back out.' },
  aegis:     { id: 'aegis',     name: 'Aegis',         tier: 3, req: { guard: 15 },   blurb: 'Full shield means the first hit of any room is free.' },
  // --- tempo
  lightfoot: { id: 'lightfoot', name: 'Light Foot',    tier: 1, req: { tempo: 5 },    blurb: '+14% move speed.' },
  coldcircuit:{id: 'coldcircuit',name:'Cold Circuit',  tier: 1, req: { tempo: 7 },    blurb: '-25% ability cooldown.' },
  momentum:  { id: 'momentum',  name: 'Momentum',      tier: 2, req: { tempo: 11 },   blurb: 'Moving builds damage, up to +30% at full speed.' },
  phasestep: { id: 'phasestep', name: 'Phase Step',    tier: 3, req: { tempo: 15 },   blurb: 'Dashing grants 1s of invulnerability and resets on a kill.' },
  // --- hybrid, the expensive interesting ones
  siphon:    { id: 'siphon',    name: 'Siphon',        tier: 2, req: { power: 8, tempo: 8 },     blurb: 'Melee hits heal 3.' },
  duelist:   { id: 'duelist',   name: 'Duelist',       tier: 3, req: { finesse: 12, tempo: 12 }, blurb: '+45% damage when only one enemy is near you.' },
  fortress:  { id: 'fortress',  name: 'Fortress',      tier: 3, req: { vitality: 12, guard: 12 },blurb: 'Standing still for 1s halves incoming damage.' },
};
const PERK_LIST = Object.values(PERKS);
const PERK_SLOTS = 4;        // how many you can carry, before unlocks

/* -------------------------------------------------------------- weapons
   Two families, one primary slot: you take a gun or you take a blade.
   Melee trades reach for damage, no ammo, and a dash that closes ground, which
   is the balance answer to "why would I ever walk into a bullet hell". */

// Guns. rpm = rounds per minute, spread in radians, speed in px/s.
const GUNS = {
  classic:  { id: 'classic',  name: 'Classic',    kind: 'gun', tier: 0, cost: 0,   scale: 'finesse', dmg: 13, rpm: 420, mag: 12, reload: 1.3, spread: 0.045, speed: 950, pellets: 1, auto: false, blurb: 'Free sidearm. Always in the bag.' },
  hornet:   { id: 'hornet',   name: 'Hornet',     kind: 'gun', tier: 1, cost: 300, scale: 'finesse', dmg: 10, rpm: 900, mag: 18, reload: 1.4, spread: 0.05,  speed: 1000, pellets: 1, auto: false, burst: 3, blurb: 'Three-round burst. Rewards a steady hand.' },
  spectre:  { id: 'spectre',  name: 'Spectre',    kind: 'gun', tier: 1, cost: 320, scale: 'finesse', dmg: 11, rpm: 780, mag: 30, reload: 1.7, spread: 0.075, speed: 950, pellets: 1, auto: true,  blurb: 'Fast SMG, sloppy at range.' },
  sheriff:  { id: 'sheriff',  name: 'Sheriff',    kind: 'gun', tier: 1, cost: 400, scale: 'power',   dmg: 38, rpm: 190, mag: 6,  reload: 1.9, spread: 0.018, speed: 1150, pellets: 1, auto: false, blurb: 'Heavy revolver. One shot, one problem solved.' },
  judge:    { id: 'judge',    name: 'Judge',      kind: 'gun', tier: 2, cost: 620, scale: 'power',   dmg: 8,  rpm: 320, mag: 7,  reload: 2.4, spread: 0.24,  speed: 820, pellets: 7, auto: true,  blurb: 'Automatic shotgun. Get uncomfortably close.' },
  vandal:   { id: 'vandal',   name: 'Vandal',     kind: 'gun', tier: 2, cost: 700, scale: 'finesse', dmg: 22, rpm: 620, mag: 25, reload: 2.2, spread: 0.05,  speed: 1100, pellets: 1, auto: true,  blurb: 'The rifle. No excuses left.' },
  recurve:  { id: 'recurve',  name: 'Recurve',    kind: 'gun', tier: 2, cost: 680, scale: 'power',   dmg: 46, rpm: 150, mag: 1,  reload: 0.9, spread: 0.01,  speed: 1250, pellets: 1, auto: false, pierce: 2, charge: 0.45, blurb: 'Draw to full for a shaft that goes through three.' },
  odin:     { id: 'odin',     name: 'Odin',       kind: 'gun', tier: 3, cost: 900, scale: 'finesse', dmg: 15, rpm: 820, mag: 60, reload: 3.2, spread: 0.095, speed: 1000, pellets: 1, auto: true,  blurb: 'Sixty rounds of poor decision making.' },
  operator: { id: 'operator', name: 'Operator',   kind: 'gun', tier: 3, cost: 950, scale: 'power',   dmg: 105, rpm: 48, mag: 5,  reload: 3.4, spread: 0.004, speed: 1750, pellets: 1, auto: false, pierce: 2, blurb: 'Punches through two bodies. Miss and you die.' },
};

/* Melee. Timing is in seconds and follows windup -> active -> recovery, with a
   combo window hanging off the end of the active frames. That structure is the
   one thing every good melee system shares: the wind-up is the telegraph, the
   active frames are the promise, and the recovery is what you pay for missing.

   arc    swing width in radians       reach  px from body centre
   wind   telegraph before it bites    act    how long the arc is live
   rec    lockout after                cmb    window to chain the next hit
   steps  damage multiplier per hit in the combo — the last one always hurts */
const BLADES = {
  shortblade: { id: 'shortblade', name: 'Short Blade', kind: 'melee', tier: 0, cost: 0,   scale: 'finesse', dmg: 26, arc: 1.5, reach: 62, wind: 0.06, act: 0.09, rec: 0.16, cmb: 0.34, steps: [1, 1.1, 1.45], knock: 90,  lunge: 46, blurb: 'Free steel. Three quick cuts, nothing fancy.' },
  katana:     { id: 'katana',     name: 'Katana',      kind: 'melee', tier: 2, cost: 660, scale: 'finesse', dmg: 31, arc: 1.7, reach: 74, wind: 0.05, act: 0.08, rec: 0.14, cmb: 0.38, steps: [1, 1.15, 1.6], knock: 80, lunge: 96, ramp: 0.09, blurb: 'Each cut in a chain hits harder. The third one ends people.' },
  twinfangs:  { id: 'twinfangs',  name: 'Twin Fangs',  kind: 'melee', tier: 1, cost: 380, scale: 'finesse', dmg: 15, arc: 1.2, reach: 50, wind: 0.03, act: 0.07, rec: 0.10, cmb: 0.30, steps: [1, 1, 1.2, 1.5], knock: 46, lunge: 40, behind: 1.8, blurb: 'Fastest thing here. Doubles up from behind.' },
  spear:      { id: 'spear',      name: 'Spear',       kind: 'melee', tier: 1, cost: 420, scale: 'power',   dmg: 34, arc: 0.55, reach: 128, wind: 0.10, act: 0.10, rec: 0.20, cmb: 0.36, steps: [1, 1.25], knock: 120, lunge: 130, line: 1, blurb: 'Thrusts through everything standing in the line.' },
  scythe:     { id: 'scythe',     name: 'Scythe',      kind: 'melee', tier: 2, cost: 700, scale: 'power',   dmg: 38, arc: 2.6, reach: 86, wind: 0.12, act: 0.11, rec: 0.22, cmb: 0.40, steps: [1, 1.35], knock: 110, lunge: 54, vamp: 4, blurb: 'Wide sweep. Every hit gives a little back.' },
  greataxe:   { id: 'greataxe',   name: 'Greataxe',    kind: 'melee', tier: 3, cost: 880, scale: 'power',   dmg: 62, arc: 3.0, reach: 92, wind: 0.20, act: 0.13, rec: 0.34, cmb: 0.44, steps: [1, 1.5], knock: 190, lunge: 60, cleave: 99, blurb: 'Cuts the whole arc at once. Commit or do not swing.' },
  warhammer:  { id: 'warhammer',  name: 'Warhammer',   kind: 'melee', tier: 3, cost: 920, scale: 'power',   dmg: 78, arc: 1.9, reach: 80, wind: 0.26, act: 0.12, rec: 0.40, cmb: 0,    steps: [1], knock: 320, lunge: 70, shock: 150, stun: 0.7, blurb: 'No combo. A shockwave, a stagger, and a hole in the floor.' },
  chainwhip:  { id: 'chainwhip',  name: 'Chain Whip',  kind: 'melee', tier: 2, cost: 740, scale: 'finesse', dmg: 24, arc: 0.9, reach: 176, wind: 0.09, act: 0.12, rec: 0.19, cmb: 0.38, steps: [1, 1.2, 1.4], knock: 60, lunge: 0, ignoreShield: 1, blurb: 'Longest reach in the vault, and shields do not stop it.' },
};

const WEAPONS = Object.assign({}, GUNS, BLADES);
const WEAPON_LIST = Object.values(WEAPONS);
const GUN_LIST = Object.values(GUNS);
const BLADE_LIST = Object.values(BLADES);
const STARTER = { gun: 'classic', melee: 'shortblade' };

/* ------------------------------------------------------------- protocols
   Stacking run upgrades, offered three at a time. Unchanged in spirit, but
   now written so they read for both weapon families. */
const PROTOCOLS = [
  { id: 'rapid',  name: 'Overclock',    rarity: 1, blurb: '+18% attack speed', max: 4, apply: p => { p.mods.rate *= 1.18; } },
  { id: 'punch',  name: 'Hollow Point', rarity: 1, blurb: '+15% weapon damage', max: 4, apply: p => { p.mods.dmg *= 1.15; } },
  { id: 'mag',    name: 'Extended Mag', rarity: 1, blurb: '+40% magazine (guns), +18% reach (blades)', max: 3, apply: p => { p.mods.mag *= 1.4; p.mods.reach *= 1.18; } },
  { id: 'reload', name: 'Quick Hands',  rarity: 1, blurb: '-25% reload and recovery', max: 3, apply: p => { p.mods.reload *= 0.75; } },
  { id: 'boots',  name: 'Light Frame',  rarity: 1, blurb: '+12% move speed', max: 3, apply: p => { p.mods.speed *= 1.12; } },
  { id: 'plate',  name: 'Heavy Plate',  rarity: 1, blurb: '+40 max shield', max: 4, apply: p => { p.maxShield += 40; p.shield += 40; } },
  { id: 'vitals', name: 'Vitals',       rarity: 1, blurb: '+30 max health, heals 30', max: 4, apply: p => { p.maxHp += 30; p.hp = Math.min(p.maxHp, p.hp + 30); } },
  { id: 'crit',   name: 'Weak Point',   rarity: 2, blurb: '+12% crit chance (crits deal double)', max: 4, apply: p => { p.mods.crit += 0.12; } },
  { id: 'pierce', name: 'Rail Rounds',  rarity: 2, blurb: 'Shots pass through one extra enemy; blades cleave one more', max: 2, apply: p => { p.mods.pierce += 1; p.mods.cleave += 1; } },
  { id: 'vamp',   name: 'Siphon',       rarity: 2, blurb: 'Crits heal you for 4', max: 3, apply: p => { p.mods.vamp += 4; } },
  { id: 'cool',   name: 'Cold Circuit', rarity: 2, blurb: '-25% ability cooldown', max: 3, apply: p => { p.mods.cd *= 0.75; } },
  { id: 'charge', name: 'Signal Boost', rarity: 2, blurb: 'Ultimate charges 35% faster', max: 3, apply: p => { p.mods.ult *= 1.35; } },
  { id: 'regen',  name: 'Nanoweave',    rarity: 2, blurb: 'Shield regenerates twice as fast', max: 2, apply: p => { p.mods.shieldRegen *= 2; } },
  { id: 'thorn',  name: 'Backlash',     rarity: 2, blurb: 'Taking a hit fires 6 rounds back out', max: 2, apply: p => { p.mods.thorns += 1; } },
  { id: 'reap',   name: 'Reaper\'s Due',rarity: 2, blurb: 'Melee hits heal 3', max: 3, apply: p => { p.mods.meleeVamp += 3; } },
  { id: 'double', name: 'Twin Barrel',  rarity: 3, blurb: 'One extra round per shot; blades swing a wider arc', max: 2, apply: p => { p.mods.extra += 1; p.mods.spread += 0.03; p.mods.arc *= 1.25; } },
  { id: 'bounty', name: 'Bounty Chip',  rarity: 3, blurb: '+50% credits from kills', max: 3, apply: p => { p.mods.greed *= 1.5; } },
  { id: 'phase',  name: 'Phase Step',   rarity: 3, blurb: 'Ability grants 1s of invulnerability', max: 1, apply: p => { p.mods.phase = 1; } },
  { id: 'exec',   name: 'Executioner',  rarity: 3, blurb: 'Deal +45% damage to enemies below 30% health', max: 2, apply: p => { p.mods.exec += 0.45; } },
];

/* ------------------------------------------------------------ room types
   Every door is a promise about what is behind it. The colour and the icon
   are the whole contract — you should be able to choose without reading.
   Gungeon locks its reward rooms behind a different path for the same reason:
   the choice only means something if you cannot have both. */
const ROOMS = {
  fight:     { id: 'fight',     name: 'Contested',  color: '#c9d1e2', icon: 'swords',  blurb: 'Enemies. Clear it to move on.' },
  elite:     { id: 'elite',     name: 'Elite',      color: '#e2483f', icon: 'skull',   blurb: 'One of them is much bigger. Pays much better.' },
  treasure:  { id: 'treasure',  name: 'Treasure',   color: '#e6b450', icon: 'chest',   blurb: 'A chest, no fight. Take it and go.' },
  shop:      { id: 'shop',      name: 'Supply',     color: '#3fd6a8', icon: 'coin',    blurb: 'Spend credits on guns, blades and repairs.' },
  forge:     { id: 'forge',     name: 'Forge',      color: '#ff8a5c', icon: 'anvil',   blurb: 'Upgrade one weapon a tier, or hammer an affix into it.' },
  curse:     { id: 'curse',     name: 'Curse',      color: '#a44fd0', icon: 'horn',    blurb: 'Take something permanent and bad for something permanent and good.' },
  rest:      { id: 'rest',      name: 'Rest',       color: '#5ad0d0', icon: 'flame',   blurb: 'Heal, and move your perks around for free.' },
  challenge: { id: 'challenge', name: 'Challenge',  color: '#ffd93b', icon: 'flag',    blurb: 'One rule, strictly enforced. Beat it for a lot.' },
  ambush:    { id: 'ambush',    name: 'Ambush',     color: '#8c2f2f', icon: 'web',     blurb: 'It looks like treasure. It is not, until you survive it.' },
  vault:     { id: 'vault',     name: 'Vault',      color: '#5aa9ff', icon: 'key',     blurb: 'Locked. Find a key first. Best loot on the floor.' },
  boss:      { id: 'boss',      name: 'Boss',       color: '#ffd93b', icon: 'eye',     blurb: 'It is already smiling.' },
};
const ROOM_LIST = Object.values(ROOMS);
// what a door can offer mid-floor, and how often — boss and fight are placed
// by the layout, not rolled
const DOOR_POOL = [
  ['fight', 30], ['elite', 12], ['treasure', 12], ['shop', 10],
  ['forge', 9], ['rest', 8], ['curse', 7], ['challenge', 6], ['ambush', 4], ['vault', 4],
];

/* -------------------------------------------------------------- challenges
   One rule each, checked by the server. Fail and the room still opens, you
   just do not get paid. */
const CHALLENGES = [
  { id: 'untouched', name: 'Untouched',  blurb: 'Clear the room without taking a single hit.', reward: 340 },
  { id: 'timed',     name: 'Against the Clock', blurb: 'Clear it in 30 seconds.', reward: 300, time: 30 },
  { id: 'blades',    name: 'Steel Only', blurb: 'No guns. Melee kills only.', reward: 320 },
  { id: 'glass',     name: 'Glass',      blurb: 'One health. Everything dies in one hit — including you.', reward: 460 },
  { id: 'nodash',    name: 'Planted',    blurb: 'No dashing, no abilities.', reward: 280 },
];

/* ------------------------------------------------------------------ curses
   A real cost for real power. The point is that you should have to think. */
const CURSES = [
  { id: 'brittle',  name: 'Brittle',   cost: '-40% max shield',        gain: '+30% damage',            apply: p => { p.maxShield = Math.round(p.maxShield * 0.6); p.mods.dmg *= 1.3; } },
  { id: 'frail',    name: 'Frail',     cost: '-30 max health',         gain: '+25% attack speed',      apply: p => { p.maxHp = Math.max(30, p.maxHp - 30); p.mods.rate *= 1.25; } },
  { id: 'greedy',   name: 'Greedy',    cost: 'Shops cost 60% more',    gain: '+80% credits from kills',apply: p => { p.mods.shopUp *= 1.6; p.mods.greed *= 1.8; } },
  { id: 'blind',    name: 'Blind',     cost: 'The room is darker',     gain: '+20% crit chance',       apply: p => { p.mods.crit += 0.2; p.mods.dark = 1; } },
  { id: 'heavyset', name: 'Leaden',    cost: '-18% move speed',        gain: '+45 max health',         apply: p => { p.mods.speed *= 0.82; p.maxHp += 45; p.hp += 45; } },
  { id: 'exposed',  name: 'Exposed',   cost: 'Shields never regenerate', gain: 'Kills heal 6',         apply: p => { p.mods.shieldRegen = 0; p.mods.vamp += 6; } },
];

/* ------------------------------------------------------------------ drops
   Rarity gates what a room can pay out with, so a Treasure room feels like
   one and an Ambush that you survived feels like a story. */
const RARITY = [
  { id: 0, name: 'Common',    color: '#c9d1e2' },
  { id: 1, name: 'Rare',      color: '#5aa9ff' },
  { id: 2, name: 'Epic',      color: '#a44fd0' },
  { id: 3, name: 'Legendary', color: '#e6b450' },
];

const DROPS = {
  health:   { id: 'health',   name: 'Field Kit',    rarity: 0, blurb: 'Heals 40.' },
  shield:   { id: 'shield',   name: 'Plate',        rarity: 0, blurb: 'Restores your shield.' },
  credits:  { id: 'credits',  name: 'Credits',      rarity: 0, blurb: 'Spending money.' },
  weapon:   { id: 'weapon',   name: 'Weapon',       rarity: 1, blurb: 'Swap your primary.' },
  protocol: { id: 'protocol', name: 'Protocol',     rarity: 2, blurb: 'A run upgrade, right now.' },
  key:      { id: 'key',      name: 'Vault Key',    rarity: 2, blurb: 'Opens one vault door on this floor.' },
  shard:    { id: 'shard',    name: 'Stat Shard',   rarity: 2, blurb: '+1 to one stat for the rest of the run.' },
  token:    { id: 'token',    name: 'Forge Token',  rarity: 3, blurb: 'One free upgrade at any forge.' },
};

/* ------------------------------------------------------------- meta / hub
   What carries over. Classes are bought once; everything else is a slider on
   how a fresh character starts. */
const UNLOCKS = {
  class_heavy:  { id: 'class_heavy',  kind: 'class', cls: 'heavy',  name: 'Recruit HEAVY',  costs: [30], blurb: 'Unlock the wrecker. Highest POWER ceiling in the game.' },
  class_scout:  { id: 'class_scout',  kind: 'class', cls: 'scout',  name: 'Recruit SCOUT',  costs: [35], blurb: 'Unlock the marksman. Highest FINESSE ceiling.' },
  class_warden: { id: 'class_warden', kind: 'class', cls: 'warden', name: 'Recruit WARDEN', costs: [45], blurb: 'Unlock the medic. Highest GUARD ceiling, revives the squad.' },
  class_reaver: { id: 'class_reaver', kind: 'class', cls: 'reaver', name: 'Recruit REAVER', costs: [60], blurb: 'Unlock the berserker. Almost no shield, heals by killing.' },
  plating:     { id: 'plating',     kind: 'stat', name: 'Reinforced Plating', costs: [12, 22, 36], blurb: '+12 max shield per level',
    apply: (p, n) => { p.maxShield += 12 * n; p.shield = p.maxShield; } },
  rations:     { id: 'rations',     kind: 'stat', name: 'Field Rations', costs: [12, 22, 36], blurb: '+12 max health per level',
    apply: (p, n) => { p.maxHp += 12 * n; p.hp = p.maxHp; } },
  requisition: { id: 'requisition', kind: 'stat', name: 'Requisition', costs: [10, 18, 28], blurb: '+70 starting credits per level',
    apply: (p, n) => { p.credits += 70 * n; } },
  armoury:     { id: 'armoury',     kind: 'stat', name: 'Armoury Access', costs: [45], blurb: 'Start every run with a tier-1 weapon of your family instead of the starter',
    apply: null },
  contingency: { id: 'contingency', kind: 'stat', name: 'Contingency', costs: [60], blurb: 'Start every run with one protocol already online',
    apply: null },
  perkslot:    { id: 'perkslot',    kind: 'stat', name: 'Deep Wiring', costs: [55, 90], blurb: '+1 perk slot per level',
    apply: null },
  training:    { id: 'training',    kind: 'stat', name: 'Training Regimen', costs: [40, 70, 110], blurb: '+2 build points per level, on every character',
    apply: null },
};
const UNLOCK_LIST = Object.values(UNLOCKS);

/* ---------------------------------------------------------------- enemies
   Damage is deliberately high against the player's pool: five or six hits and
   you are down, which is roughly where Soul Knight sits (its enemies do 1-5
   against a single-digit health bar, so almost anything can two-shot you).
   That is what makes a room tense rather than a chore.

   The tax on hitting that hard is that every hit has to be one you could have
   seen coming, so every ranged attack has a `wind`: a beat where the enemy
   stops, plants, and draws an aim line before it fires. The whole difficulty
   lives in that window. Take it away and this is unfair; leave it in and a
   good player walks out of a room untouched.

   `wind`  seconds of telegraph before a shot
   `tell`  seconds of wind-up before a contact charge   */
const ENEMIES = {
  grunt:   { id: 'grunt',   hp: 44,  r: 15, speed: 96,  contact: 0,  fireCd: 1.9,  wind: 0.45, range: 560, keep: 300,
             bullet: { dmg: 26, speed: 360, r: 6 },  credits: 12, color: '#c05a5a' },
  rusher:  { id: 'rusher',  hp: 32,  r: 13, speed: 215, contact: 30, tell: 0.4,    range: 0,   keep: 0,
             credits: 10, color: '#e0703c' },
  spitter: { id: 'spitter', hp: 58,  r: 18, speed: 46,  contact: 0,  fireCd: 2.4,  wind: 0.55, range: 640, keep: 420,
             spread: 3, bullet: { dmg: 18, speed: 320, r: 7 }, credits: 16, color: '#9c5ac0' },
  drone:   { id: 'drone',   hp: 26,  r: 12, speed: 165, contact: 0,  fireCd: 1.15, wind: 0.28, range: 480, keep: 260,
             strafe: 1, bullet: { dmg: 16, speed: 420, r: 5 },  credits: 12, color: '#4fa3c7' },
  // The brute was a bullet sponge that also hurt to stand near, which is the
  // worst combination there is: you could not kill it and you could not
  // ignore it. It is now half the health, hits much harder, and announces
  // every swing — a threat you read instead of a wall you chew through.
  brute:   { id: 'brute',   hp: 96,  r: 26, speed: 82,  contact: 34, tell: 0.6,    fireCd: 2.9, wind: 0.75, range: 520, keep: 0,
             bullet: { dmg: 32, speed: 300, r: 12 }, credits: 34, color: '#b8863c' },
  wisp:    { id: 'wisp',    hp: 28,  r: 12, speed: 195, contact: 24, tell: 0.3,    range: 0,   keep: 0,
             phasing: 1, credits: 14, color: '#6fd6ff' },
  cultist: { id: 'cultist', hp: 68,  r: 17, speed: 88,  contact: 0,  fireCd: 2.2,  wind: 0.6,  range: 600, keep: 360,
             spread: 5, arc: 1, bullet: { dmg: 20, speed: 300, r: 7 }, credits: 20, color: '#a44fd0' },
  revenant:{ id: 'revenant',hp: 110, r: 20, speed: 122, contact: 22, tell: 0.35,   fireCd: 1.6, wind: 0.4, range: 520, keep: 200,
             bullet: { dmg: 30, speed: 380, r: 8 },  credits: 30, color: '#d0c8b0' },
};

// Elites are a normal enemy with the dial turned up and a visible crown.
const ELITE = { hpMul: 6.5, dmgMul: 1.6, rMul: 1.5, speedMul: 0.85, credits: 140 };

module.exports = {
  STATS, STAT_KEYS, STAT_MIN, STAT_MAX, START_POINTS, POINTS_PER_LEVEL, XP_PER_LEVEL,
  deriveStats,
  CLASSES, CLASS_LIST, FREE_CLASSES,
  PERKS, PERK_LIST, PERK_SLOTS,
  WEAPONS, WEAPON_LIST, GUNS, GUN_LIST, BLADES, BLADE_LIST, STARTER,
  PROTOCOLS, ROOMS, ROOM_LIST, DOOR_POOL, CHALLENGES, CURSES,
  RARITY, DROPS, UNLOCKS, UNLOCK_LIST, ENEMIES, ELITE,
};
