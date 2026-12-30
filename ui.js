import { SIZE, RACK, VALUES, premiumAt, newGame, evaluateMove, playMove, passTurn, exchange, quit,
  findHints, useHint, halve } from './rules.js';

const KEY = 'word-tiles-game';
const VIEW = 'word-tiles-face';
const FUNNY = ['Captain Vowel', 'Sir Spells-a-Lot', 'Lady Blank Tile', 'The Q Hoarder', 'Waffle Wizard', 'Count Consonant',
  'Professor Pickle', 'Duchess of Doodle', 'Banana Bandit', 'Syllable Sloth', 'Grammar Goblin', 'Noodle Ninja'];
const LABEL = { TW: '3W', DW: '2W', TL: '3L', DL: '2L', '': '' };

const $ = id => document.getElementById(id);
let state = null;      // saved game
let placed = [];       // tiles on the board this turn: {r, c, letter, blank, from}
let selected = null;   // rack index
let swapping = null;   // Set of rack indices while swapping
let order = [];        // rack display order, per player
let face = false;      // players sit opposite each other, each with their own rack
let notice = '';       // what happened last turn, shown in face-to-face mode
let lastMove = [];     // board indices of the previous play
let words = null;
let wordList = null;
let hints = [];        // suggestions for this turn
let shown = null;      // the suggestion drawn on the board

const isWord = w => words.has(w);

// seats[0] is the bottom edge; seats[1] is the top edge, used only face to face.
const [topSeat, bottomSeat] = document.querySelectorAll('.seat');
const seats = [bottomSeat, topSeat];
for (const seat of seats) seat.append($('seat').content.cloneNode(true));
const q = (seat, name) => seat.querySelector(`.${name}`);
const activeSeat = () => seats[face ? state.turn : 0];
const flipped = player => face && player === 1;

fetch('words.txt')
  .then(r => { if (!r.ok) throw new Error(r.status); return r.text(); })
  .then(t => { wordList = t.toUpperCase().split(/\s+/); words = new Set(wordList); render(); })
  .catch(() => ask('Could not load the word list', 'Check your connection and reload the page.', []));

// iPadOS 14 has no dvh, so the screen height comes from here.
const setHeight = () => document.documentElement.style.setProperty('--vh', `${innerHeight / 100}px`);
addEventListener('resize', setHeight);
setHeight();

// Shows a popup and resolves with the chosen button's value. Escape only works if cancellable.
let onEscape = null;
addEventListener('keydown', e => { if (e.key === 'Escape') onEscape?.(); });

function ask(title, text, choices, cancellable = false, list = false, player = state?.turn) {
  const d = $('dialog');
  d.classList.toggle('flipped', flipped(player));
  d.classList.toggle('list', list);
  d.querySelector('h2').textContent = title;
  d.querySelector('p').textContent = text;
  return new Promise(resolve => {
    const done = value => { d.hidden = true; onEscape = null; resolve(value); };
    d.querySelector('.choices').replaceChildren(...choices.map(([label, value]) => button(label, '', () => done(value))));
    onEscape = cancellable ? () => done(null) : null;
    d.hidden = false;
    d.querySelector('button')?.focus();
  });
}

function button(text, className, onclick) {
  const b = document.createElement('button');
  b.type = 'button';
  b.textContent = text;
  b.className = className;
  b.onclick = onclick;
  return b;
}

function tileContent(el, letter, value) {
  el.textContent = letter;
  if (value) el.appendChild(document.createElement('small')).textContent = value;
}

const save = () => { try { localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* private mode */ } };
const load = () => { try { return JSON.parse(localStorage.getItem(KEY)); } catch { return null; } };

