<script>
	// Brick Breaker — bounce the ball off the paddle, smash the jelly bricks,
	// catch the capsules they drop (wide paddle, multi-ball, fireball, slow-mo,
	// magnet, laser, extra life). Steel won't break; bombs blast their neighbours.
	// Physics in shared/bricks.js on a fixed field the canvas scales to fit.
	// Solo page and room race (KidRaceBoard): a shared-seed `rng` gives everyone
	// the same drops; `onscore(score, out)` fires on each lost ball and level.
	import { onMount, untrack } from 'svelte';
	import { newGame, step, W, H, BALL_R, PAD_Y, PAD_H, TIMED } from '$lib/shared/bricks.js';
	import { canvasLoop } from '$lib/canvasloop.js';
	import { getBest, recordBest } from '$lib/solo-bests.js';
	import { playNote, playCorrect, playWrong, playMove, playCarromHit, playCarromWall, playCarromFlick, playCapture, arm } from '$lib/sound.js';

	let { rng = Math.random, race = false, onscore } = $props();
	const rand = untrack(() => rng);
	const isRace = untrack(() => race);
	const TAU = Math.PI * 2;
	const ROWS = ['#ff4d6d', '#ff8c42', '#ffd23f', '#3ddc97', '#3ec8ff', '#7b6cff', '#ff6bd6', '#52e0c4'];
	const NAMES = ['Rainbow', 'Pyramid', 'Space Bug', 'Heart', 'Checkers', 'Fortress', 'Smiley', 'Minefield', 'Gem', 'Twin Towers', 'Waves', 'The Castle'];
	const TUNE = [1046.5, 880, 783.99, 659.25, 587.33, 523.25, 440, 392];
	// capsule icon, colour, and what pops up when you catch it
	const CAPS = {
		wide: ['↔', '#3ec8ff', 'WIDE!'],
		multi: ['✦', '#ff6bd6', 'MULTI-BALL!'],
		fire: ['🔥', '#ff7a1a', 'FIREBALL!'],
		slow: ['🐢', '#5ad1a4', 'SLOW-MO'],
		magnet: ['🧲', '#a259ff', 'MAGNET!'],
		laser: ['⚡', '#ffd23f', 'LASERS!'],
		life: ['♥', '#ff4d6d', '+1 ♥']
	};

	let canvas = $state(null);
	let score = $state(0);
	let lives = $state(3);
	let level = $state(1);
	let ready = $state(true);
	let over = $state(false);
	let best = $state(isRace ? null : getBest('bricks'));
	let improved = $state(false);

	let g = newGame(rand);
	let bits = [];
	let trails = [];
	let shake = 0;
	let banner = 0;
	let tx = W / 2;
	let launchReq = false;
	const keys = new Set();
	let view = { s: 1, ox: 0, oy: 0 };

	function restart() {
		g = newGame(Math.random);
		bits = [];
		over = false;
		improved = false;
		banner = 1.6;
	}

	function finish() {
		over = true;
		if (!isRace) {
			const res = recordBest('bricks', undefined, g.score);
			best = res.best;
			improved = res.improved;
		}
	}

	/* ---- input ------------------------------------------------------------ */

	function aim(e) {
		const r = canvas.getBoundingClientRect();
		tx = (e.clientX - r.left - view.ox) / view.s;
	}
	function down(e) {
		arm();
		aim(e);
		launchReq = true;
	}
	function key(e, on) {
		const k = e.key;
		if (k === 'ArrowLeft' || k === 'ArrowRight') {
			on ? keys.add(k) : keys.delete(k);
			e.preventDefault();
		} else if (on && (k === ' ' || k === 'ArrowUp')) {
			arm();
			launchReq = true;
			e.preventDefault();
		}
	}

	/* ---- effects ---------------------------------------------------------- */

	function shatter(x, y, col, n) {
		for (let i = 0; i < n; i++) {
			const a = Math.random() * TAU;
			const s = 60 + Math.random() * 240;
			bits.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s - 80, g: 600, life: 0.5 + Math.random() * 0.5, max: 1, size: 2 + Math.random() * 4, rot: Math.random() * TAU, col });
		}
	}
	const pop = (text, x, y, col = '#fff') => bits.push({ text, x, y, vx: 0, vy: -60, g: 0, life: 0.8, max: 0.8, col });

	function handle(ev) {
		switch (ev.type) {
			case 'brick':
				playNote(TUNE[ev.row % TUNE.length], 0.18);
				shatter(ev.x, ev.y, ROWS[ev.row % ROWS.length], 14);
				pop(`+${ev.pts}`, ev.x, ev.y);
				break;
			case 'dent':
				playCarromHit(0.6);
				shatter(ev.x, ev.y, '#dfe6f0', 5);
				break;
			case 'boom':
				playCapture();
				shake = Math.max(shake, 0.22);
				shatter(ev.x, ev.y, '#ffb703', 26);
				shatter(ev.x, ev.y, '#fb5607', 16);
				pop(`+${ev.pts}`, ev.x, ev.y, '#ffd23f');
				break;
			case 'steel':
				playCarromWall(0.5);
				shatter(ev.x, ev.y, '#e8eef7', 3);
				break;
			case 'zap':
				playNote(1568, 0.05);
				break;
			case 'paddle':
				playMove();
				break;
			case 'launch':
				playCarromFlick(0.5);
				break;
			case 'catch':
				playCorrect();
				pop(CAPS[ev.kind][2], g.pad.x, PAD_Y - 24, CAPS[ev.kind][1]);
				break;
			case 'lose':
				playWrong();
				shake = 0.35;
				navigator.vibrate?.(60);
				onscore?.(g.score, g.state === 'over');
				break;
			case 'level':
				playCorrect();
				banner = 1.6;
				pop(`LEVEL BONUS +${ev.pts}`, W / 2, H / 2 + 40, '#ffd23f');
				onscore?.(g.score, false);
				break;
		}
	}

	/* ---- drawing ---------------------------------------------------------- */

	function drawSteel(ctx, k) {
		const gr = ctx.createLinearGradient(k.x, k.y, k.x + k.w, k.y + k.h);
		gr.addColorStop(0, '#dfe6ee');
		gr.addColorStop(0.5, '#8793a4');
		gr.addColorStop(1, '#4c5566');
		ctx.fillStyle = gr;
		ctx.beginPath();
		ctx.roundRect(k.x, k.y, k.w, k.h, 4);
		ctx.fill();
		ctx.strokeStyle = 'rgba(20,25,35,.6)';
		ctx.lineWidth = 1.5;
		ctx.stroke();
		ctx.fillStyle = 'rgba(30,35,45,.55)';
		for (const [dx, dy] of [[5, 5], [k.w - 5, 5], [5, k.h - 5], [k.w - 5, k.h - 5]]) {
			ctx.beginPath();
			ctx.arc(k.x + dx, k.y + dy, 1.8, 0, TAU);
			ctx.fill();
		}
	}

	function drawBomb(ctx, k, t) {
		const cx = k.x + k.w / 2;
		const cy = k.y + k.h / 2;
		const pulse = 0.5 + 0.5 * Math.sin(t * 7 + k.col);
		ctx.fillStyle = `rgba(255,${80 + pulse * 60},40,${0.35 + pulse * 0.3})`;
		ctx.beginPath();
		ctx.roundRect(k.x, k.y, k.w, k.h, 6);
		ctx.fill();
		const gr = ctx.createRadialGradient(cx - 3, cy - 3, 1, cx, cy, 10);
		gr.addColorStop(0, '#6b6f80');
		gr.addColorStop(1, '#14151c');
		ctx.fillStyle = gr;
		ctx.beginPath();
		ctx.arc(cx, cy + 1, 8.5, 0, TAU);
		ctx.fill();
		ctx.strokeStyle = '#c9a26b';
		ctx.lineWidth = 2;
		ctx.beginPath();
		ctx.moveTo(cx + 5, cy - 5);
		ctx.quadraticCurveTo(cx + 9, cy - 10, cx + 12, cy - 8);
		ctx.stroke();
		ctx.fillStyle = pulse > 0.5 ? '#fff3b0' : '#ff9f1c';
		ctx.beginPath();
		ctx.arc(cx + 12, cy - 8, 2 + pulse * 1.5, 0, TAU);
		ctx.fill();
	}

	function drawBrick(ctx, k, t) {
		if (k.steel) return drawSteel(ctx, k);
		if (k.bomb) return drawBomb(ctx, k, t);
		const col = ROWS[k.row % ROWS.length];
		const tough = k.max > 1;
		const gold = k.max > 2;
		const gr = ctx.createLinearGradient(0, k.y, 0, k.y + k.h);
		gr.addColorStop(0, gold ? '#fff6cc' : '#ffffff');
		gr.addColorStop(0.18, gold ? '#f5c542' : col);
		gr.addColorStop(1, gold ? '#a86b00' : col);
		ctx.fillStyle = gr;
		ctx.beginPath();
		ctx.roundRect(k.x, k.y, k.w, k.h, 6);
		ctx.fill();
		// darker underside for depth
		ctx.fillStyle = 'rgba(0,0,0,.22)';
		ctx.beginPath();
		ctx.roundRect(k.x, k.y + k.h - 5, k.w, 5, [0, 0, 6, 6]);
		ctx.fill();
		// glossy streak that slides across now and then
		const sweep = ((t * 0.35 + k.x / W + k.row * 0.07) % 1.6) - 0.3;
		if (sweep > 0 && sweep < 1) {
			ctx.fillStyle = 'rgba(255,255,255,.35)';
			ctx.beginPath();
			ctx.roundRect(k.x + 3 + sweep * (k.w - 14), k.y + 3, 8, k.h - 9, 3);
			ctx.fill();
		}
		if (tough) {
			// 2 hits: white frame on the row colour; 3 hits: gold with a colour frame
			ctx.strokeStyle = gold ? col : 'rgba(255,255,255,.9)';
			ctx.lineWidth = 2.5;
			ctx.beginPath();
			ctx.roundRect(k.x + 1.5, k.y + 1.5, k.w - 3, k.h - 3, 5);
			ctx.stroke();
			if (k.hp < k.max) {
				ctx.strokeStyle = 'rgba(30,35,50,.7)';
				if (k.max - k.hp > 1) {
					ctx.beginPath();
					ctx.moveTo(k.x + k.w * 0.75, k.y + k.h - 2);
					ctx.lineTo(k.x + k.w * 0.62, k.y + k.h * 0.45);
					ctx.lineTo(k.x + k.w * 0.82, k.y + 3);
					ctx.stroke();
				}
				ctx.lineWidth = 1.5;
				ctx.beginPath();
				ctx.moveTo(k.x + k.w * 0.3, k.y + 2);
				ctx.lineTo(k.x + k.w * 0.45, k.y + k.h * 0.5);
				ctx.lineTo(k.x + k.w * 0.38, k.y + k.h - 2);
				ctx.moveTo(k.x + k.w * 0.45, k.y + k.h * 0.5);
				ctx.lineTo(k.x + k.w * 0.7, k.y + k.h * 0.4);
				ctx.stroke();
			}
		}
		if (k.drop) {
			ctx.fillStyle = 'rgba(255,255,255,.85)';
			ctx.font = '700 11px system-ui, sans-serif';
			ctx.textAlign = 'center';
			ctx.textBaseline = 'middle';
			ctx.globalAlpha = 0.9;
			ctx.fillText(CAPS[k.drop][0], k.x + k.w / 2, k.y + k.h / 2);
			ctx.globalAlpha = 1;
		}
	}

	function drawPaddle(ctx, t) {
		const p = g.pad;
		const fx = g.fx;
		// [glow, main, dark] — the paddle wears the colour of its power
		const [gl, mid, dk] = fx.laser ? ['rgba(255,210,63,.35)', '#ffd23f', '#a86b00'] : fx.magnet ? ['rgba(162,89,255,.4)', '#b57bff', '#5d1fb3'] : fx.wide ? ['rgba(62,200,255,.35)', '#3ec8ff', '#1667b8'] : ['rgba(255,140,66,.3)', '#ff8c42', '#c2410c'];
		const x = p.x - p.w / 2;
		const glow = ctx.createRadialGradient(p.x, PAD_Y + PAD_H / 2, 0, p.x, PAD_Y + PAD_H / 2, p.w * 0.8);
		glow.addColorStop(0, gl);
		glow.addColorStop(1, 'rgba(0,0,0,0)');
		ctx.fillStyle = glow;
		ctx.fillRect(p.x - p.w, PAD_Y - 30, p.w * 2, 70);
		const gr = ctx.createLinearGradient(0, PAD_Y, 0, PAD_Y + PAD_H);
		gr.addColorStop(0, '#ffffff');
		gr.addColorStop(0.3, mid);
		gr.addColorStop(1, dk);
		ctx.fillStyle = gr;
		ctx.beginPath();
		ctx.roundRect(x, PAD_Y, p.w, PAD_H, PAD_H / 2);
		ctx.fill();
		if (fx.laser) {
			// little cannons on each end
			ctx.fillStyle = '#fff4c2';
			for (const cx of [x + 8, x + p.w - 8]) ctx.fillRect(cx - 2.5, PAD_Y - 7, 5, 8);
		}
		if (fx.magnet) {
			ctx.strokeStyle = `rgba(200,160,255,${0.4 + 0.3 * Math.sin(t * 8)})`;
			ctx.lineWidth = 1.5;
			for (let i = 0; i < 3; i++) {
				const yy = PAD_Y - 6 - ((t * 30 + i * 8) % 24);
				ctx.beginPath();
				ctx.moveTo(x + 10, yy);
				ctx.lineTo(x + p.w - 10, yy);
				ctx.stroke();
			}
		}
		// blinking lights on the caps
		ctx.fillStyle = Math.sin(t * 6) > 0 ? '#fff' : 'rgba(255,255,255,.4)';
		for (const cx of [x + 8, x + p.w - 8]) {
			ctx.beginPath();
			ctx.arc(cx, PAD_Y + PAD_H / 2, 2.5, 0, TAU);
			ctx.fill();
		}
	}

	function drawBall(ctx, b, i) {
		const fire = !!g.fx.fire;
		const tr = (trails[i] ||= []);
		tr.push([b.x, b.y]);
		if (tr.length > 9) tr.shift();
		tr.forEach(([x, y], j) => {
			ctx.globalAlpha = (j / tr.length) * 0.35;
			ctx.fillStyle = fire ? (j % 2 ? '#ff7a1a' : '#ffd23f') : '#ffe7a3';
			ctx.beginPath();
			ctx.arc(x, y, BALL_R * (j / tr.length) * (fire ? 1.5 : 1), 0, TAU);
			ctx.fill();
		});
		ctx.globalAlpha = 1;
		const halo = ctx.createRadialGradient(b.x, b.y, 0, b.x, b.y, BALL_R * 3);
		halo.addColorStop(0, fire ? 'rgba(255,120,30,.7)' : 'rgba(255,240,190,.55)');
		halo.addColorStop(1, 'rgba(255,120,30,0)');
		ctx.fillStyle = halo;
		ctx.beginPath();
		ctx.arc(b.x, b.y, BALL_R * 3, 0, TAU);
		ctx.fill();
		const gr = ctx.createRadialGradient(b.x - 2.5, b.y - 2.5, 1, b.x, b.y, BALL_R);
		gr.addColorStop(0, fire ? '#fff3b0' : '#ffffff');
		gr.addColorStop(1, fire ? '#ff4d1a' : '#ffc94d');
		ctx.fillStyle = gr;
		ctx.beginPath();
		ctx.arc(b.x, b.y, BALL_R, 0, TAU);
		ctx.fill();
	}

	function drawCap(ctx, c, t) {
		const [icon, col] = CAPS[c.kind];
		ctx.save();
		ctx.translate(c.x, c.y);
		ctx.scale(1 + Math.sin(t * 10) * 0.06, 1);
		ctx.fillStyle = col;
		ctx.beginPath();
		ctx.roundRect(-17, -10, 34, 20, 10);
		ctx.fill();
		ctx.strokeStyle = 'rgba(255,255,255,.85)';
		ctx.lineWidth = 2;
		ctx.stroke();
		ctx.fillStyle = '#fff';
		ctx.font = '800 12px system-ui, sans-serif';
		ctx.textAlign = 'center';
		ctx.textBaseline = 'middle';
		ctx.fillText(icon, 0, 1);
		ctx.restore();
	}

	/** Active power-ups across the top: icon + a bar that runs down. */
	function drawTimers(ctx) {
		let x = 10;
		for (const [kind, left] of Object.entries(g.fx)) {
			const [icon, col] = CAPS[kind];
			ctx.fillStyle = 'rgba(0,0,0,.35)';
			ctx.beginPath();
			ctx.roundRect(x, 10, 64, 26, 13);
			ctx.fill();
			ctx.fillStyle = col;
			ctx.beginPath();
			ctx.roundRect(x + 26, 20, 32 * (left / TIMED[kind]), 6, 3);
			ctx.fill();
			ctx.font = '700 14px system-ui, sans-serif';
			ctx.textAlign = 'center';
			ctx.textBaseline = 'middle';
			ctx.fillStyle = '#fff';
			ctx.fillText(icon, x + 14, 24);
			x += 70;
		}
	}

	function frame(ctx, w, h, dt, t) {
		const s = Math.min(w / W, h / H);
		view = { s, ox: (w - W * s) / 2, oy: (h - H * s) / 2 };
		if (keys.has('ArrowLeft')) tx = Math.min(tx, g.pad.x) - 560 * dt;
		if (keys.has('ArrowRight')) tx = Math.max(tx, g.pad.x) + 560 * dt;
		tx = Math.max(0, Math.min(W, tx));
		step(g, dt, { x: tx, launch: launchReq && !over });
		launchReq = false;
		for (const ev of g.events) handle(ev);
		g.events.length = 0;
		if (g.state === 'ready') trails = [];

		if (g.score !== score) score = g.score;
		if (g.lives !== lives) lives = g.lives;
		if (g.level !== level) level = g.level;
		if ((g.state === 'ready') !== ready) ready = g.state === 'ready';
		if (g.state === 'over' && !over) finish();

		shake = Math.max(0, shake - dt);
		banner = Math.max(0, banner - dt);
		const j = shake * 18;

		ctx.clearRect(0, 0, w, h);
		ctx.save();
		ctx.translate(view.ox + (Math.random() - 0.5) * j, view.oy + (Math.random() - 0.5) * j);
		ctx.scale(s, s);

		// faint perspective grid
		ctx.strokeStyle = 'rgba(255,255,255,.05)';
		ctx.lineWidth = 1;
		for (let y = 40; y < H; y += 40) {
			ctx.beginPath();
			ctx.moveTo(0, y);
			ctx.lineTo(W, y);
			ctx.stroke();
		}
		for (let x = 0; x <= W; x += 50) {
			ctx.beginPath();
			ctx.moveTo(x, 0);
			ctx.lineTo(x, H);
			ctx.stroke();
		}

		for (const k of g.bricks) if (k.hp > 0) drawBrick(ctx, k, t);
		for (const c of g.caps) drawCap(ctx, c, t);
		drawPaddle(ctx, t);
		ctx.fillStyle = '#fff4a3';
		for (const sh of g.shots) ctx.fillRect(sh.x - 1.5, sh.y - 10, 3, 14);
		g.balls.forEach((b, i) => drawBall(ctx, b, i));
		trails.length = g.balls.length;
		if (g.fx.slow) {
			ctx.fillStyle = 'rgba(90,209,164,.08)';
			ctx.fillRect(0, 0, W, H);
		}
		drawTimers(ctx);
		if (g.balls.some((b) => b.stuck != null)) {
			ctx.fillStyle = 'rgba(255,255,255,.8)';
			ctx.font = '700 13px system-ui, sans-serif';
			ctx.textAlign = 'center';
			ctx.fillText('tap to release', g.pad.x, PAD_Y + 34);
		}

		bits = bits.filter((p) => (p.life -= dt) > 0);
		for (const p of bits) {
			p.vy += p.g * dt;
			p.x += p.vx * dt;
			p.y += p.vy * dt;
			ctx.globalAlpha = Math.max(0, p.life / p.max);
			ctx.fillStyle = p.col;
			if (p.text) {
				ctx.font = '800 16px Fredoka, system-ui, sans-serif';
				ctx.textAlign = 'center';
				ctx.textBaseline = 'middle';
				ctx.fillText(p.text, p.x, p.y);
			} else {
				ctx.save();
				ctx.translate(p.x, p.y);
				ctx.rotate((p.rot += dt * 8));
				ctx.fillRect(-p.size / 2, -p.size / 2, p.size, p.size * 0.7);
				ctx.restore();
			}
		}
		ctx.globalAlpha = 1;

		if (banner > 0 && !over) {
			const a = Math.min(1, banner * 2);
			ctx.globalAlpha = a;
			ctx.fillStyle = '#fff';
			ctx.font = '800 40px Fredoka, system-ui, sans-serif';
			ctx.textAlign = 'center';
			ctx.textBaseline = 'middle';
			ctx.fillText(`Level ${g.level}`, W / 2, H / 2 - 10 - (1.6 - banner) * 12);
			ctx.font = '600 16px Fredoka, system-ui, sans-serif';
			ctx.fillStyle = 'rgba(255,255,255,.75)';
			ctx.fillText(NAMES[(g.level - 1) % NAMES.length], W / 2, H / 2 + 22 - (1.6 - banner) * 12);
			ctx.globalAlpha = 1;
		}
		ctx.restore();
	}

	onMount(() => {
		arm();
		banner = 1.6;
		return canvasLoop(canvas, frame);
	});
