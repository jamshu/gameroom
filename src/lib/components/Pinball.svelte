<script>
	// Pinball table: physics in shared/pinball.js, this draws it on a canvas and
	// maps touch/keys to the flippers and plunger. Used by the solo page and the
	// room race (KidRaceBoard), which gets `onscore(score, out)` after every
	// drained ball — `out` once the last one is gone.
	//
	// Controls: touch the left/right half for that flipper (multi-touch for both);
	// with the ball on the plunger, hold anywhere to pull and release to launch.
	// Keys: ← / Z, → / M, Space or ↓ to launch.
	import { onMount, untrack } from 'svelte';
	import { newGame, step, flipperTip, W, H, BALL_R, BALLS } from '$lib/shared/pinball.js';
	import { canvasLoop } from '$lib/canvasloop.js';
	import { getBest, recordBest } from '$lib/solo-bests.js';
	import { playMove, playWrong, playCorrect, playCarromFlick, playCarromHit, playNote, arm } from '$lib/sound.js';

	let { race = false, onscore } = $props();
	const isRace = untrack(() => race);
	const TAU = Math.PI * 2;

	let canvas = $state(null);
	let score = $state(0);
	let balls = $state(BALLS);
	let mult = $state(1);
	let ready = $state(true);
	let over = $state(false);
	let best = $state(isRace ? null : getBest('pinball'));
	let improved = $state(false);

	// per-frame world — plain lets
	let g = newGame();
	const input = { left: false, right: false, launch: false };
	const keys = { left: false, right: false, launch: false };
	const touches = new Map(); // pointerId → 'left' | 'right'
	let bits = [];
	let trail = [];

	function restart() {
		g = newGame();
		score = 0;
		balls = BALLS;
		mult = 1;
		ready = true;
		over = false;
		improved = false;
		bits = [];
		trail = [];
	}

	function syncInput() {
		const sides = [...touches.values()];
		input.left = keys.left || sides.includes('left');
		input.right = keys.right || sides.includes('right');
		input.launch = keys.launch || (g.state === 'ready' && touches.size > 0);
	}

	function down(e) {
		arm();
		if (over) return;
		canvas.setPointerCapture?.(e.pointerId);
		const r = canvas.getBoundingClientRect();
		touches.set(e.pointerId, e.clientX - r.left < r.width / 2 ? 'left' : 'right');
		syncInput();
	}
	function up(e) {
		touches.delete(e.pointerId);
		syncInput();
	}
	const KEYMAP = { ArrowLeft: 'left', z: 'left', Z: 'left', ArrowRight: 'right', m: 'right', M: 'right', '/': 'right', ' ': 'launch', ArrowDown: 'launch' };
	function key(e, on) {
		const k = KEYMAP[e.key];
		if (!k) return;
		e.preventDefault();
		keys[k] = on;
		syncInput();
	}

	/* ---- events → sound, sparks, popups ---------------------------------- */

	const BUMP_NOTES = [659.25, 783.99, 987.77];
	function handle(ev) {
		if (ev.kind === 'bumper') {
			playNote(BUMP_NOTES[Math.floor(Math.random() * 3)], 0.12);
			sparks(ev.x, ev.y, '#ff6ad5', 14);
		} else if (ev.kind === 'sling') {
			playCarromHit(18);
			sparks(ev.x, ev.y, '#7df9ff', 8);
		} else if (ev.kind === 'lane') playNote(1046.5, 0.15);
		else if (ev.kind === 'lanes') {
			playCorrect();
			sparks(ev.x, ev.y, '#ffd23f', 40);
		} else if (ev.kind === 'flip') playMove();
		else if (ev.kind === 'launch') playCarromFlick(ev.power);
		else if (ev.kind === 'drain') {
			playWrong();
			// race: report every ball, and the final score once the last drains
			onscore?.(g.score, g.state === 'over');
		}
		if (ev.pts) bits.push({ text: `+${ev.pts}`, x: ev.x, y: ev.y - 14, vx: 0, vy: -60, life: 0.7, max: 0.7, col: '#fff' });
	}

	function sparks(x, y, col, n) {
		for (let i = 0; i < n; i++) {
			const a = Math.random() * TAU;
			const s = 80 + Math.random() * 260;
			bits.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: 0.3 + Math.random() * 0.35, max: 0.65, size: 1.5 + Math.random() * 2, col });
		}
	}

	function finish() {
		over = true;
		if (!isRace) {
			const res = recordBest('pinball', undefined, g.score);
			best = res.best;
			improved = res.improved;
		}
	}

	/* ---- drawing ---------------------------------------------------------- */

	function neon(ctx, col, width, draw) {
		ctx.lineCap = 'round';
		ctx.strokeStyle = col.replace('1)', '.18)');
		ctx.lineWidth = width * 3.2;
		draw();
		ctx.strokeStyle = col;
		ctx.lineWidth = width;
		draw();
	}

	function drawTable(ctx, t) {
		// playfield art: soft nebula glows and lane arrows under everything
		for (const [x, y, r, c] of [
			[180, 300, 190, 'rgba(162,89,255,.22)'],
			[90, 520, 120, 'rgba(255,90,200,.14)'],
			[290, 470, 120, 'rgba(60,200,255,.14)']
		]) {
			const rg = ctx.createRadialGradient(x, y, 0, x, y, r);
			rg.addColorStop(0, c);
			rg.addColorStop(1, 'rgba(0,0,0,0)');
			ctx.fillStyle = rg;
			ctx.fillRect(x - r, y - r, r * 2, r * 2);
		}
		// chevrons pointing up the middle, chasing
		for (let i = 0; i < 4; i++) {
			const y = 470 - i * 26;
			const a = 0.15 + 0.5 * Math.max(0, Math.sin(t * 5 - i * 0.9));
			ctx.fillStyle = `rgba(255,210,63,${a})`;
			ctx.beginPath();
			ctx.moveTo(180, y - 10);
			ctx.lineTo(196, y + 6);
			ctx.lineTo(180, y);
			ctx.lineTo(164, y + 6);
			ctx.fill();
		}
		ctx.font = '700 22px Fredoka, system-ui, sans-serif';
		ctx.textAlign = 'center';
		ctx.fillStyle = 'rgba(255,255,255,.07)';
		ctx.fillText('NEBULA', 180, 192);

		// walls
		neon(ctx, 'rgba(125,249,255,1)', 2.6, () => {
			ctx.beginPath();
			for (const w of g.walls) {
				ctx.moveTo(w[0], w[1]);
				ctx.lineTo(w[2], w[3]);
			}
			ctx.stroke();
		});

		// top lanes
		for (const l of g.lanes) {
			if (l.on) {
				const rg = ctx.createRadialGradient(l.x, l.y, 0, l.x, l.y, l.r * 2.4);
				rg.addColorStop(0, 'rgba(255,210,63,.7)');
				rg.addColorStop(1, 'rgba(255,210,63,0)');
				ctx.fillStyle = rg;
				ctx.beginPath();
				ctx.arc(l.x, l.y, l.r * 2.4, 0, TAU);
				ctx.fill();
			}
			ctx.fillStyle = l.on ? '#ffd23f' : 'rgba(255,210,63,.18)';
			ctx.beginPath();
			ctx.arc(l.x, l.y, l.r * 0.7, 0, TAU);
			ctx.fill();
		}

		// slingshots
		for (const sl of g.slings) {
			ctx.fillStyle = sl.lit ? 'rgba(125,249,255,.55)' : 'rgba(125,249,255,.14)';
			ctx.beginPath();
			ctx.moveTo(sl.a[0], sl.a[1]);
			ctx.lineTo(sl.b[0], sl.b[1]);
			ctx.lineTo(sl.a[0], 536); // the triangle's back corner (see table())
			ctx.fill();
			neon(ctx, sl.lit ? 'rgba(255,255,255,1)' : 'rgba(255,106,213,1)', 3, () => {
				ctx.beginPath();
				ctx.moveTo(sl.a[0], sl.a[1]);
				ctx.lineTo(sl.b[0], sl.b[1]);
				ctx.stroke();
			});
		}

		// bumpers: glowing caps that flare when hit
		for (const bp of g.bumpers) {
			const lit = bp.lit / 0.18;
			const halo = ctx.createRadialGradient(bp.x, bp.y, bp.r * 0.6, bp.x, bp.y, bp.r * (1.9 + lit * 0.8));
			halo.addColorStop(0, `rgba(255,106,213,${0.35 + lit * 0.5})`);
			halo.addColorStop(1, 'rgba(255,106,213,0)');
			ctx.fillStyle = halo;
			ctx.beginPath();
			ctx.arc(bp.x, bp.y, bp.r * (1.9 + lit * 0.8), 0, TAU);
			ctx.fill();
			const r = bp.r * (1 + lit * 0.08);
			ctx.fillStyle = '#2a0f3d';
			ctx.beginPath();
			ctx.arc(bp.x, bp.y + 3, r, 0, TAU);
			ctx.fill();
			const cap = ctx.createRadialGradient(bp.x - r * 0.35, bp.y - r * 0.4, 2, bp.x, bp.y, r);
			cap.addColorStop(0, lit ? '#fff' : '#ffd6f3');
			cap.addColorStop(0.5, lit ? '#ff9be6' : '#ff6ad5');
			cap.addColorStop(1, '#9b1d7a');
			ctx.fillStyle = cap;
			ctx.beginPath();
			ctx.arc(bp.x, bp.y, r, 0, TAU);
			ctx.fill();
			ctx.strokeStyle = 'rgba(255,255,255,.85)';
			ctx.lineWidth = 2;
			ctx.beginPath();
			ctx.arc(bp.x, bp.y, r * 0.55, 0, TAU);
			ctx.stroke();
		}

		// plunger spring in the shooter lane
		const px = (360 + W - 4) / 2;
		const pull = g.charge * 30;
		ctx.strokeStyle = 'rgba(200,210,230,.8)';
		ctx.lineWidth = 2;
		ctx.beginPath();
		for (let i = 0; i <= 8; i++) ctx.lineTo(px + (i % 2 ? 7 : -7), 672 + pull + i * ((28 - pull * 0.6) / 8));
		ctx.stroke();
		ctx.fillStyle = '#e44';
		ctx.fillRect(px - 10, 668 + pull, 20, 5);

		// flippers: red rubber over a lighter core
		for (const f of g.flippers) {
			const [tx, ty] = flipperTip(f);
			ctx.lineCap = 'round';
			ctx.strokeStyle = 'rgba(0,0,0,.35)';
			ctx.lineWidth = 16;
			ctx.beginPath();
			ctx.moveTo(f.px, f.py + 4);
			ctx.lineTo(tx, ty + 4);
			ctx.stroke();
			ctx.strokeStyle = '#ff3b5c';
			ctx.lineWidth = 14;
			ctx.beginPath();
			ctx.moveTo(f.px, f.py);
			ctx.lineTo(tx, ty);
			ctx.stroke();
			ctx.strokeStyle = '#ffe1e7';
			ctx.lineWidth = 6;
			ctx.beginPath();
			ctx.moveTo(f.px, f.py);
			ctx.lineTo(tx, ty);
			ctx.stroke();
			ctx.fillStyle = '#ffd23f';
			ctx.beginPath();
			ctx.arc(f.px, f.py, 3.5, 0, TAU);
			ctx.fill();
		}
	}

	function drawBall(ctx) {
		const b = g.ball;
		for (let i = 0; i < trail.length; i++) {
			const p = trail[i];
			ctx.fillStyle = `rgba(160,220,255,${(i / trail.length) * 0.25})`;
			ctx.beginPath();
			ctx.arc(p[0], p[1], BALL_R * (0.4 + (i / trail.length) * 0.5), 0, TAU);
			ctx.fill();
		}
		ctx.fillStyle = 'rgba(0,0,0,.35)';
		ctx.beginPath();
		ctx.arc(b.x + 3, b.y + 4, BALL_R, 0, TAU);
		ctx.fill();
		const chrome = ctx.createRadialGradient(b.x - 3, b.y - 3, 1, b.x, b.y, BALL_R);
		chrome.addColorStop(0, '#ffffff');
		chrome.addColorStop(0.35, '#d7dde8');
		chrome.addColorStop(0.75, '#7a8599');
		chrome.addColorStop(1, '#3a4252');
		ctx.fillStyle = chrome;
		ctx.beginPath();
		ctx.arc(b.x, b.y, BALL_R, 0, TAU);
		ctx.fill();
	}

	function frame(ctx, w, h, dt, t) {
		// fit the W×H table into the canvas, centred
		const s = Math.min(w / W, h / H);
		syncInput();
		step(g, dt, input);
		for (const ev of g.events) handle(ev);
		g.events.length = 0;

		if (g.score !== score) score = g.score;
		if (g.ballsLeft !== balls) balls = g.ballsLeft;
		if (g.mult !== mult) mult = g.mult;
		if ((g.state === 'ready') !== ready) ready = g.state === 'ready';
		if (g.state === 'over' && !over) finish();

		if (g.state === 'play') {
			trail.push([g.ball.x, g.ball.y]);
			if (trail.length > 10) trail.shift();
		} else trail = [];

		ctx.clearRect(0, 0, w, h);
		ctx.save();
		ctx.translate((w - W * s) / 2, (h - H * s) / 2);
		ctx.scale(s, s);
		drawTable(ctx, t);
		if (g.state !== 'over') drawBall(ctx);
		bits = bits.filter((p) => (p.life -= dt) > 0);
		for (const p of bits) {
			p.x += p.vx * dt;
			p.y += p.vy * dt;
			ctx.globalAlpha = Math.max(0, p.life / p.max);
			ctx.fillStyle = p.col;
			if (p.text) {
				ctx.font = '800 15px Fredoka, system-ui, sans-serif';
				ctx.textAlign = 'center';
				ctx.fillText(p.text, p.x, p.y);
			} else {
				ctx.beginPath();
				ctx.arc(p.x, p.y, p.size, 0, TAU);
				ctx.fill();
			}
		}
		ctx.globalAlpha = 1;
		ctx.restore();
	}

	onMount(() => {
		arm();
		return canvasLoop(canvas, frame);
	});