function render() {
  if (!state) return;
  $('setup').hidden = true;
  $('game').hidden = false;

  const cells = [];
  for (let r = 0; r < SIZE; r++) for (let c = 0; c < SIZE; c++) {
    const i = r * SIZE + c;
    const pending = placed.find(p => p.r === r && p.c === c);
    const tile = pending || state.board[i];
    const cell = button('', 'cell', () => tapCell(r, c));
    cell.dataset.cell = i;
    if (pending) cell.dataset.drag = '';
    if (tile) {
      cell.classList.add('tile');
      if (pending) cell.classList.add('pending');
      else if (lastMove.includes(i)) cell.classList.add('last');
      tileContent(cell, tile.letter, tile.blank ? 0 : VALUES[tile.letter]);
    } else {
      const premium = premiumAt(r, c);
      if (premium) cell.classList.add(premium);
      cell.textContent = r === 7 && c === 7 ? '★' : LABEL[premium];
      const ghost = shown?.placed.find(p => p.r === r && p.c === c);
      if (ghost) { cell.classList.add('suggested'); cell.textContent = ghost.letter; }
    }
    cells.push(cell);
  }
  $('board').replaceChildren(...cells);

  $('game').classList.toggle('face', face);
  topSeat.hidden = !face;
  seats.forEach((seat, i) => renderSeat(seat, face ? i : state.turn));
}

function renderSeat(seat, player) {
  const active = player === state.turn && !state.over;
  seat.dataset.player = player;

  state.players.forEach((p, i) => {
    const name = document.createElement('span'), score = document.createElement('b');
    name.textContent = p.name;
    score.textContent = p.score;
    q(seat, `p${i}`).replaceChildren(name, score);
    q(seat, `p${i}`).classList.toggle('active', i === state.turn && !state.over);
  });
  q(seat, 'bag').textContent = `${state.bag.length} in bag`;
  q(seat, 'view').setAttribute('aria-pressed', face);

  const rack = state.players[player].rack;
  if (order[player]?.length !== rack.length) order[player] = rack.map((_, i) => i);
  q(seat, 'rack').replaceChildren(...(state.over ? [] : order[player].map(i => {
    const t = button('', 'tile', () => tapRack(i));
    tileContent(t, rack[i] === '?' ? '' : rack[i], VALUES[rack[i]]);
    t.setAttribute('aria-label', rack[i] === '?' ? 'blank tile' : rack[i]);
    if (!active) { t.disabled = true; return t; }
    t.dataset.rack = i;
    if (!swapping) t.dataset.drag = '';
    if (placed.some(p => p.from === i)) t.classList.add('used');
    if (selected === i || swapping?.has(i)) t.classList.add('selected');
    return t;
  })));

  let text = 'Drag a tile to the board, or tap a tile then a square.', tone = '', playable = false;
  if (face && notice) text = `${notice} Your turn.`;
  if (shown) text = `Hint: ${shown.word} for ${halve(shown.score)} points. Place the faded letters.`;
  else if (state.hinted) text = 'Hint used: this turn scores half.';
  if (!words) text = 'Loading word list…';
  else if (swapping) text = 'Tap the tiles to swap, then press Swap again. Recall cancels.';
  else if (placed.length) {
    const move = evaluateMove(state.board, placed, isWord);
    playable = move.ok;
    tone = move.ok ? 'good' : 'bad';
    text = move.ok
      ? `${move.words.map(w => `✓ ${w.word} ${w.score}`).join('   ')}${move.bingo ? '   +50 all tiles' : ''}   = ${move.score} points`
      : move.error;
    if (move.ok && state.hinted) text += ` → ${halve(move.score)} with hint`;
  }
  if (!active) { text = `${notice} Waiting for ${me()}…`.trim(); tone = ''; }
  if (state.over) { text = `${resultTitle()} ${state.over.reason}`; tone = ''; }
  q(seat, 'status').textContent = text;
  q(seat, 'status').className = `status ${tone}`;

  q(seat, 'play').disabled = !active || !playable;
  q(seat, 'recall').disabled = !active || (!placed.length && !swapping && !shown);
  q(seat, 'shuffle').disabled = !!state.over || (active && !!swapping);
  q(seat, 'swap').disabled = !active || state.bag.length < RACK || placed.length > 0;
  q(seat, 'swap').textContent = active && swapping ? `Swap ${swapping.size}` : 'Swap';
  q(seat, 'pass').disabled = !active || !!swapping;
  q(seat, 'hint').disabled = !active || !words || !!swapping;
  q(seat, 'quit').textContent = state.over ? 'New game' : 'Quit';
}

