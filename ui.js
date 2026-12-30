import { SIZE, RACK, VALUES, premiumAt, newGame, evaluateMove, playMove, passTurn, exchange, quit,
  findHints, useHint, halve } from './rules.js';

const KEY = 'word-tiles-game';
const FUNNY = ['Captain Vowel', 'Sir Spells-a-Lot', 'Lady Blank Tile', 'The Q Hoarder', 'Waffle Wizard', 'Count Consonant',
  'Professor Pickle', 'Duchess of Doodle', 'Banana Bandit', 'Syllable Sloth', 'Grammar Goblin', 'Noodle Ninja'];
const LABEL = { TW: '3W', DW: '2W', TL: '3L', DL: '2L', '': '' };

const $ = id => document.getElementById(id);
let state = null;      // saved game
let placed = [];       // tiles on the board this turn: {r, c, letter, blank, from}
let selected = null;   // rack index
let swapping = null;   // Set of rack indices while swapping
let order = [];        // rack display order
let lastMove = [];     // board indices of the previous play
let words = null;
let wordList = null;
let hints = [];        // suggestions for this turn
let shown = null;      // the suggestion drawn on the board

const isWord = w => words.has(w);

fetch('words.txt')
  .then(r => { if (!r.ok) throw new Error(r.status); return r.text(); })
  .then(t => { wordList = t.toUpperCase().split(/\s+/); words = new Set(wordList); render(); })
  .catch(() => ask('Could not load the word list', 'Check your connection and reload the page.', []));

