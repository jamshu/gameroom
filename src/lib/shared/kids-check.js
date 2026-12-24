// Runnable check for the kid games. Run: node src/lib/shared/kids-check.js
import assert from 'node:assert';
import { makeRng } from './rng.js';
import {
	dealMemory, tttResult, tttBotMove, sortRound, extendPattern, patternStep, PADS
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

console.log('kids-check: all assertions passed');