function tapRack(i) {
  if (swapping) swapping.has(i) ? swapping.delete(i) : swapping.add(i);
  else selected = selected === i ? null : i;
  render();
}

async function tapCell(r, c) {
  const at = placed.findIndex(p => p.r === r && p.c === c);
  if (at >= 0) { placed.splice(at, 1); return render(); }
  if (selected === null || swapping || state.board[r * SIZE + c]) return;
  await place(selected, r, c);
}

async function place(from, r, c) {
  let letter = state.players[state.turn].rack[from];
  const blank = letter === '?';
  if (blank) {
    letter = await ask('Blank tile', 'Which letter should it be?', [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'].map(l => [l, l]), true);
    if (!letter) return;
  }
  placed.push({ r, c, letter, blank, from });
  selected = null;
  render();
}

// Dragging: rack → board, board → board, board → rack. A press that barely moves stays a normal tap.
let drag = null;
let dragged = false; // swallows the click that can follow a drag

document.addEventListener('pointerdown', e => {
  const el = e.target.closest('[data-drag]');
  if (el && e.isPrimary && e.button === 0) drag = { el, x: e.clientX, y: e.clientY, ghost: null };
});

document.addEventListener('pointermove', e => {
  if (!drag || !e.isPrimary) return;
  if (!drag.ghost) {
    if (Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 8) return;
    drag.ghost = drag.el.cloneNode(true);
    drag.ghost.classList.add('ghost');
    drag.ghost.classList.toggle('flipped', flipped(state.turn));
    drag.ghost.classList.remove('selected');
    document.body.append(drag.ghost);
    drag.el.classList.add('lifted');
  }
  drag.ghost.style.left = `${e.clientX}px`;
  drag.ghost.style.top = `${e.clientY}px`;
});

function endDrag(e, cancelled) {
  if (!drag || !e.isPrimary) return;
  const { el, ghost } = drag;
  drag = null;
  if (!ghost) return;
  ghost.remove();
  el.classList.remove('lifted');
  dragged = true;
  setTimeout(() => { dragged = false; });
  if (cancelled) return;

  const under = document.elementFromPoint(e.clientX, e.clientY);
  const cell = under?.closest('[data-cell]');
  const i = cell ? Number(cell.dataset.cell) : null;
  const r = Math.floor(i / SIZE), c = i % SIZE;
  const moving = el.dataset.cell === undefined ? null
    : placed.find(p => p.r * SIZE + p.c === Number(el.dataset.cell));

  if (cell && !state.board[i] && !placed.some(p => p.r === r && p.c === c)) {
    if (moving) { moving.r = r; moving.c = c; render(); }
    else place(Number(el.dataset.rack), r, c);
  } else if (moving && under?.closest('.rack')) {
    placed.splice(placed.indexOf(moving), 1);
    render();
  }
}

document.addEventListener('pointerup', e => endDrag(e, false));
document.addEventListener('pointercancel', e => endDrag(e, true));
document.addEventListener('click', e => { if (dragged) { e.stopPropagation(); e.preventDefault(); } }, true);

function resetTurn() {
  placed = [];
  selected = swapping = shown = null;
  hints = [];
  notice = '';
}

// Applies a finished turn, then hides the board behind a hand-over screen.
function advance(nextState, summary) {
  order[state.turn] = null; // that rack has changed
  state = nextState;
  save();
  resetTurn();
  state.over ? showResult(summary) : handOver(summary);
}

async function handOver(summary) {
  if (face) { notice = summary; return render(); }
  const name = state.players[state.turn].name;
  bottomSeat.classList.add('covered');
  render();
  await ask(`${name}'s turn`, `${summary}\n\nPass the device to ${name}.`, [['Show my tiles', true]]);
  bottomSeat.classList.remove('covered');
}

async function showResult(summary) {
  render();
  const { reason } = state.over;
  const scores = state.players.map(p => `${p.name}: ${p.score}`).join('\n');
  const title = resultTitle();
  const choice = await ask(title, `${summary ? summary + '\n' : ''}${reason}\n\n${scores}`,
    [['New game', 'new'], ['See board', 'board']]);
  if (choice === 'new') newSetup();
}

function newSetup() {
  localStorage.removeItem(KEY);
  location.reload();
}

const me = () => state.players[state.turn].name;
const resultTitle = () => state.over.winner === null ? "It's a tie!" : `${state.players[state.over.winner].name} wins!`;

function setFace(on) {
  face = $('face').checked = on;
  try { localStorage.setItem(VIEW, on ? '1' : ''); } catch { /* private mode */ }
  render();
}

$('setup').onsubmit = e => {
  e.preventDefault();
  setFace($('face').checked);
  const pool = [...FUNNY];
  const names = [0, 1].map(i => $(`name${i}`).value.trim() || pool.splice(Math.floor(Math.random() * pool.length), 1)[0]);
  state = newGame(names);
  save();
  resetTurn();
  handOver(`${me()} starts.`);
};

function play() {
  if (state.over) return;
  const move = evaluateMove(state.board, placed, isWord);
  if (!move.ok) return;
  const points = state.hinted ? halve(move.score) : move.score;
  const summary = `${me()} played ${move.words.map(w => w.word).join(', ')} for ${points} points${state.hinted ? ' (hint used)' : ''}.`;
  lastMove = placed.map(p => p.r * SIZE + p.c);
  advance(playMove(state, placed, isWord), summary);
}

function recall() { placed = []; selected = swapping = shown = null; render(); }

async function hint() {
  if (state.over) return;
  if (!state.hinted && !await ask('Use a hint?', 'Whatever you play this turn will score half.',
    [['Show hints', true], ['Cancel', false]], true)) return;
  if (!hints.length) {
    q(activeSeat(), 'status').textContent = 'Looking for words…';
    await new Promise(resolve => setTimeout(resolve, 30)); // let the message paint
    hints = findHints(state.board, state.players[state.turn].rack, wordList, isWord);
  }
  if (!hints.length) {
    await ask('No words found', 'Try swapping or passing. No penalty.', [['OK', true]], true);
    return render();
  }
  state = useHint(state);
  save();
  const pick = await ask('Top words', 'Points shown are after halving.', [
    ...hints.map(h => {
      const extra = h.words.filter(w => w !== h.word);
      return [`${h.word} · ${halve(h.score)}${extra.length ? ` (also forms ${extra.join(', ')})` : ''}`, h];
    }),
    ['Close', null],
  ], true, true);
  if (pick) { shown = pick; placed = []; selected = null; }
  render();
}

function shuffle(player) { order[player].sort(() => Math.random() - 0.5); render(); }

function swap() {
  if (state.over) return;
  if (!swapping) { swapping = new Set(); selected = null; return render(); }
  if (!swapping.size) { swapping = null; return render(); }
  advance(exchange(state, [...swapping]), `${me()} swapped ${swapping.size} tile(s).`);
}

async function pass() {
  if (state.over) return;
  if (await ask('Pass your turn?', 'You score nothing this turn.', [['Pass', true], ['Cancel', false]], true)) {
    advance(passTurn(state), `${me()} passed.`);
  }
}

async function quitGame(player) {
  if (state.over) return newSetup();
  const who = await ask('Who is quitting?', 'The other player wins.',
    [...state.players.map((p, i) => [p.name, i]), ['Cancel', null]], true, false, player);
  if (who !== null) { state = quit(state, who); save(); resetTurn(); showResult(''); }
}

for (const seat of seats) {
  const actions = { play, hint, recall, swap, pass };
  for (const [name, action] of Object.entries(actions)) q(seat, name).onclick = action;
  q(seat, 'shuffle').onclick = () => shuffle(Number(seat.dataset.player));
  q(seat, 'quit').onclick = () => quitGame(Number(seat.dataset.player));
  q(seat, 'view').onclick = () => setFace(!face);
}

try { setFace(!!localStorage.getItem(VIEW)); } catch { /* private mode */ }

const saved = load();
if (saved) {
  state = saved;
  resetTurn();
  state.over ? showResult('') : handOver('Game restored.');
}
