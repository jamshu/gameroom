<script>
	// Star Catcher — stars fall from the night sky; slide the jelly catcher under
	// them. 60-second rounds, gold stars are worth 3, a run of catches climbs a
	// little tune. Canvas-drawn for smooth 60fps. Used by the solo page and the
	// room race (KidRaceBoard): a shared-seed `rng` gives everyone the same stars,
	// and `onscore(score, out)` reports every 10s and once more when time is up.
	import { onMount, untrack } from 'svelte';
	import { spawnStar, caught } from '$lib/shared/arcade.js';
	import { canvasLoop } from '$lib/canvasloop.js';
	import { getBest, recordBest } from '$lib/solo-bests.js';
	import { playNote, playCorrect, arm } from '$lib/sound.js';

	let { rng = Math.random, race = false, onscore } = $props();
	const rand = untrack(() => rng); // captured once — see BalloonPop
	const ROUND = 60; // seconds
	const TAU = Math.PI * 2;
	// C-major pentatonic, so any run of catches sounds like a melody
	const TUNE = [523.25, 587.33, 659.25, 783.99, 880, 1046.5, 1174.7, 1318.5, 1568, 1760];

	let canvas = $state(null);
	let score = $state(0);
	let left = $state(ROUND);
	let done = $state(false);
	let best = $state(untrack(() => race) ? null : getBest('stars'));
	let improved = $state(false);

	// per-frame world — plain lets
	let stars = [];
	let bits = [];
	let sky = [];
	let spawnIn = 0;
	let elapsed = 0;
	let combo = 0;
	const me = { x: 0, tx: 0, y: 0, w: 0, h: 0, squash: 0, blink: 0 };

	function newGame() {
		score = 0;
		left = ROUND;
		done = false;
		improved = false;
		stars = [];
		bits = [];
		spawnIn = 0;
		elapsed = 0;
		combo = 0;
	}

	function finish() {
		done = true;
		if (!race) {
			const res = recordBest('stars', undefined, score);
			best = res.best;
			improved = res.improved;
		}
		onscore?.(score, true);
		playCorrect();
	}

	function sparkle(x, y, n, gold) {
		for (let i = 0; i < n; i++) {
			const a = Math.random() * TAU;
			const s = 80 + Math.random() * 220;
			bits.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s - 60, life: 0.5 + Math.random() * 0.5, max: 1, size: 2 + Math.random() * 3.5, col: gold ? (i % 2 ? '#ffd23f' : '#ff9ff3') : i % 2 ? '#fff6b0' : '#ffffff' });
		}
	}

	/* ---- input ------------------------------------------------------------ */

	function aim(e) {
		arm();
		const r = canvas.getBoundingClientRect();
		me.tx = e.clientX - r.left;
	}
	function key(e) {
		if (e.key === 'ArrowLeft') me.tx -= 50;
		else if (e.key === 'ArrowRight') me.tx += 50;
	}

	/* ---- drawing ---------------------------------------------------------- */

	function starPath(ctx, r) {
		ctx.beginPath();
		for (let i = 0; i < 10; i++) {
			const rr = i % 2 ? r * 0.45 : r;
			const a = (i * Math.PI) / 5 - Math.PI / 2;
			ctx.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
		}
		ctx.closePath();
	}

	function drawStar(ctx, s, t) {
		const gold = s.value > 1;
		// soft halo (radial gradient — shadowBlur is too slow on phones)
		const halo = ctx.createRadialGradient(s.x, s.y, 0, s.x, s.y, s.r * 2.6);
		halo.addColorStop(0, gold ? 'rgba(255,190,60,.55)' : 'rgba(255,245,170,.4)');
		halo.addColorStop(1, 'rgba(255,245,170,0)');
		ctx.fillStyle = halo;
		ctx.beginPath();
		ctx.arc(s.x, s.y, s.r * 2.6, 0, TAU);
		ctx.fill();
		ctx.save();
		ctx.translate(s.x, s.y);
		ctx.rotate(s.spin);
		const pulse = 1 + Math.sin(t * 8 + s.spin) * 0.06;
		ctx.scale(pulse, pulse);
		const g = ctx.createLinearGradient(0, -s.r, 0, s.r);
		g.addColorStop(0, '#fffbe0');
		g.addColorStop(1, gold ? '#ff9f1c' : '#ffd23f');
		ctx.fillStyle = g;
		starPath(ctx, s.r);
		ctx.fill();
		ctx.lineWidth = 2;
		ctx.strokeStyle = 'rgba(255,255,255,.8)';
		ctx.stroke();
		// cute face on the gold ones
		if (gold) {
			ctx.fillStyle = '#5b3a00';
			ctx.beginPath();
			ctx.arc(-s.r * 0.2, -s.r * 0.05, s.r * 0.08, 0, TAU);
			ctx.arc(s.r * 0.2, -s.r * 0.05, s.r * 0.08, 0, TAU);
			ctx.fill();
			ctx.lineWidth = 1.6;
			ctx.strokeStyle = '#5b3a00';
			ctx.beginPath();
			ctx.arc(0, s.r * 0.08, s.r * 0.16, 0.2, Math.PI - 0.2);
			ctx.stroke();
		}
		ctx.restore();
	}

	function drawCatcher(ctx, t, look) {
		const { x, y, w, h } = me;
		const sq = me.squash;
		ctx.save();
		ctx.translate(x, y + h);
		ctx.scale(1 + sq * 0.18, 1 - sq * 0.16 + Math.sin(t * 3) * 0.02);
		ctx.translate(0, -h);
		// ground shadow
		ctx.fillStyle = 'rgba(0,0,0,.25)';
		ctx.beginPath();
		ctx.ellipse(0, h + 6, w * 0.45, 7, 0, 0, TAU);
		ctx.fill();
		// jelly bowl body
		const g = ctx.createRadialGradient(-w * 0.2, h * 0.2, 4, 0, h * 0.5, w * 0.7);
		g.addColorStop(0, '#ffb3e6');
		g.addColorStop(0.55, '#ff5fb7');
		g.addColorStop(1, '#c2187a');
		ctx.fillStyle = g;
		ctx.beginPath();
		ctx.moveTo(-w / 2, h * 0.12);
		ctx.bezierCurveTo(-w / 2, h * 1.05, w / 2, h * 1.05, w / 2, h * 0.12);
		ctx.closePath();
		ctx.fill();
		// open rim (the mouth of the bowl) holding a glow of caught stars
		ctx.fillStyle = '#8a0f57';
		ctx.beginPath();
		ctx.ellipse(0, h * 0.12, w / 2, h * 0.16, 0, 0, TAU);
		ctx.fill();
		const glow = Math.min(1, score / 40);
		ctx.fillStyle = `rgba(255,214,90,${0.25 + glow * 0.6})`;
		ctx.beginPath();
		ctx.ellipse(0, h * 0.14, w * 0.42, h * 0.1, 0, 0, TAU);
		ctx.fill();
		// gloss
		ctx.fillStyle = 'rgba(255,255,255,.45)';
		ctx.beginPath();
		ctx.ellipse(-w * 0.28, h * 0.42, w * 0.06, h * 0.14, 0.4, 0, TAU);
		ctx.fill();
		// eyes follow the nearest star; blink every few seconds
		const blink = me.blink > 0 ? 0.15 : 1;
		for (const ex of [-w * 0.17, w * 0.17]) {
			ctx.fillStyle = '#fff';
			ctx.beginPath();
			ctx.ellipse(ex, h * 0.5, w * 0.09, w * 0.1 * blink, 0, 0, TAU);
			ctx.fill();
			if (blink === 1) {
				ctx.fillStyle = '#2a1033';
				ctx.beginPath();
				ctx.arc(ex + look.x * w * 0.035, h * 0.5 + look.y * w * 0.035, w * 0.05, 0, TAU);
				ctx.fill();
				ctx.fillStyle = '#fff';
				ctx.beginPath();
				ctx.arc(ex + look.x * w * 0.035 - w * 0.015, h * 0.5 + look.y * w * 0.035 - w * 0.02, w * 0.015, 0, TAU);
				ctx.fill();
			}
		}
		// cheeks + smile (bigger grin mid-combo)
		ctx.fillStyle = 'rgba(255,255,255,.35)';
		for (const cx of [-w * 0.3, w * 0.3]) {
			ctx.beginPath();
			ctx.ellipse(cx, h * 0.66, w * 0.06, w * 0.035, 0, 0, TAU);
			ctx.fill();
		}
		ctx.strokeStyle = '#2a1033';
		ctx.lineWidth = 3;
		ctx.lineCap = 'round';
		ctx.beginPath();
		ctx.arc(0, h * 0.62, w * (combo > 2 ? 0.1 : 0.07), 0.15 * Math.PI, 0.85 * Math.PI);
		ctx.stroke();
		ctx.restore();
	}

	function frame(ctx, w, h, dt, t) {
		if (!sky.length) {
			sky = Array.from({ length: 70 }, () => ({ x: Math.random() * w, y: Math.random() * h * 0.75, r: 0.6 + Math.random() * 1.6, ph: Math.random() * TAU }));
			me.x = me.tx = w / 2;
		}
		me.w = Math.min(130, w * 0.3);
		me.h = me.w * 0.62;
		me.y = h - me.h - 22;
		me.tx = Math.max(me.w / 2, Math.min(w - me.w / 2, me.tx));
		me.x += (me.tx - me.x) * Math.min(1, dt * 14);
		me.squash = Math.max(0, me.squash - dt * 4);
		me.blink -= dt;
		if (me.blink < -3 - Math.random() * 2) me.blink = 0.12;

		ctx.clearRect(0, 0, w, h);
		// twinkling sky
		for (const s of sky) {
			ctx.globalAlpha = 0.3 + 0.7 * Math.abs(Math.sin(t * 1.4 + s.ph));
			ctx.fillStyle = '#fff';
			ctx.beginPath();
			ctx.arc(s.x, s.y, s.r, 0, TAU);
			ctx.fill();
		}
		ctx.globalAlpha = 1;
		// hills silhouette
		ctx.fillStyle = '#1b1446';
		ctx.beginPath();
		ctx.moveTo(0, h);
		for (let x = 0; x <= w; x += 8) ctx.lineTo(x, h - 40 + Math.sin(x * 0.015) * 14);
		ctx.lineTo(w, h);
		ctx.fill();

		if (!done) {
			elapsed += dt;
			const l = Math.max(0, Math.ceil(ROUND - elapsed));
			if (l !== left) {
				left = l;
				if (l % 10 === 0 && l > 0 && l < ROUND) onscore?.(score, false);
			}
			if (elapsed >= ROUND) finish();
			const p = Math.min(1, elapsed / ROUND); // difficulty ramps over the round
			spawnIn -= dt;
			if (spawnIn <= 0) {
				stars.push(spawnStar(rand, w, Math.max(0.8, h / 700) * (1 + p * 0.8)));
				spawnIn = 0.9 - p * 0.45 + rand() * 0.25;
			}
		}

		let near = null;
		stars = stars.filter((s) => {
			s.y += s.vy * dt;
			s.spin += dt * 1.5;
			if (Math.random() < 0.5) bits.push({ x: s.x, y: s.y - s.r * 0.6, vx: (Math.random() - 0.5) * 20, vy: -20, life: 0.4, max: 0.4, size: 1.5 + Math.random() * 2, col: s.value > 1 ? '#ffc04d' : '#fff6b0' });
			if (!done && caught(s, me)) {
				score += s.value;
				combo++;
				me.squash = 1;
				playNote(TUNE[Math.min(combo - 1, TUNE.length - 1)], 0.25);
				sparkle(s.x, me.y, s.value > 1 ? 30 : 14, s.value > 1);
				bits.push({ text: `+${s.value}`, x: s.x, y: me.y - 10, vx: 0, vy: -80, life: 0.8, max: 0.8, col: s.value > 1 ? '#ffd23f' : '#fff' });
				return false;
			}
			if (s.y - s.r > h) {
				combo = 0;
				return false;
			}
			if (!near || s.y > near.y) near = s;
			drawStar(ctx, s, t);
			return true;
		});

		const look = near ? { x: Math.max(-1, Math.min(1, (near.x - me.x) / 120)), y: -0.6 } : { x: 0, y: 0 };
		drawCatcher(ctx, t, look);

		bits = bits.filter((p) => (p.life -= dt) > 0);
		for (const p of bits) {
			p.x += p.vx * dt;
			p.y += p.vy * dt;
			ctx.globalAlpha = Math.max(0, p.life / p.max);
			ctx.fillStyle = p.col;
			if (p.text) {
				ctx.font = '800 24px Fredoka, system-ui, sans-serif';
				ctx.textAlign = 'center';
				ctx.fillText(p.text, p.x, p.y);
			} else {
				ctx.beginPath();
				ctx.arc(p.x, p.y, p.size, 0, TAU);
				ctx.fill();
			}
		}
		ctx.globalAlpha = 1;
	}

	onMount(() => {
		arm();
		newGame();
		return canvasLoop(canvas, frame);
	});
