export const SIZE = 15;
export const RACK = 7;

const TILES = { A: [9, 1], B: [2, 3], C: [2, 3], D: [4, 2], E: [12, 1], F: [2, 4], G: [3, 2], H: [2, 4], I: [9, 1],
  J: [1, 8], K: [1, 5], L: [4, 1], M: [2, 3], N: [6, 1], O: [8, 1], P: [2, 3], Q: [1, 10], R: [6, 1], S: [4, 1],
  T: [6, 1], U: [4, 1], V: [2, 4], W: [2, 4], X: [1, 8], Y: [2, 4], Z: [1, 10], '?': [2, 0] };
export const VALUES = Object.fromEntries(Object.entries(TILES).map(([k, [, v]]) => [k, v]));

// One corner of the board; the other three quarters mirror it.
const QUARTER = [
  'T..d...T', '.D...t..', '..D...d.', 'd..D...d', '....D...', '.t...t..', '..d...d.', 'T..d...D',
];
const PREMIUM = { T: 'TW', D: 'DW', t: 'TL', d: 'DL', '.': '' };
export const premiumAt = (r, c) => PREMIUM[QUARTER[Math.min(r, 14 - r)][Math.min(c, 14 - c)]];

function shuffle(a) {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export const createBag = () => shuffle(Object.entries(TILES).flatMap(([k, [n]]) => Array(n).fill(k)));

export function newGame(names) {
  const bag = createBag();
  // Official start: each draws one tile; closest to A goes first, a blank beats A.
  const rank = t => (t === '?' ? '@' : t);
  let opening;
  do opening = shuffle([...bag]).slice(0, 2); while (opening[0] === opening[1]);
  return {
    board: Array(SIZE * SIZE).fill(null),
    players: names.map(name => ({ name, rack: bag.splice(0, RACK), score: 0 })),
    bag, opening, turn: rank(opening[0]) < rank(opening[1]) ? 0 : 1, scoreless: 0, over: null,
  };
}

const fail = (error, words = []) => ({ ok: false, error, words, score: 0, bingo: false });

export function evaluateMove(board, placed, isWord) {
  if (!placed.length) return fail('Place a tile.');
  const fresh = new Map();
  for (const p of placed) {
    const i = p.r * SIZE + p.c;
    if (board[i] || fresh.has(i)) return fail('That square is taken.');
    fresh.set(i, p);
  }
  const get = (r, c) => (r < 0 || c < 0 || r >= SIZE || c >= SIZE ? null : fresh.get(r * SIZE + c) || board[r * SIZE + c]);

  const sameRow = placed.every(p => p.r === placed[0].r);
  const sameCol = placed.every(p => p.c === placed[0].c);
  if (!sameRow && !sameCol) return fail('Tiles must be in one line.');
  if (placed.length > 1) {
    const rows = placed.map(p => p.r), cols = placed.map(p => p.c);
    for (let r = Math.min(...rows); r <= Math.max(...rows); r++)
      for (let c = Math.min(...cols); c <= Math.max(...cols); c++)
        if (!get(r, c)) return fail('No gaps allowed in a word.');
  }

  if (board.every(t => !t)) {
    if (!fresh.has(7 * SIZE + 7)) return fail('The first word must cover the centre square.');
    if (placed.length < 2) return fail('The first word needs at least two letters.');
  } else {
    const touches = p => [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dr, dc]) => {
      const r = p.r + dr, c = p.c + dc;
      return r >= 0 && c >= 0 && r < SIZE && c < SIZE && board[r * SIZE + c];
    });
    if (!placed.some(touches)) return fail('Your word must connect to the tiles on the board.');
  }

  const words = [], seen = new Set();
  for (const p of placed) {
    for (const [dr, dc] of [[0, 1], [1, 0]]) {
      let r = p.r, c = p.c;
      while (get(r - dr, c - dc)) { r -= dr; c -= dc; }
      const key = `${r},${c},${dr}`;
      if (seen.has(key)) continue;
      seen.add(key);
      let word = '', sum = 0, mult = 1;
      for (; get(r, c); r += dr, c += dc) {
        const tile = get(r, c);
        const isNew = fresh.has(r * SIZE + c);
        const premium = isNew ? premiumAt(r, c) : '';
        word += tile.letter;
        sum += (tile.blank ? 0 : VALUES[tile.letter]) * (premium === 'TL' ? 3 : premium === 'DL' ? 2 : 1);
        mult *= premium === 'TW' ? 3 : premium === 'DW' ? 2 : 1;
      }
      if (word.length > 1) words.push({ word, score: sum * mult, valid: isWord(word) });
    }
  }
  if (!words.length) return fail('Words need at least two letters.');

  const bad = words.filter(w => !w.valid).map(w => w.word);
  if (bad.length) return fail(`Not a valid word: ${bad.join(', ')}`, words);
  const bingo = placed.length === RACK;
  return { ok: true, error: '', words, bingo, score: words.reduce((s, w) => s + w.score, bingo ? 50 : 0) };
}

const copy = state => {
  if (state.over) throw new Error('The game is over.');
  return structuredClone(state);
};

const rackValue = p => p.rack.reduce((s, t) => s + VALUES[t], 0);

