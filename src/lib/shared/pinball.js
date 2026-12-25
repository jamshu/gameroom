// Pinball: table layout + physics. Pure and isomorphic — the page draws, this
// moves. Logical units: the table is W × H; the page scales it to the canvas.
// Fixed substeps keep a fast ball from tunnelling through flippers and walls.
// Checked by pinball-check.js.

export const W = 388;
export const H = 720;
export const BALL_R = 8;
export const BALLS = 3;

const G = 1150; // table slope, units/s²
const SUB = 10; // physics substeps per frame
const MAX_V = 1900;
const FLIP_R = 7; // flipper half-thickness
const FLIP_UP = 28; // rad/s swinging up
const FLIP_DOWN = 16;
const LANE_X = 360; // shooter-lane wall
const POINTS = { bumper: 100, sling: 10, lane: 50, lanes: 1000 };

/** Left-side x mirrored onto the right. The playfield (excluding the shooter
 *  lane) is symmetric about the line x = LANE_X / 2. */
const m = (x) => LANE_X - x;

/** Arc as wall segments, angles in radians (screen coords: y down). */
function arc(cx, cy, r, a0, a1, n) {
	const out = [];
	for (let i = 0; i < n; i++) {
		const t0 = a0 + ((a1 - a0) * i) / n;
		const t1 = a0 + ((a1 - a0) * (i + 1)) / n;
		out.push([cx + Math.cos(t0) * r, cy + Math.sin(t0) * r, cx + Math.cos(t1) * r, cy + Math.sin(t1) * r]);
	}
	return out;
}

function table() {
	const walls = [
		[16, 700, 16, 170], // left
		...arc(200, 178, 184, Math.PI, Math.PI * 2, 18), // the dome, over the lane too
		[W - 4, 178, W - 4, 700], // right outer
		[LANE_X, 700, LANE_X, 230], // shooter-lane wall
		[LANE_X, 668, W - 4, 668], // plunger tip
		[16, 540, 112, 600], // left inlane guide
		[m(16), 540, m(112), 600], // right inlane guide
		// top-lane dividers
		[150, 96, 150, 136],
		[210, 96, 210, 136],
		// slingshot backs (the kicking faces are in `slings`)
		[60, 466, 60, 536],
		[60, 536, 104, 562],
		[m(60), 466, m(60), 536],
		[m(60), 536, m(104), 562]
	];
	return {
		walls,
		slings: [
			{ a: [60, 466], b: [104, 562], dir: 1, lit: 0 },
			{ a: [m(60), 466], b: [m(104), 562], dir: -1, lit: 0 }
		],
		bumpers: [
			{ x: 122, y: 250, r: 22, lit: 0 },
			{ x: m(122), y: 250, r: 22, lit: 0 },
			{ x: 180, y: 326, r: 22, lit: 0 }
		],
		lanes: [120, 180, 240].map((x) => ({ x, y: 118, r: 9, on: false, cool: 0 })),
		flippers: [
			{ px: 120, py: 606, len: 62, rest: 0.5, up: -0.45, side: 1, t: 0, ang: 0.5 },
			{ px: m(120), py: 606, len: 62, rest: Math.PI - 0.5, up: Math.PI + 0.45, side: -1, t: 0, ang: Math.PI - 0.5 }
		]
	};
}

const READY = { x: (LANE_X + W - 4) / 2, y: 668 - BALL_R - 0.5 };

export function newGame(balls = BALLS) {
	return {
		...table(),
		ball: { x: READY.x, y: READY.y, vx: 0, vy: 0 },
		state: 'ready', // ready (on the plunger) | play | over
		charge: 0,
		score: 0,
		mult: 1,
		ballsLeft: balls,
		events: [] // drained by the page each frame: sounds, sparks, popups
	};
}

export const flipperTip = (f) => [f.px + Math.cos(f.ang) * f.len, f.py + Math.sin(f.ang) * f.len];

/** Push the ball out of a capsule (segment a→b, radius rad) and bounce it off,
 *  relative to the surface's own velocity at the contact. Returns the normal
 *  and the closing speed, or null for no contact. */
function hitSegment(b, ax, ay, bx, by, rad, e, surf) {
	const dx = bx - ax;
	const dy = by - ay;
	const t = Math.max(0, Math.min(1, ((b.x - ax) * dx + (b.y - ay) * dy) / (dx * dx + dy * dy)));
	const cx = ax + t * dx;
	const cy = ay + t * dy;
	let nx = b.x - cx;
	let ny = b.y - cy;
	const d = Math.hypot(nx, ny);
	const min = BALL_R + rad;
	if (d >= min || d === 0) return null;
	nx /= d;
	ny /= d;
	b.x = cx + nx * min;
	b.y = cy + ny * min;
	const [sx, sy] = surf ? surf(cx, cy) : [0, 0];
	const vn = (b.vx - sx) * nx + (b.vy - sy) * ny;
	if (vn < 0) {
		b.vx -= (1 + e) * vn * nx;
		b.vy -= (1 + e) * vn * ny;
	}
	return { nx, ny, vn };
}

