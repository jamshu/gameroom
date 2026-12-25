// Brick Breaker rules + physics on a fixed W×H field (the canvas scales it, so
// every phone plays the same game — fair for races). Bounce the ball off the
// paddle to break bricks; catch the capsules some bricks drop. 3 lives, endless
// levels. The component owns drawing/input; this is the part worth a check.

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
const TOP = 78;
const BRICK_H = 22;
export const BRICK_W = (W - 2 * SIDE - GAP * (COLS - 1)) / COLS;
const DROP_V = 170;
const MAX_BALLS = 6;

/** Ball speed for a level (px/s). */
const speedFor = (level) => Math.min(640, 360 + 35 * (level - 1));

// Level shapes: which (row, col) cells hold a brick. Cycles, getting taller.
const SHAPES = [
	() => true,
	(r, c) => Math.abs(c - 3.5) <= r * 0.75 + 0.5, // pyramid
	(r, c) => (r + c) % 2 === 0 || r === 0, // checker
	(r, c) => Math.abs(c - 3.5) + Math.abs(r - 3) <= 4.5, // diamond
	(r, c) => c !== 3 && c !== 4 // two towers
];

/** Bricks for a level; `rng` decides which ones drop a capsule. */
export function levelBricks(level, rng) {
	const rows = Math.min(8, 4 + level);
	const shape = SHAPES[(level - 1) % SHAPES.length];
	const out = [];
	for (let r = 0; r < rows; r++)
		for (let c = 0; c < COLS; c++) {
			if (!shape(r, c)) continue;
			const hp = level > 1 && (r + level) % 3 === 0 ? 2 : 1;
			const d = rng();
			const drop = d < 0.08 ? 'wide' : d < 0.14 ? 'multi' : d < 0.16 ? 'life' : null;
			out.push({ x: SIDE + c * (BRICK_W + GAP), y: TOP + r * (BRICK_H + GAP), w: BRICK_W, h: BRICK_H, hp, max: hp, row: r, drop });
		}
	return out;
}

export function newGame(rng = Math.random) {
	const g = { rng, level: 1, lives: 3, score: 0, state: 'ready', pad: { x: W / 2, w: PAD_W }, wide: 0, balls: [], caps: [], events: [] };
	g.bricks = levelBricks(1, rng);
	serve(g);
	return g;
}

function serve(g) {
	g.state = 'ready';
	g.balls = [{ x: g.pad.x, y: PAD_Y - BALL_R, vx: 0, vy: 0 }];
	g.caps = [];
}

function launch(g) {
	const sp = speedFor(g.level);
	const a = (g.rng() - 0.5) * 0.6; // a little sideways so serves differ
	g.balls[0].vx = Math.sin(a) * sp;
	g.balls[0].vy = -Math.cos(a) * sp;
	g.state = 'play';
	g.events.push({ type: 'launch' });
}

/** Bounce `b` off brick `k` if they touch. Returns true on a hit. */
function hitBrick(b, k) {
	const cx = Math.max(k.x, Math.min(b.x, k.x + k.w));
	const cy = Math.max(k.y, Math.min(b.y, k.y + k.h));
	const dx = b.x - cx;
	const dy = b.y - cy;
	if (dx * dx + dy * dy > BALL_R * BALL_R) return false;
	// side hit if the ball is beside the brick more than above/below it
	const sx = Math.max(0, Math.abs(b.x - (k.x + k.w / 2)) - k.w / 2);
	const sy = Math.max(0, Math.abs(b.y - (k.y + k.h / 2)) - k.h / 2);
	if (sx > sy) b.vx = Math.sign(dx || -b.vx) * Math.abs(b.vx);
	else b.vy = Math.sign(dy || -b.vy) * Math.abs(b.vy);
	return true;
}

function apply(g, kind) {
	if (kind === 'wide') g.wide = 12;
	else if (kind === 'life') g.lives = Math.min(5, g.lives + 1);
	else if (kind === 'multi')
		for (const b of g.balls.slice()) {
			if (g.balls.length >= MAX_BALLS) break;
			for (const a of [-0.4, 0.4]) {
				const c = Math.cos(a);
				const s = Math.sin(a);
				g.balls.push({ x: b.x, y: b.y, vx: b.vx * c - b.vy * s, vy: b.vx * s + b.vy * c });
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
		// where it lands on the paddle steers it: centre = straight up, edges = ~60°
		const off = Math.max(-1, Math.min(1, (b.x - p.x) / (p.w / 2)));
		const sp = Math.hypot(b.vx, b.vy);
		b.vx = Math.sin(off * 1.05) * sp;
		b.vy = -Math.cos(off * 1.05) * sp;
		b.y = PAD_Y - BALL_R;
		g.events.push({ type: 'paddle', x: b.x });
	}

	for (const k of g.bricks) {
		if (k.hp <= 0 || !hitBrick(b, k)) continue;
		k.hp--;
		const pts = k.hp ? 5 : 10 * k.max;
		g.score += pts;
		g.events.push({ type: k.hp ? 'dent' : 'brick', x: k.x + k.w / 2, y: k.y + k.h / 2, row: k.row, pts });
		if (!k.hp && k.drop) g.caps.push({ x: k.x + k.w / 2, y: k.y + k.h / 2, kind: k.drop });
		break; // one brick per substep keeps bounces sane
	}
}

/** Advance `g` by dt. `input.x` = where the paddle should go (field px),
 *  `input.launch` = serve the waiting ball. */
export function step(g, dt, input = {}) {
	if (g.state === 'over') return;
	const p = g.pad;
	g.wide = Math.max(0, g.wide - dt);
	p.w += ((g.wide ? WIDE_W : PAD_W) - p.w) * Math.min(1, dt * 10);
	if (input.x != null) p.x = Math.max(p.w / 2, Math.min(W - p.w / 2, input.x));

	if (g.state === 'ready') {
		g.balls[0].x = p.x;
		if (input.launch) launch(g);
		return;
	}

	const n = 6;
	for (let i = 0; i < n; i++) for (const b of g.balls) move(g, b, dt / n);

	g.caps = g.caps.filter((c) => {
		c.y += DROP_V * dt;
		if (c.y >= PAD_Y - 8 && c.y <= PAD_Y + PAD_H + 8 && Math.abs(c.x - p.x) <= p.w / 2 + 10) return apply(g, c.kind), false;
		return c.y < H + 20;
	});

	g.balls = g.balls.filter((b) => b.y - BALL_R < H);
	if (!g.balls.length) {
		g.lives--;
		g.wide = 0;
		g.events.push({ type: 'lose' });
		if (g.lives <= 0) {
			g.state = 'over';
			g.balls = [];
		} else serve(g);
		return;
	}

	if (g.bricks.every((k) => k.hp <= 0)) {
		g.score += 100 * g.level;
		g.events.push({ type: 'level', pts: 100 * g.level });
		g.level++;
		g.bricks = levelBricks(g.level, g.rng);
		serve(g);
	}
}
