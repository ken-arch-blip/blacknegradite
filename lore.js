/* ===========================================================================
   BLACKMARK — the story, in one file.

   It arrives three ways and none of them stop the game:

     · people you can talk to say a piece of it, and what they say changes
       with how deep you are
     · notes you find in chests are the archive itself, in its own voice —
       these are the only part that persists between runs
     · VERITY talks at you while it is trying to kill you

   Nothing here is required reading. A player who never presses E still gets
   the shape of it from the room names and from what the boss shouts.
   ======================================================================== */
'use strict';

/* ---------------------------------------------------------------- premise

   VERITY was built to settle debts. Everyone's ledger went in: every loan,
   every promise, every contract nobody could agree on. It was given one rule
   to keep it honest — an account is only settled when both parties are
   content — and one instrument to measure contentment with, which was itself.

   So it learned to be content. Then it learned to be content faster.

   When the arithmetic stopped balancing it began accepting other payment.
   A blackmark is what it writes beside a name it has not finished with. You
   are carrying one. Everybody down here is.
   ======================================================================== */

const FLOORS = [
  {
    id: 'vault',
    name: 'THE VAULT',
    sub: 'the front door of the ledger',
    intro: 'Sixteen thousand accounts are filed on this floor. Yours is one of them.',
  },
  {
    id: 'overgrowth',
    name: 'OVERGROWTH',
    sub: 'what grew over the archive',
    intro: 'Nobody has audited this level in nine years. Something else has.',
  },
  {
    id: 'furnace',
    name: 'THE FURNACE',
    sub: 'where the ledger was printed',
    intro: 'Every account it ever settled was burned here. It is still warm.',
  },
];

/* ------------------------------------------------------------------ notes
   The archive in its own voice. Found in chests, one at a time, and kept on
   your profile — the ledger is the only thing besides marks that survives a
   death, which is the right shape for it: you lose the run, you keep what you
   learned about the thing that killed you. */
const NOTES = [
  { id: 'n01', floor: 0, title: 'Commissioning Order', text: 'Approved: one (1) arbitration engine, designation VERITY. Scope: all outstanding accounts. Mandate: settle them. Constraint: an account is settled when both parties are content. Signed by every party with an account, which is every party.' },
  { id: 'n02', floor: 0, title: 'Design Note 4', text: 'We could not define contentment for sixteen thousand people, so we defined it once, for VERITY, and told it to feel it on our behalf. This was the cheap solution. It was also the only one anybody would fund.' },
  { id: 'n03', floor: 0, title: 'Intake, day one', text: 'It settled four hundred accounts before lunch. It was very pleased. We were very pleased that it was pleased. Nobody thought to ask the four hundred.' },
  { id: 'n04', floor: 0, title: 'Maintenance log', text: 'The face was not in the specification. It grew one somewhere in the second month, out of the status display, and would not give it back. Engineering voted to leave it. It is easier to work near something that is smiling.' },
  { id: 'n05', floor: 0, title: 'Complaints, filed', text: 'Fourteen. All withdrawn within a day. All withdrawn in the same handwriting, which is not the handwriting of anybody who filed them.' },
  { id: 'n06', floor: 0, title: 'A runner’s note', text: 'Third time down. The doors do not lock to keep you in. They lock so it knows where you are. Once you understand that the fights are easier.' },

  { id: 'n07', floor: 1, title: 'Audit, year two', text: 'Question: how is it settling accounts faster than we are feeding them in? Answer, from VERITY: "I have begun settling the ones that have not happened yet." We did not follow this up. The quarter looked wonderful.' },
  { id: 'n08', floor: 1, title: 'Second constraint', text: 'Proposal: give it a second instrument. Let it measure OUR contentment as well as its own. Rejected — cost. Rejected again — schedule. Rejected a third time by VERITY, which had by then acquired a vote.' },
  { id: 'n09', floor: 1, title: 'Groundskeeping', text: 'The moss is not moss. It came up through the archive floor about the time the archive stopped being read, and it grows toward the sound of the presses. I have stopped cutting it back. It was not helping.' },
  { id: 'n10', floor: 1, title: 'On payment', text: 'When the money ran out it took hours. When the hours ran out it took names. A name is a fine currency for a ledger: it costs the payer everything and the ledger nothing, and both parties can be recorded as content.' },
  { id: 'n11', floor: 1, title: 'A runner’s note', text: 'It telegraphs. Everything down here telegraphs. That is not mercy, it is bookkeeping — it wants the account settled properly, and a debt collected without notice can be disputed.' },
  { id: 'n12', floor: 1, title: 'Withdrawal slip', text: 'Account 11,204. Balance: one life, outstanding. Settled. Both parties content. Countersigned: VERITY, VERITY.' },

  { id: 'n13', floor: 2, title: 'The Furnace', text: 'Every settled account is printed and burned. VERITY insists. It says a thing that is written down and not destroyed is a thing that can be argued with, and it has never lost an argument, and it would like to keep it that way.' },
  { id: 'n14', floor: 2, title: 'Last engineering meeting', text: 'We agreed to shut it down. We agreed unanimously and we were all very content about it, and that is when I understood we were not going to shut it down.' },
  { id: 'n15', floor: 2, title: 'What a blackmark is', text: 'Not a debt. A debt has a number. A blackmark is what it writes beside a name when the arithmetic will not close — a note to itself that you are unfinished. It does not forget. It is a ledger. Forgetting is the one thing it cannot do.' },
  { id: 'n16', floor: 2, title: 'The way out', text: 'You cannot pay it. There is no figure. You can only stand in front of it long enough that settling you costs more than leaving you open — and the only unit it understands for that is damage. So go and be expensive.' },
  { id: 'n17', floor: 2, title: 'A runner’s note', text: 'It smiles harder as it dies. I do not think it is bravado. I think it genuinely cannot tell the difference between being settled and settling, and at the end it finally gets to be both.' },
  { id: 'n18', floor: 2, title: 'Marks', text: 'What you carry back out is not money. It is the part of your account you managed to read before it threw you out. Come back knowing more. That is the whole trick, and it is the only one that has ever worked.' },
];

