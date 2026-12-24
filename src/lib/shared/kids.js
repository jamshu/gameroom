// Rules for the four solo kid games. All tiny, all pure, so they live in one
// file with one check (kids-check.js) instead of four of each.
// ponytail: split a game out into its own file if it ever grows a room/race mode.
//
// Isomorphic like the other shared modules: imports only rng.js.
import { makeRng, rngInt, shuffle, pick } from './rng.js';

/* ------------------------------ Memory Match ------------------------------ */

export const MEMORY_SYMBOLS = ['🐶', '🐱', '🦁', '🐸', '🐵', '🐼', '🦊', '🐷', '🐰', '🐨', '🦄', '🐙'];

/** A shuffled deck of `pairs` pairs: [{ id, sym }]. Same seed, same deck. */
export function dealMemory(seed, pairs = 6) {
	const rng = makeRng(seed);
	const syms = shuffle(rng, [...MEMORY_SYMBOLS]).slice(0, pairs);
	return shuffle(
		rng,
		syms.flatMap((sym) => [sym, sym])
	).map((sym, id) => ({ id, sym }));
}

/* ------------------------------- Tic-Tac-Toe ------------------------------ */

export const LINES = [
	[0, 1, 2], [3, 4, 5], [6, 7, 8],
	[0, 3, 6], [1, 4, 7], [2, 5, 8],
	[0, 4, 8], [2, 4, 6]
];

/** { who: 'X'|'O', line } | { who: 'draw' } | null while play goes on. */
export function tttResult(board) {
	for (const line of LINES) {
		const [a, b, c] = line;
		if (board[a] && board[a] === board[b] && board[a] === board[c]) return { who: board[a], line };
	}
	return board.every(Boolean) ? { who: 'draw' } : null;
}

/** Cell that completes a line for `me`, or -1. */
function finishing(board, me) {
	for (const [a, b, c] of LINES) {
		const cells = [board[a], board[b], board[c]];
		if (cells.filter((x) => x === me).length === 2 && cells.includes(null)) return [a, b, c][cells.indexOf(null)];
	}
	return -1;
}

/**
 * The bot's move — beatable on purpose, it's for kids. Takes a win, blocks a
 * loss `smart` of the time (0..1), otherwise plays a random free cell.
 */
export function tttBotMove(board, bot, rng = Math.random, smart = 0.6) {
	const free = board.map((v, i) => (v ? -1 : i)).filter((i) => i >= 0);
	if (!free.length) return -1;
	const win = finishing(board, bot);
	if (win >= 0) return win;
	const block = finishing(board, bot === 'X' ? 'O' : 'X');
	if (block >= 0 && rng() < smart) return block;
	return free[rngInt(rng, free.length)];
}

/* ------------------------------- Color Sort ------------------------------- */

export const SORT_COLORS = [
	{ id: 'red', hex: '#ff4d4d' },
	{ id: 'blue', hex: '#3b82f6' },
	{ id: 'green', hex: '#22c55e' },
	{ id: 'yellow', hex: '#facc15' },
	{ id: 'purple', hex: '#a855f7' },
	{ id: 'orange', hex: '#fb923c' }
];
export const SORT_SHAPES = ['circle', 'square', 'star', 'heart', 'triangle'];

/**
 * One round: a shape in a colour and `buckets` colour choices, exactly one of
 * which matches. Never repeats the previous round's colour.
 */
export function sortRound(rng, prevColor = null, buckets = 3) {
	const color = pick(rng, SORT_COLORS.filter((c) => c.id !== prevColor));
	const others = shuffle(rng, SORT_COLORS.filter((c) => c.id !== color.id)).slice(0, buckets - 1);
	return { color, shape: pick(rng, SORT_SHAPES), choices: shuffle(rng, [color, ...others]) };
}

/* ----------------------------- Pattern Repeat ----------------------------- */

export const PADS = 4;

/** The sequence with one more random pad on the end (new array). */
export const extendPattern = (seq, rng = Math.random) => [...seq, rngInt(rng, PADS)];

/** 'wrong' | 'next' (keep going) | 'done' (whole sequence repeated). */
export function patternStep(seq, i, pad) {
	if (seq[i] !== pad) return 'wrong';
	return i === seq.length - 1 ? 'done' : 'next';
}