</script>

<svelte:window onkeydown={(e) => key(e, true)} onkeyup={(e) => key(e, false)} />

<div class="pb">
	<div class="dmd" aria-live="polite">
		<span class="dmd-score">{score.toLocaleString()}</span>
		<span class="dmd-side">
			<span class="balls" aria-label="{balls} balls left">
				{#each Array(BALLS) as _, i (i)}<i class:spent={i >= balls}></i>{/each}
			</span>
			{#if mult > 1}<span class="mult">×{mult}</span>{/if}
			{#if best}<span class="best">🏆 {best.value.toLocaleString()}</span>{/if}
		</span>
	</div>

	<div class="cab">
		<canvas
			bind:this={canvas}
			onpointerdown={down}
			onpointerup={up}
			onpointercancel={up}
			oncontextmenu={(e) => e.preventDefault()}
			aria-label="Pinball table — tap left or right for the flippers, hold and release to launch"
		></canvas>
		{#if ready && !over}
			<div class="tip">Hold, then let go to launch</div>
		{/if}
		{#if over}
			<div class="card done">
				<div class="big emo">💫</div>
				<h2>{score.toLocaleString()}</h2>
				{#if isRace}
					<p class="muted">Waiting for the others to finish…</p>
				{:else}
					<p class="muted">{improved ? '🏆 New best!' : best ? `Best: ${best.value.toLocaleString()}` : 'Game over'}</p>
					<button type="button" class="btn btn--primary" onclick={restart}>Play again</button>
				{/if}
			</div>
		{/if}
	</div>
</div>

<style>
	.pb {
		display: flex;
		flex-direction: column;
		gap: 10px;
		width: 100%;
		align-items: center;
	}
	/* dot-matrix style score display */
	.dmd {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 12px;
		width: 100%;
		max-width: 440px;
		box-sizing: border-box;
		padding: 10px 16px;
		border-radius: 14px;
		background:
			radial-gradient(circle, rgba(255, 140, 0, 0.12) 1px, transparent 1.5px) 0 0 / 4px 4px,
			#140b04;
		box-shadow: inset 0 0 0 2px #3a2208, inset 0 2px 10px rgba(0, 0, 0, 0.8);
		color: #ff9d1c;
		font-family: var(--font-display);
		text-shadow: 0 0 8px rgba(255, 140, 0, 0.7);
	}
	.dmd-score {
		font-size: 1.7rem;
		font-weight: 700;
		font-variant-numeric: tabular-nums;
		letter-spacing: 0.04em;
	}
	.dmd-side {
		display: flex;
		align-items: center;
		gap: 10px;
		font-weight: 600;
	}
	.balls {
		display: flex;
		gap: 5px;
	}
	.balls i {
		width: 11px;
		height: 11px;
		border-radius: 50%;
		background: radial-gradient(circle at 35% 30%, #fff, #c9d1de 45%, #5c6678);
		box-shadow: 0 0 6px rgba(255, 255, 255, 0.4);
	}
	.balls i.spent {
		background: #3a2208;
		box-shadow: none;
	}
	.mult {
		color: #ffd23f;
	}
	.best {
		font-size: 0.85rem;
		opacity: 0.8;
	}
	.cab {
		position: relative;
		/* sized off the height so a short screen narrows the table instead of
		   letterboxing it */
		width: min(100%, 440px, calc((100svh - 230px) * 388 / 720));
		aspect-ratio: 388 / 720;
		border-radius: 26px;
		overflow: hidden;
		background:
			radial-gradient(120% 70% at 50% 0%, #2b1a5e 0%, transparent 70%),
			linear-gradient(180deg, #120a2e 0%, #0a0620 100%);
		box-shadow:
			inset 0 0 0 3px #2a1f55,
			inset 0 0 40px rgba(0, 0, 0, 0.7),
			0 18px 40px -10px rgba(0, 0, 0, 0.7);
	}
	canvas {
		display: block;
		width: 100%;
		height: 100%;
		touch-action: none;
		user-select: none;
		-webkit-user-select: none;
		-webkit-touch-callout: none;
		-webkit-tap-highlight-color: transparent;
	}
	.tip {
		position: absolute;
		left: 50%;
		bottom: 16%;
		translate: -50% 0;
		padding: 8px 14px;
		border-radius: 999px;
		background: rgba(255, 255, 255, 0.12);
		backdrop-filter: blur(6px);
		color: #fff;
		font-size: 0.85rem;
		font-weight: 600;
		white-space: nowrap;
		pointer-events: none;
		animation: kid-pop 0.4s cubic-bezier(0.34, 1.56, 0.64, 1);
	}
	.done {
		position: absolute;
		left: 50%;
		top: 50%;
		translate: -50% -50%;
		width: min(82%, 300px);
		padding: 20px;
		text-align: center;
		animation: kid-pop 0.45s cubic-bezier(0.34, 1.56, 0.64, 1);
	}
	.done .big {
		font-size: 3rem;
		line-height: 1;
	}
	.done h2 {
		margin: 8px 0 4px;
		font-size: 1.8rem;
		font-variant-numeric: tabular-nums;
	}
	.done .btn {
		margin-top: 12px;
	}
</style>
