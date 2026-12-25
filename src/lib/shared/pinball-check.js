// node src/lib/shared/pinball-check.js
import assert from 'node:assert/strict';
import { newGame, step, flipperTip, H } from './pinball.js';

const DT = 1 / 60;
const run = (g, secs, input = {}) => {
	for (let i = 0; i < secs * 60; i++) step(g, DT, typeof input === 'function' ? input(g, i) : input);
	return g;
};

// waiting on the plunger: the ball doesn't move until launched
{
	const g = run(newGame(), 1);
	assert.equal(g.state, 'ready');
	assert.equal(g.ball.vy, 0);
}

// a full pull reaches the top of the table and comes back into play
{
	const g = newGame();
	run(g, 0.8, { launch: true });
	assert.equal(g.charge, 1);
	step(g, DT, {});
	assert.equal(g.state, 'play');
	let top = Infinity;
	run(g, 1.2, (gg) => ((top = Math.min(top, gg.ball.y)), {}));
	assert.ok(top < 160, `launch only reached y=${top}`);
	assert.ok(g.ball.x < 360 || g.state !== 'play', 'ball should leave the shooter lane');
}

// flippers swing up when held and fall back when released
{
	const g = newGame();
	run(g, 0.2, { left: true });
	assert.equal(g.flippers[0].t, 1);
	assert.equal(g.flippers[1].t, 0);
	run(g, 0.2, {});
	assert.equal(g.flippers[0].t, 0);
}

// a ball resting on the left flipper is flung upward when it flips
{
	const g = newGame();
	g.state = 'play';
	const f = g.flippers[0];
	const [tx, ty] = flipperTip(f);
	g.ball.x = (f.px + tx) / 2 + 10;
	g.ball.y = (f.py + ty) / 2 - 18;
	run(g, 0.15, {}); // settle onto it
	run(g, 0.08, { left: true });
	assert.ok(g.ball.vy < -400, `flip should launch the ball, vy=${g.ball.vy}`);
}

// bumpers kick and score
{
	const g = newGame();
	g.state = 'play';
	const bp = g.bumpers[2];
	Object.assign(g.ball, { x: bp.x, y: bp.y - bp.r - 12, vx: 0, vy: 200 });
	run(g, 0.1, {});
	assert.ok(g.score >= 100, `bumper should score, got ${g.score}`);
	assert.ok(g.ball.vy < 0, 'bumper should kick the ball back up');
	assert.ok(g.events.some((e) => e.kind === 'bumper'));
}

// lighting all three top lanes pays the bonus and raises the multiplier
{
	const g = newGame();
	g.state = 'play';
	for (const l of g.lanes) {
		Object.assign(g.ball, { x: l.x, y: l.y, vx: 0, vy: 0 });
		step(g, DT, {});
	}
	assert.equal(g.mult, 2);
	assert.ok(g.lanes.every((l) => !l.on), 'lanes reset after the bonus');
	assert.ok(g.events.some((e) => e.kind === 'lanes'));
}

// a ball down the middle drains; three drains end the game
{
	const g = newGame();
	for (let n = 3; n > 0; n--) {
		assert.equal(g.ballsLeft, n);
		g.state = 'play';
		Object.assign(g.ball, { x: 180, y: H - 60, vx: 0, vy: 300 });
		run(g, 0.5, {});
		assert.equal(g.ballsLeft, n - 1);
	}
	assert.equal(g.state, 'over');
	const before = g.score;
	run(g, 0.5, { left: true });
	assert.equal(g.score, before, 'nothing happens after game over');
}

console.log('pinball-check: ok');
