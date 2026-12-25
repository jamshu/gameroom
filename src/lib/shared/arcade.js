// Kid arcade games (Balloon Pop, Star Catcher). The pages own the canvas loop
// and the drawing; these are the rules worth a check (arcade-check.js).

/** Balloon colours: body, highlight and shadow tones (canvas can't color-mix). */
export const BALLOONS = [
	{ name: 'red', hex: '#ff4d5e', light: '#ffb3bb', dark: '#b3132a' },
	{ name: 'orange', hex: '#ff9f1c', light: '#ffd8a0', dark: '#b85c00' },
	{ name: 'yellow', hex: '#ffd60a', light: '#fff3a6', dark: '#b38f00' },
	{ name: 'green', hex: '#2ec46f', light: '#a8f0c6', dark: '#11753d' },
	{ name: 'blue', hex: '#3a86ff', light: '#b3d0ff', dark: '#1447a8' },
	{ name: 'purple', hex: '#a259ff', light: '#dcc2ff', dark: '#5d1fb3' }
];

/** A balloon just below the bottom edge. ~40% are the called colour, so a
 *  round never starves the player of something to pop. */
export function spawnBalloon(rng, w, h, target) {
	const r = Math.max(26, Math.min(w, h) * 0.085) * (0.85 + rng() * 0.3);
	return {
		x: r + rng() * Math.max(1, w - 2 * r),
		y: h + r * 1.6,
		r,
		color: rng() < 0.4 ? target : Math.floor(rng() * BALLOONS.length),
		vy: (45 + rng() * 45) * Math.max(0.7, h / 700),
		phase: rng() * Math.PI * 2,
		wob: 0
	};
}

/** Index of the front-most balloon under (x, y), or -1. Drawn in array order,
 *  so the last hit is on top. Hit area is a little bigger than the drawn
 *  ellipse (r × 1.2r): small fingers, swaying targets. */
export function hitBalloon(list, x, y) {
	for (let i = list.length - 1; i >= 0; i--) {
		const b = list[i];
		const dx = (x - b.x) / (b.r * 1.25);
		const dy = (y - b.y) / (b.r * 1.45);
		if (dx * dx + dy * dy <= 1) return i;
	}
	return -1;
}

/** A falling star above the top edge. 1 in 8 is a big gold one worth 3. */
export function spawnStar(rng, w, speed = 1) {
	const big = rng() < 0.125;
	return {
		x: 24 + rng() * Math.max(1, w - 48),
		y: -30,
		r: big ? 24 : 16,
		vy: (130 + rng() * 70) * speed,
		spin: rng() * Math.PI * 2,
		value: big ? 3 : 1
	};
}

/** Did the catcher (centre x, top y, width w, height h) catch the star? Only
 *  its open top counts — a star that slips past the rim is gone. */
export function caught(star, c) {
	return (
		star.y + star.r >= c.y &&
		star.y - star.r <= c.y + c.h * 0.4 &&
		Math.abs(star.x - c.x) <= c.w / 2 + star.r * 0.4
	);
}