</script>

<svelte:window onkeydown={key} />

<div class="sc">
	<div class="row">
		<span class="kid-pill">⭐ {score}</span>
		<span class="kid-pill" class:low={left <= 10 && !done}>⏱ {left}s</span>
		{#if best}<span class="kid-pill dim">🏆 {best.value}</span>{/if}
	</div>

	<div class="play">
		<canvas
			bind:this={canvas}
			onpointerdown={aim}
			onpointermove={aim}
			aria-label="Stars falling — slide to catch them"
		></canvas>
		{#if !done && score === 0 && left > ROUND - 4}
			<div class="tip">👆 Slide to catch the stars!</div>
		{/if}
		{#if done}
			<div class="card kid-done over">
				<div class="kid-party emo">🌟</div>
				<h2>{score} stars!</h2>
				{#if race}
					<p class="muted">Waiting for the others to finish…</p>
				{:else}
					<p class="muted">{improved ? '🏆 New best!' : best ? `Best: ${best.value}` : ''}</p>
					<button type="button" class="btn btn--primary" onclick={newGame}>Play again</button>
				{/if}
			</div>
		{/if}
	</div>
</div>

<style>
	.sc {
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 14px;
		width: 100%;
	}
	.row {
		display: flex;
		gap: 8px;
		flex-wrap: wrap;
		justify-content: center;
	}
	.dim {
		color: var(--text-dim);
	}
	.low {
		color: #fff;
		background: var(--red, #ef4444);
		border-color: transparent;
	}
	.play {
		position: relative;
		width: 100%;
		height: min(66svh, 640px);
		min-height: 380px;
		border-radius: 28px;
		overflow: hidden;
		background:
			radial-gradient(circle at 80% 14%, #fffbe6 0 5%, rgba(255, 251, 230, 0.25) 5.5% 9%, transparent 10%),
			radial-gradient(120% 60% at 50% 110%, #6d28d9 0%, transparent 60%),
			linear-gradient(180deg, #0b0a2a 0%, #1e1b5e 60%, #3b2a86 100%);
		box-shadow: inset 0 -6px 0 rgba(0, 0, 0, 0.25), var(--shadow-lg, 0 12px 30px rgba(0, 0, 0, 0.35));
	}
	canvas {
		display: block;
		width: 100%;
		height: 100%;
		touch-action: none;
		-webkit-tap-highlight-color: transparent;
	}
	.tip {
		position: absolute;
		top: 40%;
		left: 50%;
		translate: -50% 0;
		padding: 10px 18px;
		border-radius: 999px;
		background: rgba(255, 255, 255, 0.14);
		backdrop-filter: blur(6px);
		color: #fff;
		font-family: var(--font-display);
		font-weight: 600;
		white-space: nowrap;
		pointer-events: none;
		animation: kid-pop 0.45s cubic-bezier(0.34, 1.56, 0.64, 1);
	}
	.over {
		position: absolute;
		left: 50%;
		top: 50%;
		translate: -50% -50%;
		width: min(86%, 340px);
	}
</style>