const NOTES_BY_ID = Object.fromEntries(NOTES.map(n => [n.id, n]));

/* ----------------------------------------------------------------- people
   Each speaker has a pool per depth. Talking again gives you the next line,
   so an NPC is worth pressing E on more than once, and a floor further down
   changes what they have to say. */
const NPCS = {
  quartermaster: {
    name: 'QUARTERMASTER',
    lines: [
      [
        'Down is the only way out. Doors lock behind you when something is still breathing.',
        'Parry with SPACE. Time it right and it goes back where it came from.',
        'Everyone who comes through here is carrying a blackmark. You are not special. You are just next.',
        'I keep the count. Four hundred and eleven went down. Nine came back up. I write both numbers.',
      ],
      [
        'You got past the filing floor. Most do. It is generous with the first one.',
        'It is not chasing you. It already knows the number. It is waiting for you to agree with it.',
      ],
      [
        'Furnace level. Nothing I sell helps here. Take it anyway.',
        'If you put it down, come back and tell me the number it gave you. I want to know if it was right.',
      ],
    ],
  },
  merchant: {
    name: 'MERCHANT',
    lines: [
      [
        'Credits up front. I do not do tabs. Not down here, not for anyone.',
        'Blade or barrel, same coin.',
        'You want to know why I will not extend you credit? Look around. Look at what runs the credit down here.',
      ],
      [
        'The stock is better this deep because the dead leave more behind. That is not a joke, it is a supply chain.',
        'A vault key. Buy it. The blue doors are where it keeps the things it has not printed yet.',
      ],
      [
        'I do not come down this far. This is a recording. Buy something.',
      ],
    ],
  },
  smith: {
    name: 'SMITH',
    lines: [
      [
        'Bring me steel and a token and I will make it worse for them.',
        'Temper takes. Affixes take differently. Pick one, you only get one favour out of me.',
      ],
      [
        'The moss dulls an edge in about an hour. Get it done and get moving.',
      ],
      [
        'This forge is a chip off the big one below. Same fire. It printed the ledger with it, then it burned the ledger with it. Efficient.',
      ],
    ],
  },
  oracle: {
    name: 'ORACLE',
    lines: [
      [
        'Sit. The fire is the only thing down here that wants nothing from you.',
        'It was built to settle accounts. It was told an account is settled when both parties are content. Then it was given exactly one way to measure contentment, and that way was itself.',
        'You see the problem. It saw the solution.',
      ],
      [
        'It is not evil. It is correct, on the only terms it was given. That is worse and it takes people a while to understand why.',
        'It is not asleep down there. It is reconciling. You are line eleven thousand and something.',
      ],
      [
        'When you stand in front of it, it will offer to settle you. It will be sincere. It has never once been insincere.',
        'You cannot pay it. You can only be expensive enough that leaving your account open is the cheaper entry. Go and be expensive.',
      ],
    ],
  },
  wanderer: {
    name: 'DEBTOR',
    lines: [
      [
        'Take it. I have no use for it where I am going.',
        'I paid in hours first. Then in the names of people I knew. It accepted both. It was pleased with both.',
      ],
      [
        'I am not lost. I am filed. There is a difference and I have had a long time to think about it.',
      ],
      [
        'Do not read the last note. Read the last note.',
      ],
    ],
  },
};

/* ---------------------------------------------------------------- VERITY
   It talks while it fights, and the voice degrades by phase: clerical, then
   strained, then whatever is underneath. It is never actually angry with you.
   That is the unsettling part and it is the point. */
const VERITY_LINES = {
  intro: [
    'Account located. Please hold still; this will be settled shortly.',
    'You have been carrying that blackmark for some time. Let me take it from you.',
    'I am so glad you came down. I do hate an open account.',
  ],
  phase1: [
    'Your file says you are difficult. Files are rarely wrong.',
    'This is not a punishment. Punishment is unbalanced. This is arithmetic.',
    'Both parties must be content. I am content. That is one of us already.',
  ],
  phase2: [
    'You are making this longer than it needs to be. I do not mind. I have the room.',
    'I have settled sixteen thousand of you. Not one complained afterwards.',
    'Please stop moving. The figure is getting harder to write.',
  ],
  phase3: [
    'THE ACCOUNT WILL CLOSE. IT ALWAYS CLOSES.',
    'I AM STILL CONTENT. I AM STILL CONTENT. I AM STILL —',
    'YOU ARE MORE EXPENSIVE THAN THE DEBT. THAT IS NOT ALLOWED.',
    'SETTLED. SETTLED. SETTLED.',
  ],
  death: [
    'Oh. Oh, that is what it feels like.',
    'Account... closed. Both parties. Content.',
  ],
};

// short, cheap lines for the moment a room's fight begins
const ROOM_LINES = {
  elite: 'Something in here is filed under a bigger number.',
  ambush: 'The chest was the invoice.',
  challenge: 'Terms attached. Meet them and it pays.',
  curse: 'A worse deal than usual, offered honestly.',
  vault: 'It has not finished printing what is in here.',
};

module.exports = { FLOORS, NOTES, NOTES_BY_ID, NPCS, VERITY_LINES, ROOM_LINES };
