// Rules for the four solo kid games. All tiny, all pure, so they live in one
// file with one check (kids-check.js) instead of four of each.
//
// Isomorphic like the other shared modules: imports only rng.js.
import { makeRng, rngInt, shuffle, pick } from './rng.js';
import { httpError } from './errors.js';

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

/* ------------------------------- room modes -------------------------------
   Multiplayer Tic-Tac-Toe (2 players) and Memory Match (2–4, take turns).
   Both TURN-BASED, SINGLE WRITER — only the player on turn may write — so the
   /api routes persist with a plain writeState, like chess and blackjack. Each
   mutator throws httpError on an illegal move and mutates `game` in place. */

const onTurn = (game, uid) => {
	if (game.result) throw httpError(409, 'Game is over');
	if (game.players[game.turnIdx] !== uid) throw httpError(409, 'Not your turn');
};

export function initTttRoom(players) {
	if (players.length !== 2) throw httpError(400, 'Tic-Tac-Toe needs exactly 2 players');
	// players[0] is X and moves first
	return { type: 'tictactoe', players: [...players], board: Array(9).fill(null), turnIdx: 0, result: null, line: null };
}

/** Place the mover's mark. result: winner uid | 'draw' | null. */
export function tttPlay(game, uid, cell) {
	onTurn(game, uid);
	if (!Number.isInteger(cell) || cell < 0 || cell > 8 || game.board[cell]) throw httpError(400, 'Bad square');
	game.board[cell] = game.turnIdx === 0 ? 'X' : 'O';
	const r = tttResult(game.board);
	if (r?.who === 'draw') game.result = 'draw';
	else if (r) {
		game.result = uid;
		game.line = r.line;
	} else game.turnIdx = 1 - game.turnIdx;
}

export function initMemoryRoom(players, seed = Math.random()) {
	if (players.length < 2 || players.length > 4) throw httpError(400, 'Memory Match needs 2 to 4 players');
	return {
		type: 'memory',
		players: [...players],
		deck: dealMemory(`room-${seed}`, 8),
		turnIdx: 0,
		open: [], // ids face-up this turn; a missed pair stays up until the next flip
		matched: {}, // card id -> uid who found it
		scores: Object.fromEntries(players.map((u) => [u, 0])),
		result: null // 'done' once every pair is found
	};
}

/**
 * Flip one card. A match keeps the turn (and scores); a miss passes it, leaving
 * both cards visible so everyone sees them — the next flip turns them back.
 */
export function memoryFlip(game, uid, id) {
	onTurn(game, uid);
	if (game.open.length === 2) game.open = []; // clear the previous miss
	const card = game.deck[id];
	if (!card || game.matched[id] != null || game.open.includes(id)) throw httpError(400, 'Pick another card');
	game.open.push(id);
	if (game.open.length < 2) return;
	const [a, b] = game.open.map((i) => game.deck[i]);
	if (a.sym === b.sym) {
		game.matched[a.id] = uid;
		game.matched[b.id] = uid;
		game.scores[uid]++;
		game.open = [];
		if (Object.keys(game.matched).length === game.deck.length) game.result = 'done';
	} else {
		game.turnIdx = (game.turnIdx + 1) % game.players.length;
	}
}

/** Top scorers once done (ties all win). */
export function memoryWinners(game) {
	if (game.result !== 'done') return [];
	const top = Math.max(...Object.values(game.scores));
	return game.players.filter((u) => game.scores[u] === top);
}

/** Face-down symbols are the secret: mask every card not open or matched. */
export function memoryView(game) {
	return {
		...game,
		deck: game.deck.map((c) => (game.open.includes(c.id) || game.matched[c.id] != null ? c : { id: c.id, sym: null }))
	};
}

