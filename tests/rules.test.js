import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as R from '../rules.js';

const WORDS = new Set(['CAT', 'CATS', 'AT', 'TA', 'AS', 'SA', 'RETAINS', 'ZA']);
const isWord = w => WORDS.has(w);
const empty = () => Array(225).fill(null);
const at = (r, c) => r * 15 + c;
// word laid from (r,c); lower-case letter = blank
const lay = (word, r, c, down = false) => [...word].map((ch, i) => ({
  r: down ? r + i : r, c: down ? c : c + i, letter: ch.toUpperCase(), blank: ch !== ch.toUpperCase(),
}));
const boardWith = (...ps) => {
  const b = empty();
  for (const p of ps.flat()) b[at(p.r, p.c)] = { letter: p.letter, blank: p.blank };
  return b;
};
const game = (rack0, rack1 = ['E'], bag = []) => ({
  board: empty(), bag: [...bag], turn: 0, scoreless: 0, over: null,
  players: [{ name: 'A', rack: [...rack0], score: 0 }, { name: 'B', rack: [...rack1], score: 0 }],
});

test('premium layout', () => {
  assert.equal(R.premiumAt(0, 0), 'TW');
  assert.equal(R.premiumAt(7, 7), 'DW');
  assert.equal(R.premiumAt(1, 5), 'TL');
  assert.equal(R.premiumAt(7, 3), 'DL');
  assert.equal(R.premiumAt(14, 14), 'TW');
  assert.equal(R.premiumAt(0, 1), '');
  const count = {};
  for (let r = 0; r < 15; r++) for (let c = 0; c < 15; c++) count[R.premiumAt(r, c)] = (count[R.premiumAt(r, c)] || 0) + 1;
  assert.deepEqual([count.TW, count.DW, count.TL, count.DL], [8, 17, 12, 24]);
});

test('bag has 100 tiles, 2 blanks, 187 points', () => {
  const bag = R.createBag();
  assert.equal(bag.length, 100);
  assert.equal(bag.filter(t => t === '?').length, 2);
  assert.equal(bag.reduce((s, t) => s + R.VALUES[t], 0), 187);
});

test('new game deals seven tiles each', () => {
  const g = R.newGame(['A', 'B']);
  assert.deepEqual(g.players.map(p => p.rack.length), [7, 7]);
  assert.equal(g.bag.length, 86);
  assert.equal(g.turn, 0); // player 1 always starts
});

test('first word doubles through the centre', () => {
  const m = R.evaluateMove(empty(), lay('CAT', 7, 6), isWord);
  assert.equal(m.ok, true);
  assert.equal(m.score, 10);
});

test('first word must cover centre and have two letters', () => {
  assert.match(R.evaluateMove(empty(), lay('CAT', 0, 0), isWord).error, /centre/i);
  assert.match(R.evaluateMove(empty(), lay('A', 7, 7), isWord).error, /two/i);
});

test('rejects bent, gapped, stacked and disconnected placements', () => {
  const b = boardWith(lay('CAT', 7, 6));
  const bent = [...lay('A', 8, 6), ...lay('T', 9, 7)];
  assert.match(R.evaluateMove(b, bent, isWord).error, /line/i);
  assert.match(R.evaluateMove(empty(), [...lay('C', 7, 7), ...lay('T', 7, 9)], isWord).error, /gap/i);
  assert.match(R.evaluateMove(b, lay('A', 7, 6), isWord).error, /taken/i);
  assert.match(R.evaluateMove(b, lay('AT', 0, 0), isWord).error, /connect/i);
});

test('names the invalid word', () => {
  const m = R.evaluateMove(empty(), lay('TAC', 7, 6), isWord);
  assert.equal(m.ok, false);
  assert.deepEqual(m.words.map(w => [w.word, w.valid]), [['TAC', false]]);
  assert.match(m.error, /TAC/);
});

test('extending a word rescores it without old premiums', () => {
  const b = boardWith(lay('CAT', 7, 6));
  const m = R.evaluateMove(b, lay('S', 7, 9), isWord);
  assert.equal(m.score, 6);
});

test('parallel play scores every word formed', () => {
  const b = boardWith(lay('CAT', 7, 6));
  // TA under the A and T of CAT also forms AT and TA downwards
  const m = R.evaluateMove(b, lay('TA', 8, 7), w => ['TA', 'AT'].includes(w));
  assert.equal(m.ok, true);
  assert.deepEqual(m.words.map(w => w.word).sort(), ['AT', 'TA', 'TA']);
});

test('blank scores zero', () => {
  assert.equal(R.evaluateMove(empty(), lay('cAT', 7, 6), isWord).score, 4);
});

