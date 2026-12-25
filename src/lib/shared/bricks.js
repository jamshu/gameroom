// Brick Breaker rules + physics on a fixed W×H field (the canvas scales it, so
// every phone plays the same game — fair for races). Bounce the ball off the
// paddle to break bricks; catch the capsules some bricks drop. 3 lives, 12
// hand-drawn levels that loop tougher. The component owns drawing/input.

export const W = 400;
export const H = 640;
export const BALL_R = 7;
export const COLS = 8;
export const PAD_Y = 586;
export const PAD_H = 14;
const PAD_W = 84;
const WIDE_W = 132;
const SIDE = 12;
const GAP = 4;
const TOP = 70;
const BRICK_H = 22;
export const BRICK_W = (W - 2 * SIDE - GAP * (COLS - 1)) / COLS;
const DROP_V = 170;
const MAX_BALLS = 6;
const SHOT_V = 720;

/** Timed power-ups and how long each lasts (s). multi and life are instant. */
export const TIMED = { wide: 12, fire: 8, slow: 10, magnet: 12, laser: 8 };
// drop odds per breakable brick, cumulative order below (~21% drop something)
const DROPS = [
	['wide', 0.04],
	['multi', 0.035],
	['fire', 0.025],
	['slow', 0.025],
	['magnet', 0.025],
	['laser', 0.025],
	['life', 0.01]
];

// 1-3 = hits to break, # = steel (unbreakable), B = bomb (blasts its neighbours)
export const LEVELS = [
	['11111111', '11111111', '11111111', '11111111', '11111111'],
	['...11...', '..1111..', '.111111.', '11111111', '22222222'],
	['..1..1..', '...11...', '..1111..', '.11BB11.', '11111111', '1.1111.1', '1.1..1.1', '..1..1..'],
	['.11..11.', '11111111', '111BB111', '11111111', '.111111.', '..1111..', '...11...'],
	['1.1.1.1.', '.2.2.2.2', '1.1.1.1.', '.2.2.2.2', '1.1.1.1.', '.2.2.2.2'],
	['2#2222#2', '2#1111#2', '2#1BB1#2', '2#1111#2', '2######2'],
	['..1111..', '.111111.', '11.11.11', '11111111', '1.1111.1', '11....11', '.111111.', '..1111..'],
	['11111111', '1B1111B1', '11111111', '111BB111', '11111111', '1B1111B1', '11111111'],
	['...33...', '..2222..', '.111111.', '111BB111', '.111111.', '..2222..', '...33...'],
	['22....22', '11.##.11', '11.33.11', '11.33.11', '11.##.11', '22111122'],
	['1......1', '21....12', '321..123', 'B321123B', '.B3223B.', '..B33B..'],
	['3#3333#3', '32222223', '2BB11BB2', '21111112', '2.1..1.2', '#.#..#.#']
];

/** Ball speed for a level (px/s). */
const speedFor = (level) => Math.min(620, 360 + 22 * (level - 1));

/** Bricks for a level; `rng` decides which ones drop a capsule. The maps
 *  loop, and each loop adds a hit to every breakable brick (max 3). */
export function levelBricks(level, rng) {
	const map = LEVELS[(level - 1) % LEVELS.length];
	const loop = Math.floor((level - 1) / LEVELS.length);
	const out = [];
	map.forEach((line, r) =>
		[...line].forEach((ch, c) => {
			if (ch === '.') return;
			const x = SIDE + c * (BRICK_W + GAP);
			const y = TOP + r * (BRICK_H + GAP);
			const k = { x, y, w: BRICK_W, h: BRICK_H, row: r, col: c, hp: 1, max: 1, drop: null };
			if (ch === '#') k.steel = true;
			else if (ch === 'B') k.bomb = true;
			else {
				k.hp = k.max = Math.min(3, Number(ch) + loop);
				let d = rng();
				for (const [kind, p] of DROPS) if ((d -= p) < 0) (k.drop = kind), (d = Infinity);
			}
			out.push(k);
		})
	);
	return out;
}

export function newGame(rng = Math.random) {
	const g = { rng, level: 1, lives: 3, score: 0, serves: 0, state: 'ready', pad: { x: W / 2, w: PAD_W }, fx: {}, balls: [], caps: [], shots: [], shotIn: 0, events: [] };
	g.bricks = levelBricks(1, rng);
	serve(g);
	return g;
}

