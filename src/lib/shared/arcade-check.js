// node src/lib/shared/arcade-check.js
import assert from 'node:assert/strict';
import { BALLOONS, spawnBalloon, hitBalloon, spawnStar, caught } from './arcade.js';
import { makeRng } from './rng.js';

const rng = makeRng('arcade');

// balloons spawn below the screen, inside it horizontally, and favour the target
let hits = 0;
for (let i = 0; i < 2000; i++) {
	const b = spawnBalloon(rng, 400, 700, 2);
	assert.ok(b.y > 700 && b.x >= b.r && b.x <= 400 - b.r && b.vy > 0);
	assert.ok(b.color >= 0 && b.color < BALLOONS.length);
	if (b.color === 2) hits++;
}
assert.ok(hits > 2000 * 0.4, `target colour too rare: ${hits}`);

// hit test: centre hits, far miss, overlapping → the top (last) one
const a = { x: 100, y: 100, r: 30 };
const b = { x: 120, y: 100, r: 30 };
assert.equal(hitBalloon([a], 100, 100), 0);
assert.equal(hitBalloon([a], 100, 140), 0); // inside the generous vertical pad
assert.equal(hitBalloon([a], 200, 100), -1);
assert.equal(hitBalloon([a, b], 110, 100), 1);

// stars start above the screen; catching needs the rim, not the side
const s = spawnStar(rng, 400);
assert.ok(s.y < 0 && s.vy > 0 && (s.value === 1 || s.value === 3));
const c = { x: 200, y: 600, w: 120, h: 70 };
assert.ok(caught({ x: 200, y: 590, r: 16 }, c));
assert.ok(caught({ x: 262, y: 600, r: 16 }, c)); // just over the rim edge
assert.ok(!caught({ x: 300, y: 600, r: 16 }, c)); // beside it
assert.ok(!caught({ x: 200, y: 500, r: 16 }, c)); // still above
assert.ok(!caught({ x: 200, y: 680, r: 16 }, c)); // already past the rim

console.log('arcade-check: ok');
