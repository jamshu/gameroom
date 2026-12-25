// Runnable check for the kid games. Run: node src/lib/shared/kids-check.js
import assert from 'node:assert';
import { makeRng } from './rng.js';
import {
	dealMemory, tttResult, tttBotMove, sortRound, extendPattern, patternStep, PADS,
	initTttRoom, tttPlay, initMemoryRoom, memoryFlip, memoryWinners, memoryView,
	initRaceRoom, sortRounds, patternTune, raceStep, raceReport, raceWinners, SORT_ROUNDS, PATTERN_MAX, BALLOON_GOAL, STARS_MAX
} from './kids.js';

// memory: pairs, deterministic
{
	const d = dealMemory('kid', 6);
	assert.equal(d.length, 12);
	const counts = {};
	for (const c of d) counts[c.sym] = (counts[c.sym] || 0) + 1;
	assert.ok(Object.values(counts).every((n) => n === 2), 'every symbol twice');
	assert.deepEqual(dealMemory('kid', 6), d, 'same seed same deck');
	assert.equal(new Set(d.map((c) => c.id)).size, 12, 'unique ids');
}

// tic-tac-toe
{
	const _ = null;
	assert.equal(tttResult([_, _, _, _, _, _, _, _, _]), null);
	assert.deepEqual(tttResult(['X', 'X', 'X', _, 'O', 'O', _, _, _]), { who: 'X', line: [0, 1, 2] });
	assert.equal(tttResult(['O', _, 'X', _, 'O', 'X', _, _, 'O']).who, 'O');
	assert.equal(tttResult(['X', 'O', 'X', 'X', 'O', 'O', 'O', 'X', 'X']).who, 'draw');
	// bot always takes a win
	assert.equal(tttBotMove(['O', 'O', _, 'X', 'X', _, _, _, _], 'O', () => 0.99), 2);
	// smart=1 always blocks
	assert.equal(tttBotMove(['X', 'X', _, _, 'O', _, _, _, _], 'O', () => 0.5, 1), 2);
	// only legal cells, -1 when full
	const rng = makeRng('ttt');
	for (let k = 0; k < 50; k++) {
		const b = ['X', _, 'O', _, 'X', _, 'O', _, _];
		const m = tttBotMove(b, 'O', rng);
		assert.ok(b[m] === null, 'bot plays a free cell');
	}
	assert.equal(tttBotMove(['X', 'O', 'X', 'X', 'O', 'O', 'O', 'X', 'X'], 'O'), -1);
}

// color sort: exactly one matching choice, no repeat colour
{
	const rng = makeRng('sort');
	let prev = null;
	for (let k = 0; k < 100; k++) {
		const r = sortRound(rng, prev, 3);
		assert.equal(r.choices.length, 3);
		assert.equal(r.choices.filter((c) => c.id === r.color.id).length, 1);
		assert.notEqual(r.color.id, prev);
		assert.equal(new Set(r.choices.map((c) => c.id)).size, 3, 'distinct buckets');
		prev = r.color.id;
	}
}

// pattern repeat
{
	const rng = makeRng('pat');
	let seq = [];
	for (let k = 0; k < 20; k++) seq = extendPattern(seq, rng);
	assert.equal(seq.length, 20);
	assert.ok(seq.every((p) => p >= 0 && p < PADS));
	assert.equal(patternStep([1, 2, 3], 0, 1), 'next');
	assert.equal(patternStep([1, 2, 3], 2, 3), 'done');
	assert.equal(patternStep([1, 2, 3], 1, 0), 'wrong');
}

// room tic-tac-toe: turn gate, win, no moves after
{
	assert.throws(() => initTttRoom([1]), /exactly 2/);
	const g = initTttRoom([1, 2]);
	assert.throws(() => tttPlay(g, 2, 0), /Not your turn/);
	tttPlay(g, 1, 0); tttPlay(g, 2, 3); tttPlay(g, 1, 1); tttPlay(g, 2, 4);
	assert.throws(() => tttPlay(g, 1, 3), /Bad square/);
	tttPlay(g, 1, 2);
	assert.equal(g.result, 1);
	assert.deepEqual(g.line, [0, 1, 2]);
	assert.throws(() => tttPlay(g, 2, 8), /over/);
}