const leader = players =>
  players[0].score === players[1].score ? null : players[0].score > players[1].score ? 0 : 1;

function removeFromRack(rack, tile) {
  const i = rack.indexOf(tile);
  if (i < 0) throw new Error('That tile is not in your rack.');
  rack.splice(i, 1);
}

// Ends the turn; six scoreless turns in a row end the game.
function next(state, scored) {
  state.scoreless = scored ? 0 : state.scoreless + 1;
  state.hinted = false;
  if (state.scoreless >= 6) {
    for (const p of state.players) p.score -= rackValue(p);
    state.over = { reason: 'Six turns in a row without a score.', winner: leader(state.players) };
  } else {
    state.turn = 1 - state.turn;
  }
  return state;
}

export function playMove(state, placed, isWord) {
  const s = copy(state);
  const move = evaluateMove(s.board, placed, isWord);
  if (!move.ok) throw new Error(move.error);
  const player = s.players[s.turn];
  for (const p of placed) {
    removeFromRack(player.rack, p.blank ? '?' : p.letter);
    s.board[p.r * SIZE + p.c] = { letter: p.letter, blank: p.blank };
  }
  player.score += s.hinted ? halve(move.score) : move.score;
  player.rack.push(...s.bag.splice(0, RACK - player.rack.length));
  if (!player.rack.length) {
    const other = s.players[1 - s.turn];
    player.score += rackValue(other);
    other.score -= rackValue(other);
    s.over = { reason: `${player.name} used every tile.`, winner: leader(s.players) };
    return s;
  }
  return next(s, move.score > 0);
}

export const passTurn = state => next(copy(state), false);

export function exchange(state, indices) {
  const s = copy(state);
  if (s.bag.length < RACK) throw new Error('Swapping needs at least seven tiles in the bag.');
  if (!indices.length) throw new Error('Pick tiles to swap.');
  const rack = s.players[s.turn].rack;
  const out = rack.filter((_, i) => indices.includes(i));
  s.players[s.turn].rack = rack.filter((_, i) => !indices.includes(i)).concat(s.bag.splice(0, out.length));
  s.bag = shuffle(s.bag.concat(out));
  return next(s, false);
}

export function quit(state, who) {
  const s = copy(state);
  s.over = { reason: `${s.players[who].name} quit.`, winner: 1 - who };
  return s;
}

export const halve = score => Math.ceil(score / 2);

export const useHint = state => ({ ...copy(state), hinted: true });

const tries = new WeakMap(); // one search tree per word list
function trieFor(list) {
  if (!tries.has(list)) {
    const root = {};
    for (const word of list) {
      if (word.length < 2 || word.length > SIZE) continue;
      let node = root;
      for (const ch of word) node = node[ch] ||= {};
      node.end = true;
    }
    tries.set(list, root);
  }
  return tries.get(list);
}

// Best placement of each of the top words that can be made from this rack on this board.
export function findHints(board, rack, list, isWord, limit = 3) {
  const best = new Map();
  const tile = (r, c) => (r < 0 || c < 0 || r >= SIZE || c >= SIZE ? null : board[r * SIZE + c]);
  const opening = board.every(t => !t);
  const left = [...rack];

  for (const [dr, dc] of [[0, 1], [1, 0]]) {
    // The word running across the direction of play if `letter` lands on (r, c).
    const crossFits = (r, c, letter) => {
      let word = letter;
      for (let i = 1; tile(r - dc * i, c - dr * i); i++) word = tile(r - dc * i, c - dr * i).letter + word;
      for (let i = 1; tile(r + dc * i, c + dr * i); i++) word += tile(r + dc * i, c + dr * i).letter;
      return word.length === 1 || isWord(word);
    };

    const walk = (node, r, c, word, placed, linked) => {
      if (node.end && linked && placed.length && !tile(r, c)) {
        const move = evaluateMove(board, placed, isWord);
        if (move.ok && !(best.get(word)?.score >= move.score))
          best.set(word, { word, score: move.score, words: move.words.map(w => w.word), placed: [...placed] });
      }
      if (r >= SIZE || c >= SIZE) return;
      const there = tile(r, c);
      if (there) {
        if (node[there.letter]) walk(node[there.letter], r + dr, c + dc, word + there.letter, placed, true);
        return;
      }
      const touching = opening ? r === 7 && c === 7
        : [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([a, b]) => tile(r + a, c + b));
      const tried = new Set();
      for (let i = 0; i < left.length; i++) {
        const held = left[i];
        if (tried.has(held)) continue;
        tried.add(held);
        for (const letter of held === '?' ? Object.keys(node).filter(k => k !== 'end') : [held]) {
          if (!node[letter] || !crossFits(r, c, letter)) continue;
          left.splice(i, 1);
          placed.push({ r, c, letter, blank: held === '?' });
          walk(node[letter], r + dr, c + dc, word + letter, placed, linked || touching);
          placed.pop();
          left.splice(i, 0, held);
        }
      }
    };

    for (let r = 0; r < SIZE; r++)
      for (let c = 0; c < SIZE; c++)
        if (!tile(r - dr, c - dc)) walk(trieFor(list), r, c, '', [], false);
  }
  return [...best.values()].sort((a, b) => b.score - a.score || a.word.localeCompare(b.word)).slice(0, limit);
}