function serve(g) {
	g.state = 'ready';
	g.balls = [{ x: g.pad.x, y: PAD_Y - BALL_R, vx: 0, vy: 0 }];
	g.caps = [];
	g.shots = [];
	g.fx = {};
}

function aimUp(b, off, sp) {
	// off -1..1 across the paddle: centre = straight up, edges = ~60°
	b.vx = Math.sin(off * 1.05) * sp;
	b.vy = -Math.cos(off * 1.05) * sp;
}

function launch(g) {
	// a little sideways so serves differ — no rng, so racers' drops stay in step
	aimUp(g.balls[0], (((g.serves++ * 0.37) % 1) - 0.5) * 0.3, speedFor(g.level));
	g.state = 'play';
	g.events.push({ type: 'launch' });
}

function release(g) {
	for (const b of g.balls)
		if (b.stuck != null) {
			aimUp(b, b.stuck / (g.pad.w / 2), b.sp);
			b.stuck = null;
			g.events.push({ type: 'launch' });
		}
}

/** Did ball `b` touch brick `k`? Returns the bounce axis ('x' | 'y') or null. */
function touch(b, k) {
	const cx = Math.max(k.x, Math.min(b.x, k.x + k.w));
	const cy = Math.max(k.y, Math.min(b.y, k.y + k.h));
	if ((b.x - cx) ** 2 + (b.y - cy) ** 2 > BALL_R * BALL_R) return null;
	// side hit if the ball is beside the brick more than above/below it
	const sx = Math.abs(b.x - (k.x + k.w / 2)) - k.w / 2;
	const sy = Math.abs(b.y - (k.y + k.h / 2)) - k.h / 2;
	return sx > sy ? 'x' : 'y';
}

function bounce(b, k, axis) {
	if (axis === 'x') b.vx = (b.x < k.x + k.w / 2 ? -1 : 1) * Math.abs(b.vx);
	else b.vy = (b.y < k.y + k.h / 2 ? -1 : 1) * Math.abs(b.vy);
}

/** Damage brick `k` (all the way if `smash`). Bombs blast their 8 neighbours. */
function damage(g, k, smash) {
	if (k.hp <= 0) return;
	if (k.steel) return void g.events.push({ type: 'steel', x: k.x + k.w / 2, y: k.y + k.h / 2 });
	k.hp = smash ? 0 : k.hp - 1;
	const cx = k.x + k.w / 2;
	const cy = k.y + k.h / 2;
	if (k.hp) {
		g.score += 5;
		return void g.events.push({ type: 'dent', x: cx, y: cy, pts: 5 });
	}
	const pts = k.bomb ? 25 : 10 * k.max;
	g.score += pts;
	g.events.push({ type: k.bomb ? 'boom' : 'brick', x: cx, y: cy, row: k.row, pts });
	if (k.drop) g.caps.push({ x: cx, y: cy, kind: k.drop });
	if (k.bomb)
		for (const n of g.bricks)
			if (n !== k && !n.steel && Math.abs(n.row - k.row) <= 1 && Math.abs(n.col - k.col) <= 1) damage(g, n, true);
}

function apply(g, kind) {
	if (TIMED[kind]) g.fx[kind] = TIMED[kind];
	else if (kind === 'life') g.lives = Math.min(5, g.lives + 1);
	else if (kind === 'multi')
		for (const b of g.balls.slice()) {
			if (g.balls.length >= MAX_BALLS) break;
			const sp = Math.hypot(b.vx, b.vy) || b.sp || speedFor(g.level);
			for (const off of [-0.6, 0.6]) {
				const n = { x: b.x, y: Math.min(b.y, PAD_Y - BALL_R - 1), vx: 0, vy: 0 };
				aimUp(n, off, sp); // the new balls fly up and out either side
				g.balls.push(n);
			}
		}
	g.events.push({ type: 'catch', kind });
}