/* ------------------------------- race modes -------------------------------
   Color Sort, Pattern Repeat, Balloon Pop and Star Catcher race: everyone plays the same rounds from one
   shared seed on their own screen and reports progress. Several players write
   at once, so the route re-applies each report to the freshest state (see
   server/kids-route.js). Progress is client-reported — ponytail: trusted, it's
   a kids game; validate per round server-side if cheating ever matters. */

export const SORT_ROUNDS = 10;
export const PATTERN_MAX = 30;
export const BALLOON_GOAL = 15; // pops to win a Balloon Pop race (and finish solo)
export const STARS_MAX = 500; // sanity cap on a reported Star Catcher score
export const PINBALL_MAX = 99_999_999; // likewise for pinball
export const BRICKS_MAX = 99_999_999;

// (pinball isn't a kid game, but its race is the same best-of shape)
export const KID_RACES = ['colorsort', 'pattern', 'balloons', 'stars', 'pinball', 'bricks'];
/** "First to the goal wins" races, and their goal. */
export const FIRST_TO = { colorsort: SORT_ROUNDS, balloons: BALLOON_GOAL };
/** "Highest score once everyone is out" races, and their score cap. */
const BEST_OF = { pattern: PATTERN_MAX, stars: STARS_MAX, pinball: PINBALL_MAX, bricks: BRICKS_MAX };

const racer = (game, uid) => {
	if (game.result) throw httpError(409, 'The race is over');
	if (!game.players.includes(uid)) throw httpError(403, 'Not a player in this game');
};

/** The shared sequence of colour-sort rounds for a seed. */
export function sortRounds(seed, n = SORT_ROUNDS) {
	const rng = makeRng(`sort-${seed}`);
	const out = [];
	for (let i = 0; i < n; i++) out.push(sortRound(rng, out[i - 1]?.color.id));
	return out;
}

/** The shared tune for a seed, PATTERN_MAX pads long; level n plays the first n. */
export function patternTune(seed) {
	const rng = makeRng(`tune-${seed}`);
	let seq = [];
	while (seq.length < PATTERN_MAX) seq = extendPattern(seq, rng);
	return seq;
}

export function initRaceRoom(type, players, seed = Math.random()) {
	if (players.length < 2 || players.length > 6) throw httpError(400, 'Races need 2 to 6 players');
	const progress = Object.fromEntries(players.map((u) => [u, 0]));
	if (FIRST_TO[type]) return { type, players: [...players], seed: String(seed), progress, result: null };
	return { type, players: [...players], seed: String(seed), progress, out: {}, result: null };
}

/** First-to races (colour sort rounds, balloons popped): progress so far.
 *  Reaching the goal wins outright. */
export function raceStep(game, uid, n) {
	racer(game, uid);
	const goal = FIRST_TO[game.type];
	if (!Number.isInteger(n) || n < 0 || n > goal) throw httpError(400, 'Bad round');
	game.progress[uid] = Math.max(game.progress[uid] || 0, n);
	if (game.progress[uid] === goal) game.result = uid;
}

/**
 * Best-of races. Pattern: `level` = longest tune repeated, `out` = missed (or
 * hit the cap). Stars: `level` = stars caught, `out` = their minute is up.
 * Ends when everyone is out; highest wins, ties share.
 */
export function raceReport(game, uid, level, out) {
	racer(game, uid);
	if (game.out[uid]) throw httpError(409, 'You are already out');
	const cap = BEST_OF[game.type];
	if (!Number.isInteger(level) || level < 0 || level > cap) throw httpError(400, 'Bad level');
	game.progress[uid] = Math.max(game.progress[uid] || 0, level);
	if (out || level === cap) game.out[uid] = true;
	if (game.players.every((u) => game.out[u])) game.result = 'done';
}

export function raceWinners(game) {
	if (FIRST_TO[game.type]) return game.result ? [game.result] : [];
	if (game.result !== 'done') return [];
	const top = Math.max(...game.players.map((u) => game.progress[u] || 0));
	return game.players.filter((u) => (game.progress[u] || 0) === top);
}