function add(g, kind, x, y) {
	const pts = POINTS[kind] * g.mult;
	g.score += pts;
	g.events.push({ kind, x, y, pts });
}

/**
 * Advance the game by dt seconds. `input` = { left, right, launch } (held
 * buttons). Launch charges while held in the ready state and fires on release.
 */
export function step(g, dt, input = {}) {
	if (g.state === 'over') return g;
	const b = g.ball;

	if (g.state === 'ready') {
		b.x = READY.x;
		b.y = READY.y;
		b.vx = b.vy = 0;
		if (input.launch) g.charge = Math.min(1, g.charge + dt * 1.4);
		else if (g.charge > 0) {
			b.vy = -(1050 + 650 * g.charge);
			g.events.push({ kind: 'launch', power: g.charge });
			g.charge = 0;
			g.state = 'play';
		}
	}

	const h = dt / SUB;
	for (let s = 0; s < SUB; s++) {
		// flippers: move toward held/rest, remembering angular speed for the hit
		for (const f of g.flippers) {
			const held = f.side === 1 ? input.left : input.right;
			const prevT = f.t;
			const span = Math.abs(f.up - f.rest);
			f.t = held ? Math.min(1, f.t + (FLIP_UP / span) * h) : Math.max(0, f.t - (FLIP_DOWN / span) * h);
			const prev = f.rest + (f.up - f.rest) * prevT;
			f.ang = f.rest + (f.up - f.rest) * f.t;
			f.w = (f.ang - prev) / h;
			if (held && prevT === 0 && s === 0) g.events.push({ kind: 'flip' });
		}
		for (const o of [...g.bumpers, ...g.slings]) o.lit = Math.max(0, o.lit - h);
		for (const l of g.lanes) l.cool = Math.max(0, l.cool - h);

		if (g.state !== 'play') continue;

		b.vy += G * h;
		const sp = Math.hypot(b.vx, b.vy);
		if (sp > MAX_V) {
			b.vx *= MAX_V / sp;
			b.vy *= MAX_V / sp;
		}
		b.x += b.vx * h;
		b.y += b.vy * h;

		for (const w of g.walls) hitSegment(b, w[0], w[1], w[2], w[3], 0, 0.45);

		for (const sl of g.slings) {
			const c = hitSegment(b, sl.a[0], sl.a[1], sl.b[0], sl.b[1], 0, 0.5);
			// only the inward face kicks, and only on a real hit
			if (c && c.vn < -60 && Math.sign(c.nx) === sl.dir) {
				b.vx += c.nx * 420;
				b.vy += c.ny * 420;
				sl.lit = 0.15;
				add(g, 'sling', b.x, b.y);
			}
		}

		for (const bp of g.bumpers) {
			let nx = b.x - bp.x;
			let ny = b.y - bp.y;
			const d = Math.hypot(nx, ny);
			const min = bp.r + BALL_R;
			if (d >= min || d === 0) continue;
			nx /= d;
			ny /= d;
			b.x = bp.x + nx * min;
			b.y = bp.y + ny * min;
			const vn = b.vx * nx + b.vy * ny;
			const kick = 560;
			if (vn < kick) {
				b.vx += (kick - vn) * nx;
				b.vy += (kick - vn) * ny;
			}
			bp.lit = 0.18;
			add(g, 'bumper', bp.x, bp.y);
		}

		for (const f of g.flippers) {
			const [tx, ty] = flipperTip(f);
			hitSegment(b, f.px, f.py, tx, ty, FLIP_R, 0.3, (cx, cy) => [-f.w * (cy - f.py), f.w * (cx - f.px)]);
		}

		for (const l of g.lanes) {
			if (l.cool || Math.hypot(b.x - l.x, b.y - l.y) > l.r + BALL_R) continue;
			l.cool = 0.6;
			if (!l.on) {
				l.on = true;
				add(g, 'lane', l.x, l.y);
				if (g.lanes.every((x) => x.on)) {
					add(g, 'lanes', 180, 140);
					g.mult = Math.min(5, g.mult + 1);
					for (const x of g.lanes) x.on = false;
				}
			}
		}

		// dropped back into the shooter lane: rest on the plunger again
		if (b.x > LANE_X && b.y > 640 && Math.hypot(b.vx, b.vy) < 40) {
			g.state = 'ready';
			g.charge = 0;
		}

		if (b.y > H + 20) {
			g.ballsLeft--;
			g.mult = 1;
			g.events.push({ kind: 'drain' });
			g.state = g.ballsLeft > 0 ? 'ready' : 'over';
			b.x = READY.x;
			b.y = READY.y;
			b.vx = b.vy = 0;
			break;
		}
	}
	return g;
}
