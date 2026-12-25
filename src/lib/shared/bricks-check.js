// node src/lib/shared/bricks-check.js
import assert from 'node:assert/strict';
import { newGame, step, levelBricks, LEVELS, COLS, PAD_Y, BALL_R, H } from './bricks.js';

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
	assert.ok(g.fx.wide > 0);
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


// every map is COLS wide and only uses known cells
for (const m of LEVELS) for (const line of m) assert.match(line, new RegExp(`^[.123#B]{${COLS}}$`), line);

const lone = (bricks) => {
	const g = newGame(fixed);
	g.bricks = bricks.map((b, i) => ({ x: 100 + b.col * 44, y: 200 + b.row * 26, w: 40, h: 22, hp: 1, max: 1, drop: null, ...b }));
	g.state = 'play';
	return g;
};
const shoot = (g, k) => (g.balls = [{ x: k.x + k.w / 2, y: k.y + k.h + BALL_R + 1, vx: 0, vy: -300 }]);

// steel never breaks and doesn't count towards clearing the level
{
	const g = lone([{ row: 0, col: 0, steel: true }, { row: 0, col: 3 }]);
	shoot(g, g.bricks[0]);
	step(g, DT, {});
	assert.equal(g.bricks[0].hp, 1);
	assert.ok(g.balls[0].vy > 0, 'bounced off steel');
	shoot(g, g.bricks[1]);
	step(g, DT, {});
	assert.equal(g.level, 2, 'only steel left = cleared');
}

// a bomb blasts its neighbours (and chains into other bombs), never steel
{
	const g = lone([{ row: 0, col: 0, bomb: true }, { row: 0, col: 1, hp: 3, max: 3 }, { row: 1, col: 1, bomb: true }, { row: 2, col: 2 }, { row: 1, col: 0, steel: true }, { row: 0, col: 4 }]);
	shoot(g, g.bricks[0]);
	step(g, DT, {});
	assert.deepEqual(g.bricks.map((k) => k.hp), [0, 0, 0, 0, 1, 1]);
}

// a fireball smashes through tough bricks without bouncing
{
	const g = lone([{ row: 1, col: 0, hp: 3, max: 3 }, { row: 0, col: 0, hp: 2, max: 2 }, { row: 0, col: 4 }]);
	g.fx.fire = 5;
	shoot(g, g.bricks[0]);
	for (let i = 0; i < 20; i++) step(g, DT, {});
	assert.equal(g.bricks[0].hp, 0);
	assert.equal(g.bricks[1].hp, 0);
	assert.ok(g.balls[0].vy < 0, 'still flying up');
}

// magnet holds the ball on the paddle until a tap, then fires it off
{
	const g = newGame(fixed);
	g.state = 'play';
	g.fx.magnet = 5;
	g.balls = [{ x: 210, y: PAD_Y - BALL_R - 2, vx: 0, vy: 300 }];
	step(g, DT, { x: 200 });
	for (let i = 0; i < 30; i++) step(g, DT, { x: 150 });
	assert.equal(g.balls[0].x, 160, 'rides the paddle');
	step(g, DT, { x: 150, launch: true });
	assert.ok(g.balls[0].stuck == null && g.balls[0].vy < 0 && g.balls[0].vx > 0);
}

// laser shots break the lowest brick above the paddle
{
	const g = lone([{ row: 0, col: 0 }, { row: 5, col: 0 }, { row: 0, col: 4 }]);
	g.balls = [{ x: 390, y: 20, vx: 0, vy: -1 }];
	g.fx.laser = 5;
	for (let i = 0; i < 40; i++) step(g, DT, { x: g.bricks[1].x + g.pad.w / 2 - 4 });
	assert.equal(g.bricks[1].hp, 0, 'lower brick hit first');
}

// slow-mo slows the ball; timers run out
{
	const g = newGame(fixed);
	g.state = 'play';
	g.fx.slow = 0.5;
	g.balls = [{ x: 200, y: 400, vx: 0, vy: -300 }];
	step(g, 0.1, {});
	assert.ok(Math.abs(g.balls[0].y - (400 - 18)) < 0.01);
	for (let i = 0; i < 10; i++) step(g, 0.05, {});
	assert.equal(g.fx.slow, undefined);
}

// after the last map the levels loop with an extra hit on every brick
{
	const a = levelBricks(1, fixed);
	const b = levelBricks(LEVELS.length + 1, fixed);
	assert.equal(a.length, b.length);
	assert.ok(b.every((k) => k.hp === 2));
}

console.log('bricks-check ok');