function move(g, b, dt) {
	b.x += b.vx * dt;
	b.y += b.vy * dt;
	if (b.x < BALL_R) (b.x = BALL_R), (b.vx = Math.abs(b.vx)), g.events.push({ type: 'wall' });
	if (b.x > W - BALL_R) (b.x = W - BALL_R), (b.vx = -Math.abs(b.vx)), g.events.push({ type: 'wall' });
	if (b.y < BALL_R) (b.y = BALL_R), (b.vy = Math.abs(b.vy)), g.events.push({ type: 'wall' });

	const p = g.pad;
	if (b.vy > 0 && b.y + BALL_R >= PAD_Y && b.y - BALL_R <= PAD_Y + PAD_H && Math.abs(b.x - p.x) <= p.w / 2 + BALL_R) {
		b.y = PAD_Y - BALL_R;
		if (g.fx.magnet) {
			b.stuck = b.x - p.x;
			b.sp = Math.hypot(b.vx, b.vy);
		} else aimUp(b, Math.max(-1, Math.min(1, (b.x - p.x) / (p.w / 2))), Math.hypot(b.vx, b.vy));
		g.events.push({ type: 'paddle', x: b.x });
		return;
	}

	for (const k of g.bricks) {
		if (k.hp <= 0) continue;
		const axis = touch(b, k);
		if (!axis) continue;
		// a fireball burns straight through anything but steel
		if (!(g.fx.fire && !k.steel)) bounce(b, k, axis);
		damage(g, k, !!g.fx.fire);
		break; // one brick per substep keeps bounces sane
	}
}

/** Advance `g` by dt. `input.x` = where the paddle should go (field px),
 *  `input.launch` = serve the waiting ball / let go of magnet-held ones. */
export function step(g, dt, input = {}) {
	if (g.state === 'over') return;
	const p = g.pad;
	for (const k in g.fx) {
		g.fx[k] -= dt;
		if (g.fx[k] <= 0) {
			delete g.fx[k];
			if (k === 'magnet') release(g);
		}
	}
	p.w += ((g.fx.wide ? WIDE_W : PAD_W) - p.w) * Math.min(1, dt * 10);
	if (input.x != null) p.x = Math.max(p.w / 2, Math.min(W - p.w / 2, input.x));

	if (g.state === 'ready') {
		g.balls[0].x = p.x;
		if (input.launch) launch(g);
		return;
	}
	if (input.launch) release(g);

	const t = dt * (g.fx.slow ? 0.6 : 1);
	const n = 6;
	for (let i = 0; i < n; i++)
		for (const b of g.balls) {
			if (b.stuck != null) b.x = p.x + b.stuck;
			else move(g, b, t / n);
		}

	if (g.fx.laser && (g.shotIn -= dt) <= 0) {
		g.shotIn = 0.35;
		g.shots.push({ x: p.x - p.w / 2 + 8, y: PAD_Y }, { x: p.x + p.w / 2 - 8, y: PAD_Y });
		g.events.push({ type: 'zap' });
	}
	g.shots = g.shots.filter((s) => {
		const prev = s.y;
		s.y -= SHOT_V * dt;
		// lowest brick the shot passed through this frame
		let hit = null;
		for (const k of g.bricks)
			if (k.hp > 0 && s.x >= k.x && s.x <= k.x + k.w && k.y <= prev && k.y + k.h >= s.y && (!hit || k.y > hit.y)) hit = k;
		if (hit) return damage(g, hit, false), false;
		return s.y > 0;
	});

	g.caps = g.caps.filter((c) => {
		c.y += DROP_V * dt;
		if (c.y >= PAD_Y - 8 && c.y <= PAD_Y + PAD_H + 8 && Math.abs(c.x - p.x) <= p.w / 2 + 10) return apply(g, c.kind), false;
		return c.y < H + 20;
	});

	g.balls = g.balls.filter((b) => b.y - BALL_R < H);
	if (!g.balls.length) {
		g.lives--;
		g.events.push({ type: 'lose' });
		if (g.lives <= 0) {
			g.state = 'over';
			g.balls = [];
		} else serve(g);
		return;
	}

	if (g.bricks.every((k) => k.steel || k.hp <= 0)) {
		g.score += 100 * g.level;
		g.events.push({ type: 'level', pts: 100 * g.level });
		g.level++;
		g.bricks = levelBricks(g.level, g.rng);
		serve(g);
	}
}
