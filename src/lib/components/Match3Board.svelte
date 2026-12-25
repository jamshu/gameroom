<script>
	// The match-3 grid, used by BOTH the solo page and the multiplayer race.
	//
	// Like SudokuBoard it owns no game state: `board` and `score` come down as
	// props and every attempted swap goes out through `onSwap`. The solo page
	// resolves it locally against the shared engine; the race page resolves it
	// locally too (the refill stream is client-side by design — see the plan) and
	// reports the running score over the ephemeral tick channel.
	//
	// Two ways to play a swap, because this is a phone-first game: tap one tile
	// then an adjacent one, or drag from a tile toward a neighbour. Both funnel
	// into `trySwap`.
	import { tick } from 'svelte';
	import { playWave, playCarromPocket, playWrong, arm } from '$lib/sound.js';
	import { SIZE, CELLS, areAdjacent } from '$lib/shared/match3.js';

	let {
		board = [],
		score = 0,
		timeLeftMs = null,
		disabled = false,
		rivals = [],
		// solo drives the cascade animation: `clearing` are the tile indices
		// popping out right now, `praise` is the escalating "Great!" banner,
		// `dropping` are freshly-spawned candies falling in (survival mode). The
		// race passes none — it settles atomically and these stay inert.
		clearing = [],
		praise = null,
		dropping = [],
		onSwap
	} = $props();

	/** Tile faces. Index = the kind stored in the board, so the engine never
	 *  knows about emoji and the art can change without touching the rules. */
	const FACES = ['🍬', '🍇', '🍋', '🍎', '🫐', '🍊'];
	/** Candy-shell colour behind each face (same index as FACES) — art only. */
	const SHELLS = ['#ff5fa2', '#a35cff', '#ffd23f', '#ff4b4b', '#3d8bff', '#ff8a1f'];

	const INDICES = Array.from({ length: CELLS }, (_, i) => i);

	let picked = $state(null);
	let rejected = $state(null); // tile index flashing "no"
	let rejectTimer = null;
	let busy = $state(false);

	/* The floating "+180" over the tile that was swapped.
	   Deliberately NOT a per-tile clear animation: `applySwap` reports which
	   cells matched, but they have already fallen and been refilled by the time
	   it returns, so animating those indices would light up whichever tiles
	   happen to have landed there. The gain is the honest thing to show. */
	let gain = $state(null); // { at, amount }
	let gainTimer = null;

	// drag state — plain lets, not $state: nothing renders from them mid-drag and
	// making them reactive would re-run effects on every pointermove.
	let dragFrom = null;
	let dragX = 0;
	let dragY = 0;

	/* ---- motion -----------------------------------------------------------
	   The board is rendered from `board`, so without help a swap or a fall would
	   teleport. Both are played with the Web Animations API on the tile buttons
	   (FLIP style) — no per-candy identity, works for solo and race alike. */
	const tiles = []; // tile buttons by index — plain array, not reactive
	const reduceMotion =
		typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
	let skipFall = new Set(); // the swapped pair: their change is the slide, not a fall

	const offset = (from, to) => {
		const a = tiles[from].getBoundingClientRect();
		const b = tiles[to].getBoundingClientRect();
		return [a.left - b.left, a.top - b.top];
	};

	/** Slide tiles a and b into each other's place; holds there (fill) until cancelled. */
	function slideSwap(a, b) {
		if (reduceMotion || !tiles[a] || !tiles[b]) return [];
		const [dx, dy] = offset(b, a);
		const opts = { duration: 170, easing: 'cubic-bezier(.4,0,.2,1)', fill: 'forwards' };
		tiles[a].style.zIndex = '2';
		return [
			tiles[a].animate([{ transform: 'none' }, { transform: `translate(${dx}px, ${dy}px)` }], opts),
			tiles[b].animate([{ transform: 'none' }, { transform: `translate(${-dx}px, ${-dy}px)` }], opts)
		];
	}

	// Gravity: a candy that changed cell falls from the nearest cell above that
	// held the same kind (its likely origin), or from above the board if none did
	// (a refill). Distance-scaled duration with a small landing squash.
	let prev = [];
	$effect(() => {
		const now = board.slice();
		const before = prev;
		prev = now;
		if (reduceMotion || !before.length) return;
		const pitch = tiles[SIZE] && tiles[0] ? tiles[SIZE].getBoundingClientRect().top - tiles[0].getBoundingClientRect().top : 0;
		for (let i = 0; i < CELLS; i++) {
			if (now[i] == null || now[i] === before[i] || skipFall.has(i) || dropping.includes(i) || !tiles[i]) continue;
			let rows = 0;
			for (let r = i - SIZE; r >= 0; r -= SIZE) {
				if (before[r] === now[i]) {
					rows = (i - r) / SIZE;
					break;
				}
			}
			if (!rows) rows = ((i / SIZE) | 0) + 1; // new candy: from just above the board
			tiles[i].animate(
				[
					{ transform: `translateY(${-rows * pitch}px)` },
					{ transform: 'translateY(3%) scale(1.06, .92)', offset: 0.82 },
					{ transform: 'none' }
				],
				{ duration: Math.min(420, 150 + rows * 45), easing: 'cubic-bezier(.5,0,.75,0)' }
			);
		}
	});

	const seconds = $derived(timeLeftMs == null ? null : Math.max(0, Math.ceil(timeLeftMs / 1000)));
	const locked = $derived(disabled || busy);

	async function trySwap(a, b) {
		if (locked || !areAdjacent(a, b)) {
			flashReject(a);
			return;
		}
		arm();
		busy = true;
		picked = null;
		try {
			const ka = board[a];
			const kb = board[b];
			const moved = () => board[a] !== ka || board[b] !== kb;
			const anims = slideSwap(a, b);
			await Promise.all(anims.map((x) => x.finished.catch(() => {})));
			skipFall = new Set([a, b]);
			const pending = onSwap?.(a, b);
			await tick(); // solo writes the swapped board straight away
			let res;
			if (!moved()) {
				res = await pending;
				await tick();
			}
			if (moved()) {
				anims.forEach((x) => x.cancel()); // the board now shows them swapped
			} else {
				// illegal: slide back home
				anims.forEach((x) => x.reverse());
				await Promise.all(anims.map((x) => x.finished.catch(() => {})));
				anims.forEach((x) => x.cancel());
			}
			skipFall = new Set();
			if (tiles[a]) tiles[a].style.zIndex = '';
			res ??= await pending;
			if (res?.ok === false) {
				flashReject(b);
				playWrong();
			} else if (res?.ok) {
				// louder feedback the deeper the cascade ran
				if ((res.cascades ?? 1) > 1) playWave();
				else playCarromPocket('coin');
				showGain(b, res.gained);
			}
		} catch {
			/* a dropped request is not an illegal move — stay quiet */
		} finally {
			busy = false;
			picked = null;
		}
	}

	function flashReject(i) {
		clearTimeout(rejectTimer);
		rejected = i;
		rejectTimer = setTimeout(() => (rejected = null), 300);
	}

	function showGain(at, amount) {
		if (!amount) return;
		clearTimeout(gainTimer);
		gain = { at, amount };
		gainTimer = setTimeout(() => (gain = null), 650);
	}

	function tapTile(i) {
		if (locked) return;
		if (picked == null) {
			picked = i;
			return;
		}
		if (picked === i) {
			picked = null;
			return;
		}
		const from = picked;
		// Tapping a non-adjacent tile re-picks rather than failing — on a phone
		// that is nearly always a change of mind, not an attempted illegal move.
		if (!areAdjacent(from, i)) {
			picked = i;
			return;
		}
		trySwap(from, i);
	}

	function onPointerDown(e, i) {
		if (locked) return;
		dragFrom = i;
		dragX = e.clientX;
		dragY = e.clientY;
	}

	function onPointerUp(e) {
		const from = dragFrom;
		dragFrom = null;
		if (from == null || locked) return;

		const dx = e.clientX - dragX;
		const dy = e.clientY - dragY;
		// Below the threshold it was a tap, not a drag — let the click handler run.
		if (Math.abs(dx) < 12 && Math.abs(dy) < 12) return;

		// The dominant axis decides the direction; a drag off the edge of the board
		// is simply dropped rather than wrapping to the far side.
		let r = (from / SIZE) | 0;
		let c = from % SIZE;
		if (Math.abs(dx) > Math.abs(dy)) c += Math.sign(dx);
		else r += Math.sign(dy);

		picked = null;
		if (r >= 0 && r < SIZE && c >= 0 && c < SIZE) trySwap(from, r * SIZE + c);
	}
