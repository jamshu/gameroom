// node src/lib/shared/bricks-check.js
import assert from 'node:assert/strict';
import { newGame, step, levelBricks, PAD_Y, BALL_R, H } from './bricks.js';

const DT = 1 / 60;
const fixed = () => 0.5; // no drops (0.5 > all drop thresholds), straight serve

// waiting ball rides the paddle
{
	const g = newGame(fixed);
	step(g, DT, { x: 100 });
	assert.equal(g.state, 'ready');
	assert.equal(g.balls[0].x, 100);
}

// serve goes straight up, breaks a brick, scores, comes back down
{
	const g = newGame(fixed);
	const n = g.bricks.length;
	step(g, DT, { launch: true });
	assert.equal(g.state, 'play');
	assert.ok(g.balls[0].vy < 0);
	for (let i = 0; i < 90 && g.score === 0; i++) step(g, DT, {});
	assert.equal(g.score, 10);
	assert.equal(g.bricks.filter((k) => k.hp > 0).length, n - 1);
	assert.ok(g.balls[0].vy > 0, 'bounced back down');
}

// paddle edge sends the ball off at an angle; centre sends it straight up
{
	const g = newGame(fixed);
	g.state = 'play';
	g.balls = [{ x: 200 + 35, y: PAD_Y - BALL_R - 2, vx: 0, vy: 300 }];
	step(g, DT, {});
	assert.ok(g.balls[0].vy < 0 && g.balls[0].vx > 100, 'edge hit angles right');
}

// missing costs a life; three misses ends the game
{
	const g = newGame(fixed);
	for (let life = 3; life >= 1; life--) {
		g.state = 'play';
		g.balls = [{ x: 20, y: H + BALL_R, vx: 0, vy: 300 }];
		step(g, DT, { x: 380 });
		assert.equal(g.lives, life - 1);
	}
	assert.equal(g.state, 'over');
	step(g, DT, { launch: true });
	assert.equal(g.state, 'over');
}

// clearing the last brick gives a level bonus and serves the next level
{
	const g = newGame(fixed);
	g.bricks.forEach((k, i) => (k.hp = i === 0 ? 1 : 0));
	const k = g.bricks[0];
	g.state = 'play';
	g.balls = [{ x: k.x + k.w / 2, y: k.y + k.h + BALL_R + 1, vx: 0, vy: -300 }];
	step(g, DT, {});
	assert.equal(g.level, 2);
	assert.equal(g.score, 10 + 100);
	assert.equal(g.state, 'ready');
}

// catching a multi capsule splits the ball into three; wide widens the paddle
{
	const g = newGame(fixed);
	g.state = 'play';
	g.balls = [{ x: 200, y: 300, vx: 0, vy: -300 }];
	g.caps = [{ x: 200, y: PAD_Y - 2, kind: 'multi' }, { x: 200, y: PAD_Y, kind: 'wide' }];
	step(g, DT, { x: 200 });
	assert.equal(g.balls.length, 3);
	assert.ok(g.wide > 0);
	for (let i = 0; i < 30; i++) step(g, DT, { x: 200 });
	assert.ok(g.pad.w > 120);
}

// same seed, same drops (race fairness); later levels have tough bricks
{
	const seq = (s) => () => ((s = (s * 16807) % 2147483647), s / 2147483647);
	const a = levelBricks(3, seq(7)).map((k) => k.drop).join();
	const b = levelBricks(3, seq(7)).map((k) => k.drop).join();
	assert.equal(a, b);
	assert.ok(levelBricks(2, fixed).some((k) => k.hp === 2));
	assert.ok(levelBricks(1, fixed).every((k) => k.hp === 1));
}

console.log('bricks-check ok');
