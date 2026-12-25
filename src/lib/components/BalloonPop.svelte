<script>
	// Balloon Pop — balloons drift up past the clouds; pop the ones in the colour
	// being called. BALLOON_GOAL pops finishes a round, against the clock.
	// Canvas-drawn for smooth 60fps. Used by the solo page and the room race
	// (KidRaceBoard), which passes a shared-seed `rng` so everyone gets the same
	// balloons and colour calls, and reports pops through `onprogress`.
	import { onMount, untrack } from 'svelte';
	import { BALLOONS, spawnBalloon, hitBalloon } from '$lib/shared/arcade.js';
	import { BALLOON_GOAL } from '$lib/shared/kids.js';
	import { canvasLoop } from '$lib/canvasloop.js';
	import { getBest, recordBest, formatDuration } from '$lib/solo-bests.js';
	import { playPop, playCorrect, playWrong, arm } from '$lib/sound.js';

	let { rng = Math.random, race = false, onprogress } = $props();
	// captured once: the race re-derives its rng on every poll, and a fresh one
	// would restart the shared sequence mid-game
	const rand = untrack(() => rng);
	const GOAL = BALLOON_GOAL;
	const PER_COLOUR = 5; // the called colour changes this often
	const TAU = Math.PI * 2;

	let canvas = $state(null);
	let popped = $state(0);
	let target = $state(0);
	let done = $state(false);
	let secs = $state(0);
	let best = $state(untrack(() => race) ? null : getBest('balloons'));
	let improved = $state(false);

	// per-frame world — plain lets, the canvas reads them 60×/s
	let balloons = [];
	let bits = []; // confetti, rings and floating "+1"s
	let clouds = [];
	let spawnIn = 0;
	let startAt = 0;
	let W = 0;

	const pick = (not) => {
		let i = Math.floor(rand() * BALLOONS.length);
		if (i === not) i = (i + 1) % BALLOONS.length;
		return i;
	};

	function newGame() {
		popped = 0;
		done = false;
		improved = false;
		secs = 0;
		target = pick(-1);
		balloons = [];
		bits = [];
		spawnIn = 0;
		startAt = performance.now();
	}

	function finish() {
		done = true;
		if (!race) {
			const res = recordBest('balloons', undefined, performance.now() - startAt);
			best = res.best;
			improved = res.improved;
		}
		playCorrect();
		// confetti rain across the whole sky
		for (let i = 0; i < 90; i++) {
			const c = BALLOONS[i % BALLOONS.length];
			bits.push({ x: Math.random() * W, y: -20 - Math.random() * 200, vx: (Math.random() - 0.5) * 60, vy: 60 + Math.random() * 120, g: 0.15, life: 3.5, max: 3.5, col: c.hex, size: 6 + Math.random() * 6, rot: Math.random() * TAU, vr: (Math.random() - 0.5) * 8, shape: i % 2 });
		}
	}

	function burst(b) {
		const c = BALLOONS[b.color];
		for (let i = 0; i < 22; i++) {
			const a = Math.random() * TAU;
			const s = 140 + Math.random() * 260;
			bits.push({ x: b.x, y: b.y, vx: Math.cos(a) * s, vy: Math.sin(a) * s - 80, g: 1, life: 0.6 + Math.random() * 0.5, max: 1.1, col: i % 3 ? c.hex : c.light, size: 4 + Math.random() * 6, rot: Math.random() * TAU, vr: (Math.random() - 0.5) * 14, shape: i % 3 });
		}
		bits.push({ ring: true, x: b.x, y: b.y, r: b.r, life: 0.35, max: 0.35, col: c.light });
		bits.push({ text: '+1', x: b.x, y: b.y - b.r, vy: -70, vx: 0, g: 0, life: 0.8, max: 0.8, col: '#fff' });
	}

	function tap(e) {
		arm();
		if (done) return;
		const r = canvas.getBoundingClientRect();
		const i = hitBalloon(balloons, e.clientX - r.left, e.clientY - r.top);
		if (i < 0) return;
		const b = balloons[i];
		if (b.color !== target) {
			b.wob = 1;
			playWrong();
			return;
		}
		balloons.splice(i, 1);
		burst(b);
		playPop();
		popped++;
		onprogress?.(popped);
		if (popped >= GOAL) finish();
		else if (popped % PER_COLOUR === 0) {
			target = pick(target);
			playCorrect();
		}
	}

	/* ---- drawing ---------------------------------------------------------- */

	function drawCloud(ctx, x, y, s) {
		ctx.fillStyle = 'rgba(255,255,255,.92)';
		ctx.beginPath();
		ctx.arc(x, y, 26 * s, 0, TAU);
		ctx.arc(x + 30 * s, y - 14 * s, 32 * s, 0, TAU);
		ctx.arc(x + 64 * s, y, 24 * s, 0, TAU);
		ctx.arc(x + 32 * s, y + 8 * s, 26 * s, 0, TAU);
		ctx.fill();
	}

	function drawHills(ctx, w, h) {
		const layers = [
			[h * 0.8, 0.012, '#7ed957', '#4fb03a', 26],
			[h * 0.88, 0.018, '#5cc44a', '#2f8f2a', 18]
		];
		for (const [base, k, top, bot, amp] of layers) {
			const g = ctx.createLinearGradient(0, base - amp, 0, h);
			g.addColorStop(0, top);
			g.addColorStop(1, bot);
			ctx.fillStyle = g;
			ctx.beginPath();
			ctx.moveTo(0, h);
			for (let x = 0; x <= w; x += 8) ctx.lineTo(x, base + Math.sin(x * k + base) * amp);
			ctx.lineTo(w, h);
			ctx.fill();
		}
	}

	function drawBalloon(ctx, b, t) {
		const { r } = b;
		const c = BALLOONS[b.color];
		const sway = Math.sin(t * 1.6 + b.phase) * r * 0.12 + Math.sin(t * 28) * b.wob * r * 0.3;
		const x = b.x + sway;
		const y = b.y;
		// string, trailing the sway
		ctx.strokeStyle = 'rgba(255,255,255,.75)';
		ctx.lineWidth = 1.5;
		ctx.beginPath();
		ctx.moveTo(x, y + r * 1.25);
		ctx.quadraticCurveTo(x - sway + Math.sin(t * 2.2 + b.phase) * r * 0.35, y + r * 2.1, x - sway * 1.6, y + r * 3);
		ctx.stroke();
		// knot
		ctx.fillStyle = c.dark;
		ctx.beginPath();
		ctx.moveTo(x, y + r * 1.15);
		ctx.lineTo(x - r * 0.15, y + r * 1.34);
		ctx.lineTo(x + r * 0.15, y + r * 1.34);
		ctx.fill();
		// glossy body
		const g = ctx.createRadialGradient(x - r * 0.35, y - r * 0.5, r * 0.1, x, y, r * 1.35);
		g.addColorStop(0, c.light);
		g.addColorStop(0.45, c.hex);
		g.addColorStop(1, c.dark);
		ctx.fillStyle = g;
		ctx.beginPath();
		ctx.ellipse(x, y, r, r * 1.2, 0, 0, TAU);
		ctx.fill();
		// specular highlight
		ctx.fillStyle = 'rgba(255,255,255,.6)';
		ctx.beginPath();
		ctx.ellipse(x - r * 0.4, y - r * 0.5, r * 0.15, r * 0.3, -0.5, 0, TAU);
		ctx.fill();
	}

	function drawBit(ctx, p) {
		const a = Math.max(0, p.life / p.max);
		ctx.globalAlpha = a;
		if (p.ring) {
			ctx.strokeStyle = p.col;
			ctx.lineWidth = 4 * a;
			ctx.beginPath();
			ctx.arc(p.x, p.y, p.r * (1 + (1 - a) * 1.2), 0, TAU);
			ctx.stroke();
		} else if (p.text) {
			ctx.fillStyle = p.col;
			ctx.font = '800 26px Fredoka, system-ui, sans-serif';
			ctx.textAlign = 'center';
			ctx.lineWidth = 5;
			ctx.strokeStyle = 'rgba(0,0,0,.25)';
			ctx.strokeText(p.text, p.x, p.y);
			ctx.fillText(p.text, p.x, p.y);
		} else {
			ctx.save();
			ctx.translate(p.x, p.y);
			ctx.rotate(p.rot);
			ctx.fillStyle = p.col;
			if (p.shape === 0) {
				ctx.beginPath();
				ctx.arc(0, 0, p.size / 2, 0, TAU);
				ctx.fill();
			} else ctx.fillRect(-p.size / 2, -p.size / 4, p.size, p.size / 2);
			ctx.restore();
		}
		ctx.globalAlpha = 1;
	}

	function frame(ctx, w, h, dt, t) {
		W = w;
		if (!clouds.length) {
			clouds = Array.from({ length: 4 }, (_, i) => ({ x: Math.random() * w, y: 40 + i * h * 0.15, s: 0.6 + Math.random() * 0.6, v: 6 + Math.random() * 12 }));
		}
		ctx.clearRect(0, 0, w, h);
		for (const c of clouds) {
			c.x += c.v * dt;
			if (c.x - 40 * c.s > w) c.x = -100 * c.s;
			drawCloud(ctx, c.x, c.y, c.s);
		}
		if (!done) {
			const s = Math.floor((performance.now() - startAt) / 1000);
			if (s !== secs) secs = s;
			spawnIn -= dt;
			if (spawnIn <= 0 && balloons.length < 9) {
				balloons.push(spawnBalloon(rand, w, h, target));
				spawnIn = 0.5 + Math.random() * 0.5;
			}
		}
		balloons = balloons.filter((b) => b.y > -b.r * 4);
		for (const b of balloons) {
			b.y -= b.vy * dt;
			b.wob = Math.max(0, b.wob - dt * 2.5);
			drawBalloon(ctx, b, t);
		}
		drawHills(ctx, w, h);
		bits = bits.filter((p) => (p.life -= dt) > 0);
		for (const p of bits) {
			if (!p.ring) {
				p.vy += 600 * dt * p.g;
				p.x += p.vx * dt;
				p.y += p.vy * dt;
				p.rot += (p.vr || 0) * dt;
			}
			drawBit(ctx, p);
		}
	}

	onMount(() => {
		arm();
		newGame();
		return canvasLoop(canvas, frame);
	});