// Shows a dialog and resolves with the chosen button's value. Escape only works if cancellable.
function ask(title, text, choices, cancellable = false, list = false) {
  const d = $('dialog');
  d.classList.toggle('list', list);
  d.querySelector('h2').textContent = title;
  d.querySelector('p').textContent = text;
  return new Promise(resolve => {
    const done = value => { d.onclose = null; d.close(); resolve(value); };
    d.onclose = () => { if (!d.open) d.showModal(); }; // repeated Escape can force it shut
    d.querySelector('div').replaceChildren(...choices.map(([label, value]) => button(label, '', () => done(value))));
    d.oncancel = e => { e.preventDefault(); if (cancellable) done(null); };
    d.showModal();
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

  state.players.forEach((p, i) => {
    const name = document.createElement('span'), score = document.createElement('b');
    name.textContent = p.name;
    score.textContent = p.score;
    $(`p${i}`).replaceChildren(name, score);
    $(`p${i}`).classList.toggle('active', i === state.turn && !state.over);
  });
  $('bag').textContent = `${state.bag.length} in bag`;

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

  const rack = state.players[state.turn].rack;
  $('rack').replaceChildren(...order.map(i => {
    const t = button('', 'tile', () => tapRack(i));
    tileContent(t, rack[i] === '?' ? '' : rack[i], VALUES[rack[i]]);
    t.setAttribute('aria-label', rack[i] === '?' ? 'blank tile' : rack[i]);
    t.dataset.rack = i;
    if (!swapping) t.dataset.drag = '';
    if (placed.some(p => p.from === i)) t.classList.add('used');
    if (selected === i || swapping?.has(i)) t.classList.add('selected');
    return t;
  }));

  let text = 'Drag a tile to the board, or tap a tile then a square.', tone = '', playable = false;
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
  $('status').textContent = text;
  $('status').className = tone;

  $('play').disabled = !playable;
  $('recall').disabled = !placed.length && !swapping && !shown;
  $('shuffle').disabled = !!swapping;
  $('swap').disabled = state.bag.length < RACK || placed.length > 0;
  $('swap').textContent = swapping ? `Swap ${swapping.size}` : 'Swap';
  $('pass').disabled = !!swapping;
  $('hint').disabled = !words || !!swapping;

  if (state.over) {
    $('rack').replaceChildren();
    $('status').textContent = state.over.reason;
    for (const id of ['hint', 'recall', 'shuffle', 'swap', 'pass']) $(id).disabled = true;
    $('quit').textContent = 'New game';
  }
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
  } else if (moving && under?.closest('#rack')) {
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
  order = state.players[state.turn].rack.map((_, i) => i);
}

// Applies a finished turn, then hides the board behind a hand-over screen.
function advance(nextState, summary) {
  state = nextState;
  save();
  resetTurn();
  state.over ? showResult(summary) : handOver(summary);
}

async function handOver(summary) {
  const name = state.players[state.turn].name;
  $('rack').style.visibility = 'hidden';
  render();
  await ask(`${name}'s turn`, `${summary}\n\nPass the device to ${name}.`, [['Show my tiles', true]]);
  $('rack').style.visibility = '';
}

async function showResult(summary) {
  render();
  const { winner, reason } = state.over;
  const scores = state.players.map(p => `${p.name}: ${p.score}`).join('\n');
  const title = winner === null ? "It's a tie!" : `${state.players[winner].name} wins!`;
  const choice = await ask(title, `${summary ? summary + '\n' : ''}${reason}\n\n${scores}`,
    [['New game', 'new'], ['See board', 'board']]);
  if (choice === 'new') newSetup();
}

function newSetup() {
  localStorage.removeItem(KEY);
  location.reload();
}

const me = () => state.players[state.turn].name;

$('setup').onsubmit = e => {
  e.preventDefault();
  const pool = [...FUNNY];
  const names = [0, 1].map(i => $(`name${i}`).value.trim() || pool.splice(Math.floor(Math.random() * pool.length), 1)[0]);
  state = newGame(names);
  const [a, b] = state.opening.map(t => (t === '?' ? 'a blank' : t));
  save();
  resetTurn();
  handOver(`${names[0]} drew ${a}, ${names[1]} drew ${b}. ${me()} starts.`);
};

$('play').onclick = () => {
  if (state.over) return;
  const move = evaluateMove(state.board, placed, isWord);
  if (!move.ok) return;
  const points = state.hinted ? halve(move.score) : move.score;
  const summary = `${me()} played ${move.words.map(w => w.word).join(', ')} for ${points} points${state.hinted ? ' (hint used)' : ''}.`;
  lastMove = placed.map(p => p.r * SIZE + p.c);
  advance(playMove(state, placed, isWord), summary);
};

$('recall').onclick = () => { placed = []; selected = swapping = shown = null; render(); };

$('hint').onclick = async () => {
  if (state.over) return;
  if (!state.hinted && !await ask('Use a hint?', 'Whatever you play this turn will score half.',
    [['Show hints', true], ['Cancel', false]], true)) return;
  if (!hints.length) {
    $('status').textContent = 'Looking for words…';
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
};

$('shuffle').onclick = () => { order.sort(() => Math.random() - 0.5); render(); };

$('swap').onclick = () => {
  if (state.over) return;
  if (!swapping) { swapping = new Set(); selected = null; return render(); }
  if (!swapping.size) { swapping = null; return render(); }
  advance(exchange(state, [...swapping]), `${me()} swapped ${swapping.size} tile(s).`);
};

$('pass').onclick = async () => {
  if (state.over) return;
  if (await ask('Pass your turn?', 'You score nothing this turn.', [['Pass', true], ['Cancel', false]], true)) {
    advance(passTurn(state), `${me()} passed.`);
  }
};

$('quit').onclick = async () => {
  if (state.over) return newSetup();
  const who = await ask('Who is quitting?', 'The other player wins.',
    [...state.players.map((p, i) => [p.name, i]), ['Cancel', null]], true);
  if (who !== null) { state = quit(state, who); save(); resetTurn(); showResult(''); }
};

const saved = load();
if (saved) {
  state = saved;
  resetTurn();
  state.over ? showResult('') : handOver('Game restored.');
}