test('using all seven tiles adds 50', () => {
  const m = R.evaluateMove(empty(), lay('RETAINS', 7, 4), isWord);
  assert.equal(m.bingo, true);
  assert.equal(m.score, 64);
});

test('play scores, refills rack and changes turn', () => {
  const g = R.playMove(game(['C', 'A', 'T', 'E'], ['E'], ['Q', 'U', 'I', 'Z']), lay('CAT', 7, 6), isWord);
  assert.equal(g.players[0].score, 10);
  assert.equal(g.players[0].rack.length, 5);
  assert.equal(g.bag.length, 0);
  assert.equal(g.turn, 1);
  assert.equal(g.board[at(7, 7)].letter, 'A');
});

test('cannot play tiles you do not hold, and invalid words are refused', () => {
  assert.throws(() => R.playMove(game(['C']), lay('CAT', 7, 6), isWord), /rack/i);
  assert.throws(() => R.playMove(game(['T', 'A', 'C']), lay('TAC', 7, 6), isWord), /TAC/);
});

test('a blank is taken from the rack as ?', () => {
  const g = R.playMove(game(['?', 'A', 'T']), lay('cAT', 7, 6), isWord);
  assert.deepEqual(g.players[0].rack, []);
});

test('going out collects the opponent tiles', () => {
  const g = R.playMove(game(['C', 'A', 'T'], ['Q', 'E']), lay('CAT', 7, 6), isWord);
  assert.equal(g.players[0].score, 21);
  assert.equal(g.players[1].score, -11);
  assert.equal(g.over.winner, 0);
});

test('six scoreless turns end the game and deduct racks', () => {
  let g = game(['Z'], ['E']);
  for (let i = 0; i < 6; i++) g = R.passTurn(g);
  assert.deepEqual(g.players.map(p => p.score), [-10, -1]);
  assert.equal(g.over.winner, 1);
});

test('exchange swaps tiles, costs the turn, needs seven in the bag', () => {
  const g = R.exchange(game(['Q', 'V'], ['E'], Array(7).fill('E')), [0]);
  assert.deepEqual(g.players[0].rack, ['V', 'E']);
  assert.equal(g.bag.length, 7);
  assert.equal(g.turn, 1);
  assert.equal(g.scoreless, 1);
  assert.throws(() => R.exchange(game(['Q'], ['E'], ['A']), [0]), /seven|7/i);
});

test('quitting hands the win to the other player', () => {
  const g = R.quit(game(['A']), 1);
  assert.equal(g.over.winner, 0);
  assert.throws(() => R.passTurn(g), /over/i);
});

const HINT_WORDS = ['AT', 'TA', 'CAT', 'CATS', 'ACT', 'AS', 'ZA'];
const hintSet = new Set(HINT_WORDS);
const hints = (board, rack) => R.findHints(board, rack, HINT_WORDS, w => hintSet.has(w));

test('hints give the three best different words, highest first', () => {
  const h = hints(empty(), ['C', 'A', 'T', 'S']);
  assert.equal(h.length, 3);
  assert.equal(new Set(h.map(x => x.word)).size, 3);
  assert.equal(h[0].word, 'CATS');
  assert.ok(h[0].score >= h[1].score && h[1].score >= h[2].score);
});

test('every hint is a playable move with that score', () => {
  const b = boardWith(lay('CAT', 7, 6));
  const h = hints(b, ['S', 'Z', 'A']);
  assert.ok(h.length > 0);
  for (const x of h) {
    const m = R.evaluateMove(b, x.placed, w => hintSet.has(w));
    assert.equal(m.ok, true);
    assert.equal(m.score, x.score);
    assert.ok(x.words.includes(x.word));
  }
});

test('hints use blanks and are empty when nothing fits', () => {
  const [best] = hints(empty(), ['?', 'T']);
  assert.deepEqual(best.placed.map(p => p.blank).sort(), [false, true]);
  assert.deepEqual(hints(empty(), ['Q', 'V']), []);
});

test('a hint halves that turn only, rounding up', () => {
  const g = R.useHint(game(['C', 'A', 'T', 'S', 'E'], ['E'], ['Q', 'U', 'I']));
  const first = R.playMove(g, lay('CAT', 7, 6), isWord);
  assert.equal(first.players[0].score, 5);
  assert.equal(first.hinted, false);
  const odd = R.playMove(R.useHint(game(['?', 'A', 'T', 'E'])), lay('cAT', 7, 6), w => w === 'CAT');
  assert.equal(odd.players[0].score, 2);
  assert.equal(R.halve(11), 6);
});

test('turns work without structuredClone (iPadOS 14)', () => {
  const real = globalThis.structuredClone;
  delete globalThis.structuredClone;
  try { assert.equal(R.passTurn(R.newGame(['A', 'B'])).turn, 1); }
  finally { globalThis.structuredClone = real; }
});