</script>

<div class="bp">
	<div class="row">
		<span class="kid-pill">🎈 {popped}/{GOAL}</span>
		<span class="kid-pill">⏱ {formatDuration(secs * 1000)}</span>
		{#if best}<span class="kid-pill dim">🏆 {formatDuration(best.value)}</span>{/if}
	</div>

	<div class="play">
		<canvas bind:this={canvas} onpointerdown={tap} aria-label="Balloons floating up — tap the called colour"></canvas>
		{#key target}
			<div class="call" style="--c:{BALLOONS[target].hex}">
				Pop the <b>{BALLOONS[target].name}</b> balloons!
			</div>
		{/key}
		<div class="bar"><span style="width:{(popped / GOAL) * 100}%"></span></div>

		{#if done}
			<div class="card kid-done over">
				<div class="kid-party emo">🎉</div>
				<h2>All popped!</h2>
				<p class="muted">{formatDuration(secs * 1000)}{improved ? ' · 🏆 new best!' : ''}</p>
				{#if !race}<button type="button" class="btn btn--primary" onclick={newGame}>Play again</button>{/if}
			</div>
		{/if}
	</div>
</div>

<style>
	.bp {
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
	.play {
		position: relative;
		width: 100%;
		height: min(66svh, 640px);
		min-height: 380px;
		border-radius: 28px;
		overflow: hidden;
		background:
			radial-gradient(circle at 82% 12%, #fff7c2 0 5%, #ffe16b 5.5% 8%, rgba(255, 225, 107, 0.35) 8.5% 14%, transparent 15%),
			linear-gradient(180deg, #5ec8ff 0%, #9be0ff 55%, #d6f4ff 100%);
		box-shadow: inset 0 -6px 0 rgba(0, 0, 0, 0.12), var(--shadow-lg, 0 12px 30px rgba(0, 0, 0, 0.35));
	}
	canvas {
		display: block;
		width: 100%;
		height: 100%;
		touch-action: none;
		-webkit-tap-highlight-color: transparent;
	}
	.call {
		position: absolute;
		top: 14px;
		left: 50%;
		translate: -50% 0;
		padding: 10px 20px;
		border-radius: 999px;
		background: rgba(255, 255, 255, 0.92);
		color: #1e1b4b;
		font-family: var(--font-display);
		font-size: 1.15rem;
		font-weight: 600;
		white-space: nowrap;
		box-shadow: 0 6px 18px rgba(0, 0, 0, 0.18), inset 0 -3px 0 rgba(0, 0, 0, 0.08);
		pointer-events: none;
		animation: kid-pop 0.45s cubic-bezier(0.34, 1.56, 0.64, 1);
	}
	.call b {
		color: var(--c);
		text-transform: uppercase;
		-webkit-text-stroke: 0.5px rgba(0, 0, 0, 0.25);
	}
	.bar {
		position: absolute;
		left: 18px;
		right: 18px;
		bottom: 14px;
		height: 12px;
		border-radius: 999px;
		background: rgba(0, 0, 0, 0.18);
		overflow: hidden;
		pointer-events: none;
	}
	.bar span {
		display: block;
		height: 100%;
		border-radius: inherit;
		background: linear-gradient(90deg, #ff4d5e, #ffd60a, #2ec46f, #3a86ff, #a259ff);
		transition: width 0.35s cubic-bezier(0.34, 1.56, 0.64, 1);
	}
	.over {
		position: absolute;
		left: 50%;
		top: 50%;
		translate: -50% -50%;
		width: min(86%, 340px);
	}
</style>