</script>

<svelte:window on:pointerup={onPointerUp} />

<div class="m3">
	<div class="hud">
		<span class="stat stat--score"><small>Score</small> <strong>{score.toLocaleString()}</strong></span>
		{#if seconds != null}
			<span class="stat stat--time" class:stat--low={seconds <= 10}>
				⏱ <strong>{Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, '0')}</strong>
			</span>
		{/if}
	</div>

	{#if rivals.length}
		<ul class="rivals">
			{#each rivals as r (r.uid)}
				<li>
					<span class="ravatar" aria-hidden="true">{(r.name || '?').slice(0, 1).toUpperCase()}</span>
					<span class="rname">{r.name}</span>
					<span class="rscore">{(r.score ?? 0).toLocaleString()}</span>
				</li>
			{/each}
		</ul>
	{/if}

	<div class="grid" class:locked>
		{#each INDICES as i (i)}
			<button
				bind:this={tiles[i]}
				type="button"
				class="tile"
				class:picked={picked === i}
				class:rejected={rejected === i}
				class:vanishing={clearing.includes(i)}
				class:empty={board[i] == null}
				class:dropping={dropping.includes(i)}
				style:--c={SHELLS[board[i]]}
				onpointerdown={(e) => onPointerDown(e, i)}
				onclick={() => tapTile(i)}
				aria-label={`tile ${i}`}
			>
				<span class="face">{FACES[board[i]] ?? ''}</span>
				{#if gain?.at === i}
					<span class="gain">+{gain.amount}</span>
				{/if}
			</button>
		{/each}
		{#if praise}
			<span class="praise" data-depth={praise.depth}>{praise.text}</span>
		{/if}
	</div>
</div>

<style>
	.m3 {
		display: flex;
		flex-direction: column;
		gap: 12px;
		align-items: center;
		/* fill the host column so the board's width:100% has a definite basis —
		   a centred flex host would otherwise shrink us to content */
		width: 100%;
	}

	/* ---- HUD: chunky candy pills ---- */
	.hud {
		display: flex;
		gap: 10px;
		align-items: stretch;
		justify-content: center;
		width: 100%;
		max-width: var(--board-cap, 520px);
	}
	.stat {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		gap: 8px;
		min-height: 48px;
		padding: 6px 18px;
		border-radius: 999px;
		background: linear-gradient(180deg, var(--surface-2), var(--surface));
		border: 1px solid var(--border);
		box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.08), inset 0 -4px 0 rgba(0, 0, 0, 0.22), var(--shadow-sm);
		color: var(--text-dim);
		font-family: var(--font-display, inherit);
		font-weight: 600;
		font-variant-numeric: tabular-nums;
	}
	.stat small {
		font-size: 0.72rem;
		letter-spacing: 0.08em;
		text-transform: uppercase;
	}
	.stat strong {
		color: var(--text);
		font-size: 1.45rem;
		line-height: 1;
	}
	.stat--score {
		flex: 1;
		max-width: 260px;
		background: linear-gradient(180deg, #ff6f9c, #e0386a);
		border-color: rgba(255, 255, 255, 0.18);
		color: rgba(255, 255, 255, 0.82);
		text-shadow: 0 1px 0 rgba(0, 0, 0, 0.2);
	}
	.stat--score strong {
		color: #fff;
	}
	.stat--time strong {
		color: var(--gold, #ffcc33);
	}
	.stat--low {
		color: var(--red);
		border-color: color-mix(in srgb, var(--red) 55%, transparent);
		background: color-mix(in srgb, var(--red) 16%, var(--surface));
		animation: low-pulse 1s ease-in-out infinite;
	}
	.stat--low strong {
		color: var(--red);
	}
	@keyframes low-pulse {
		50% { transform: scale(1.05); }
	}

	/* ---- rivals: native list rows ---- */
	.rivals {
		list-style: none;
		margin: 0;
		padding: 4px;
		width: 100%;
		max-width: var(--board-cap, 520px);
		display: flex;
		flex-direction: column;
		gap: 2px;
		background: var(--surface);
		border: 1px solid var(--border);
		border-radius: var(--radius-sm);
	}
	.rivals li {
		display: flex;
		gap: 10px;
		align-items: center;
		min-height: 40px;
		padding: 4px 10px 4px 6px;
		font-size: 0.92rem;
		color: var(--text-dim);
		border-radius: 10px;
	}
	.rivals li + li {
		border-top: 1px solid color-mix(in srgb, var(--border) 60%, transparent);
	}
	.ravatar {
		display: grid;
		place-items: center;
		width: 30px;
		height: 30px;
		flex: none;
		border-radius: 50%;
		background: linear-gradient(160deg, #a35cff, #5b2a86);
		color: #fff;
		font-family: var(--font-display, inherit);
		font-weight: 700;
		font-size: 0.9rem;
		box-shadow: inset 0 -3px 0 rgba(0, 0, 0, 0.25);
	}
	.rname {
		flex: 1;
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		color: var(--text);
		font-weight: 600;
	}
	.rscore {
		font-variant-numeric: tabular-nums;
		color: var(--gold, #ffcc33);
		font-family: var(--font-display, inherit);
		font-weight: 700;
		font-size: 1.05rem;
	}

	/* ---- the board tray ---- */
	.grid {
		position: relative; /* anchors the praise banner */
		display: grid;
		grid-template-columns: repeat(8, 1fr);
		aspect-ratio: 1;
		width: 100%;
		max-width: var(--board-cap, 520px);
		gap: clamp(3px, 1.1vw, 6px);
		padding: clamp(7px, 2.2vw, 12px);
		box-sizing: border-box;
		background:
			radial-gradient(120% 70% at 50% 0%, rgba(255, 255, 255, 0.12), transparent 60%),
			linear-gradient(165deg, #6a2f9a 0%, #4a2075 55%, #34155a 100%);
		border: 1px solid rgba(255, 255, 255, 0.14);
		border-radius: 22px;
		box-shadow:
			inset 0 2px 0 rgba(255, 255, 255, 0.18),
			inset 0 -7px 0 rgba(0, 0, 0, 0.28),
			0 0 0 5px #2a1243,
			0 0 0 6px rgba(255, 255, 255, 0.08),
			0 22px 44px rgba(0, 0, 0, 0.55);
		container-type: inline-size;
		touch-action: none; /* swipe-to-swap must not scroll the page */
	}
	.grid.locked .tile:not(.empty) {
		filter: saturate(0.55) brightness(0.8);
	}

	/* ---- candies ---- */
	.tile {
		all: unset;
		position: relative; /* the floating gain rises from here */
		display: grid;
		place-items: center;
		aspect-ratio: 1;
		box-sizing: border-box;
		border-radius: 30%;
		cursor: pointer;
		/* sized against the board, so it reads at the room's smaller --board-cap */
		font-size: clamp(0.9rem, 7cqw, 2.2rem);
		line-height: 1;
		user-select: none;
		-webkit-tap-highlight-color: transparent;
		/* glossy candy shell, tinted per kind via --c */
		background:
			radial-gradient(60% 38% at 38% 22%, rgba(255, 255, 255, 0.75), rgba(255, 255, 255, 0) 70%),
			radial-gradient(100% 100% at 50% 35%,
				color-mix(in srgb, var(--c, #888) 60%, #fff) 0%,
				var(--c, #888) 48%,
				color-mix(in srgb, var(--c, #888) 62%, #000) 100%);
		box-shadow:
			inset 0 -0.9cqw 0 rgba(0, 0, 0, 0.22),
			inset 0 0.35cqw 0 rgba(255, 255, 255, 0.35),
			0 0.5cqw 0.9cqw rgba(0, 0, 0, 0.35);
		transition: transform 0.14s cubic-bezier(0.34, 1.56, 0.64, 1), box-shadow 0.14s ease, filter 0.14s ease;
	}
	.face {
		position: relative;
		filter: drop-shadow(0 0.5cqw 0.3cqw rgba(0, 0, 0, 0.35));
		pointer-events: none;
	}
	.tile:active:not(.empty) {
		transform: scale(0.9);
	}
	.tile:focus-visible {
		outline: 3px solid #fff;
		outline-offset: 1px;
	}
	.tile.picked {
		transform: scale(1.12);
		z-index: 1;
		box-shadow:
			inset 0 -0.9cqw 0 rgba(0, 0, 0, 0.22),
			inset 0 0.35cqw 0 rgba(255, 255, 255, 0.45),
			0 0 0 0.7cqw #fff,
			0 0 3cqw 0.8cqw color-mix(in srgb, var(--c, #fff) 80%, #fff);
		animation: picked-bob 0.9s ease-in-out infinite;
	}
	@keyframes picked-bob {
		50% { transform: scale(1.06); }
	}
	.tile.rejected {
		animation: shake 0.3s ease;
	}
	@keyframes shake {
		25% { transform: translateX(-10%); }
		75% { transform: translateX(10%); }
	}
	.gain {
		position: absolute;
		inset-block-start: 0;
		font-family: var(--font-display, inherit);
		font-size: 0.7em;
		font-weight: 800;
		color: #fff;
		-webkit-text-stroke: 0.08em #e0386a;
		paint-order: stroke fill;
		text-shadow: 0 2px 4px rgba(0, 0, 0, 0.5);
		pointer-events: none;
		z-index: 3;
		animation: rise 0.65s ease-out forwards;
	}
	@keyframes rise {
		to { transform: translateY(-140%) scale(1.2); opacity: 0; }
	}

	/* a matched tile clearing: it flares bright, spins a touch and scales away,
	   so the run is SEEN to vanish instead of blinking to the refilled result */
	.tile.vanishing {
		animation: pop 0.26s ease-in forwards;
		z-index: 2;
	}
	@keyframes pop {
		30% { transform: scale(1.25); filter: brightness(1.7) saturate(1.3); }
		100% { transform: scale(0) rotate(28deg); filter: brightness(2); opacity: 0; }
	}

	/* an empty slot (survival mode) — a recessed socket in the tray */
	.tile.empty {
		background: radial-gradient(100% 100% at 50% 30%, rgba(20, 6, 38, 0.55), rgba(20, 6, 38, 0.8));
		box-shadow: inset 0 0.6cqw 1.2cqw rgba(0, 0, 0, 0.45), inset 0 -0.3cqw 0 rgba(255, 255, 255, 0.06);
		cursor: default;
	}

	/* a freshly-dropped candy falling into place */
	.tile.dropping {
		animation: drop-in 0.28s cubic-bezier(0.3, 0.9, 0.4, 1);
	}
	@keyframes drop-in {
		0% { transform: translateY(-130%); opacity: 0.2; }
		70% { transform: translateY(6%) scaleY(0.9); }
		100% { transform: translateY(0); opacity: 1; }
	}

	/* escalating cascade banner, centred over the board */
	.praise {
		position: absolute;
		inset: 0;
		display: grid;
		place-items: center;
		pointer-events: none;
		z-index: 4;
		font-family: var(--font-display, inherit);
		font-weight: 900;
		font-size: clamp(1.8rem, 15cqw, 3.8rem);
		color: #fff;
		-webkit-text-stroke: 0.06em var(--accent);
		paint-order: stroke fill;
		text-shadow: 0 0.08em 0 rgba(0, 0, 0, 0.35), 0 0 24px color-mix(in srgb, var(--accent) 70%, transparent);
		animation: praise 0.62s ease-out forwards;
	}
	/* deeper cascades read hotter and land bigger */
	.praise[data-depth='2'] { -webkit-text-stroke-color: #ffb020; }
	.praise[data-depth='3'] { -webkit-text-stroke-color: #ff6ac1; }
	.praise[data-depth='4'] { -webkit-text-stroke-color: #ff4d4d; }
	@keyframes praise {
		0% { transform: scale(0.4) rotate(-6deg); opacity: 0; }
		35% { transform: scale(1.15) rotate(-2deg); opacity: 1; }
		75% { transform: scale(1) rotate(0deg); opacity: 1; }
		100% { transform: scale(1.05); opacity: 0; }
	}

	@media (prefers-reduced-motion: reduce) {
		.tile { transition: none; }
		.tile.picked, .tile.rejected, .stat--low { animation: none; }
		.gain { animation: none; }
		.tile.vanishing { animation: none; opacity: 0; }
		.tile.dropping { animation: none; }
		.praise { animation: none; opacity: 0.9; }
	}
</style>