// room memory: miss passes turn, match keeps it, masks hidden cards, ends
{
	assert.throws(() => initMemoryRoom([1]), /2 to 4/);
	const g = initMemoryRoom([1, 2], 'x');
	const v0 = memoryView(g);
	assert.ok(v0.deck.every((c) => c.sym === null), 'all hidden at start');
	assert.ok(g.deck.every((c) => c.sym), 'server copy keeps symbols');
	const pairOf = (id) => g.deck.find((c) => c.id !== id && c.sym === g.deck[id].sym).id;
	const missOf = (id) => g.deck.find((c) => c.sym !== g.deck[id].sym && g.matched[c.id] == null).id;
	// miss
	memoryFlip(g, 1, 0);
	memoryFlip(g, 1, missOf(0));
	assert.equal(g.turnIdx, 1, 'miss passes the turn');
	assert.equal(memoryView(g).deck.filter((c) => c.sym).length, 2, 'missed pair visible');
	assert.throws(() => memoryFlip(g, 1, 5), /Not your turn/);
	// player 2 clears all pairs
	for (const c of g.deck) {
		if (g.matched[c.id] != null) continue;
		memoryFlip(g, 2, c.id);
		memoryFlip(g, 2, pairOf(c.id));
		assert.equal(g.turnIdx, 1, 'match keeps the turn');
	}
	assert.equal(g.result, 'done');
	assert.equal(g.scores[2], 8);
	assert.deepEqual(memoryWinners(g), [2]);
}

// colour-sort race: same rounds per seed, first to finish wins, then closed
{
	assert.deepEqual(sortRounds('s'), sortRounds('s'), 'shared rounds');
	assert.equal(sortRounds('s').length, SORT_ROUNDS);
	const g = initRaceRoom('colorsort', [1, 2], 's');
	raceStep(g, 2, 3);
	raceStep(g, 2, 1); // a late, lower report doesn't go backwards
	assert.equal(g.progress[2], 3);
	assert.throws(() => raceStep(g, 9, 1), /Not a player/);
	assert.throws(() => raceStep(g, 1, 11), /Bad round/);
	raceStep(g, 1, SORT_ROUNDS);
	assert.equal(g.result, 1);
	assert.deepEqual(raceWinners(g), [1]);
	assert.throws(() => raceStep(g, 2, 4), /race is over/);
}

// pattern race: ends when everyone is out, top level wins, ties share
{
	assert.deepEqual(patternTune('t'), patternTune('t'));
	assert.equal(patternTune('t').length, PATTERN_MAX);
	const g = initRaceRoom('pattern', [1, 2, 3], 't');
	raceReport(g, 1, 4, false);
	raceReport(g, 1, 4, true);
	assert.throws(() => raceReport(g, 1, 5, false), /already out/);
	raceReport(g, 2, 2, true);
	assert.equal(g.result, null);
	assert.deepEqual(raceWinners(g), []);
	raceReport(g, 3, 4, true);
	assert.equal(g.result, 'done');
	assert.deepEqual(raceWinners(g), [1, 3]);
	assert.throws(() => initRaceRoom('pattern', [1]), /2 to 6/);
}

// balloon race: first to BALLOON_GOAL pops wins
{
	const g = initRaceRoom('balloons', [1, 2], 'b');
	assert.equal(g.out, undefined);
	raceStep(g, 1, 7);
	assert.throws(() => raceStep(g, 2, BALLOON_GOAL + 1), /Bad round/);
	raceStep(g, 2, BALLOON_GOAL);
	assert.deepEqual(raceWinners(g), [2]);
}

// star race: each reports their score when their minute ends; highest wins
{
	const g = initRaceRoom('stars', [1, 2], 's');
	raceReport(g, 1, 12, false); // a mid-round update
	raceReport(g, 1, 20, true);
	assert.throws(() => raceReport(g, 2, STARS_MAX + 1, true), /Bad level/);
	assert.equal(g.result, null);
	raceReport(g, 2, 31, true);
	assert.equal(g.result, 'done');
	assert.deepEqual(raceWinners(g), [2]);
}

console.log('kids-check: all assertions passed');