</script>

<svelte:window onkeydown={(e) => key(e, true)} onkeyup={(e) => key(e, false)} />

<div class="bb">
	<div class="row">
		<span class="kid-pill">🧱 {score}</span>
		<span class="kid-pill">{'❤️'.repeat(Math.max(0, lives))}</span>
		<span class="kid-pill">Lv {level}</span>
		{#if best}<span class="kid-pill dim">🏆 {best.value}</span>{/if}
	</div>
	<div class="cab">
		<canvas bind:this={canvas} onpointerdown={down} onpointermove={aim} aria-label="Brick breaker — slide to move the paddle, tap to serve"></canvas>
		{#if ready && !over}<div class="tip">👆 Slide to move · tap to serve</div>{/if}
		{#if over}
			<div class="card kid-done done">
				<div class="big">🧱</div>
				<h2>{score}</h2>
				{#if isRace}
					<p class="muted">Waiting for the others to finish…</p>
				{:else}
					<p class="muted">{improved ? '🏆 New best!' : best ? `Best: ${best.value}` : ''}</p>
					<button type="button" class="btn btn--primary" onclick={restart}>Play again</button>
				{/if}
			</div>
		{/if}
	</div>
</div>

<style>
	.bb {
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 12px;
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
	.cab {
		position: relative;
		width: min(100%, 460px, calc((100svh - 230px) * 400 / 640));
		aspect-ratio: 400 / 640;
		border-radius: 26px;
		overflow: hidden;
		background:
			radial-gradient(90% 50% at 50% 0%, #ff7a59 0%, transparent 70%),
			radial-gradient(80% 50% at 50% 100%, #3b1d8f 0%, transparent 70%),
			linear-gradient(180deg, #4a1d6b 0%, #1d1240 55%, #0d0a26 100%);
		box-shadow:
			inset 0 0 0 3px rgba(255, 255, 255, 0.08),
			inset 0 0 40px rgba(0, 0, 0, 0.55),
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
		bottom: 22%;
		translate: -50% 0;
		padding: 8px 14px;
		border-radius: 999px;
		background: rgba(255, 255, 255, 0.14);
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
