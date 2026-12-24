<script>
	// Solo Candy Survival — candies drop from the top and pile up in their columns
	// (bottom gravity, no auto-refill). Swap adjacent candies to clear matches and
	// make room. When the box fills to the top, it's game over. Entirely local and
	// offline (the route is precached; see /solo in the layout's OPEN_ROUTES).
	//
	// The multiplayer race is a different game (the timed sprint on the shared
	// deterministic engine) and is untouched — this uses its own solo engine.
	import { onDestroy } from 'svelte';
	import Match3Board from '$lib/components/Match3Board.svelte';
	import { dealStart, applySwap, settleSteps, dropTick, isFull } from '$lib/survival-match3.js';
	import { getBest, recordBest } from '$lib/solo-bests.js';

	const START_ROWS = 4; // how many bottom rows the deal fills
	const DROP_MS = 1300; // cadence of a new drop

	let board = $state([]);
	let score = $state(0);
	let over = $state(false);
	let improved = $state(false);
	let best = $state(null);

	// animation state handed to the board
	let clearing = $state([]);
	let praise = $state(null);
	let dropping = $state([]);
	let animating = false; // plain let — guards re-entry, nothing renders from it

	// more candies per drop as the score climbs — the pressure ramps up
	const dropCount = $derived(Math.min(4, 2 + Math.floor(score / 1500)));

	const PRAISE = ['Good', 'Great!', 'Sweet!', 'Combo!'];
	const praiseFor = (depth) => ({ text: PRAISE[Math.min(depth, PRAISE.length) - 1], depth });
	const reduceMotion =
		typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
	const delay = (ms) => new Promise((r) => setTimeout(r, reduceMotion ? 0 : ms));

	let dropTimer = null;

	function newGame() {
		board = dealStart(START_ROWS);
		score = 0;
		over = false;
		improved = false;
		clearing = [];
		praise = null;
		dropping = [];
		animating = false;
		best = getBest('match3', 'survival');
		clearInterval(dropTimer);
		dropTimer = setInterval(tick, DROP_MS);
	}

	function finish() {
		over = true;
		clearInterval(dropTimer);
		dropTimer = null;
		const res = recordBest('match3', 'survival', score);
		best = res.best;
		improved = res.improved;
	}

	onDestroy(() => clearInterval(dropTimer));

	/** Play out a cascade as pop-then-fall steps, updating the score as it goes. */
	async function animateSteps(swapped, steps, finalBoard) {
		if (swapped) {
			board = swapped;
			await delay(110);
		}
		for (const st of steps) {
			clearing = st.matched;
			praise = praiseFor(st.depth);
			score += st.gained;
			await delay(260);
			clearing = [];
			board = st.collapsed;
			await delay(150);
		}
		board = finalBoard;
		praise = null;
	}

	/** A new drop lands. Skipped while a swap/cascade is mid-animation — that just
	 *  grants the player a beat, and avoids racing the board state. */
	async function tick() {
		if (over || animating) return;
		animating = true;
		try {
			const t = dropTick(board, dropCount);
			if (t.over) {
				board = t.board;
				finish();
				return;
			}
			dropping = t.placed;
			board = t.board;
			await delay(260);
			dropping = [];
			// a drop can land straight into a match
			const res = settleSteps(board);
			if (res.steps.length) await animateSteps(null, res.steps, res.board);
		} finally {
			animating = false;
		}
	}

	/** The board's `onSwap`. Awaited, so the whole cascade animates before it
	 *  returns and the board stays input-locked (`busy`) until it does. */
	async function swap(a, b) {
		if (over || animating) return { ok: false };
		const res = applySwap(board, a, b);
		if (!res.ok) return { ok: false };
		animating = true;
		try {
			await animateSteps(res.swapped, res.steps, res.board);
		} finally {
			animating = false;
		}
		return { ok: true, gained: res.gained, cascades: res.cascades };
	}

	newGame();
</script>

<svelte:head><title>Solo Candy Survival · Gamerooms</title></svelte:head>

<div class="fade-in solo">
	<header class="solo-head">
		<a class="btn btn--ghost btn--sm" href="/" aria-label="Back">←</a>
		<h1 class="title">🍬 Candy Survival</h1>
		<span class="head-spacer" aria-hidden="true"></span>
	</header>

	<div class="stage">
		<Match3Board {board} {score} {clearing} {praise} {dropping} disabled={over} onSwap={swap} />

		{#if over}
			<div class="done-scrim">
				<div class="card done-card">
					<div class="done-emoji" aria-hidden="true">🍭</div>
					<h2>Box full! {score.toLocaleString()} points</h2>
					{#if improved}<p class="muted">🏆 New personal best!</p>{/if}
					<button type="button" class="btn btn--primary" onclick={newGame}>Play again</button>
				</div>
			</div>
		{/if}
	</div>

	<p class="hint">Swap candies to match 3 — don't let the box fill to the top!</p>

	<nav class="toolbar" aria-label="Game controls">
		<button type="button" class="tool" onclick={newGame}>
			<span class="tool-icon" aria-hidden="true">↻</span>
			<span class="tool-label">New game</span>
		</button>
		<div class="tool tool--info">
			<span class="tool-icon tool-icon--gold" aria-hidden="true">🏆</span>
			<span class="tool-label">Best {best ? best.value.toLocaleString() : '—'}</span>
		</div>
		<div class="tool tool--info">
			<span class="tool-icon tool-icon--blue" aria-hidden="true">⬇</span>
			<span class="tool-label">{dropCount} per drop</span>
		</div>
	</nav>
</div>

<style>
	.solo {
		/* full canvas: bounded by width and by staying in view (svh) */
		--board-cap: min(100%, calc(100svh - 300px), 620px);
		display: flex;
		flex-direction: column;
		gap: 12px;
		align-items: center;
		padding-bottom: 24px;
	}
	.solo-head {
		display: flex;
		align-items: center;
		gap: 12px;
		width: 100%;
		max-width: 620px;
	}
	.head-spacer {
		width: 44px;
		flex: none;
	}
	.title {
		margin: 0;
		font-size: 1.25rem;
		flex: 1;
		text-align: center;
	}

	.stage {
		position: relative;
		display: flex;
		justify-content: center;
		width: 100%;
	}
	/* phones: let the tray run edge to edge, past the page gutter */
	@media (max-width: 760px) {
		.solo {
			--board-cap: min(100%, calc(100svh - 280px));
		}
		.stage {
			width: calc(100vw - 12px);
			margin-inline: calc(50% - 50vw + 6px);
		}
	}

	.hint {
		margin: 2px 0 0;
		max-width: 360px;
		text-wrap: balance;
		text-align: center;
		font-size: 0.82rem;
		color: var(--text-faint);
	}

	/* bottom toolbar: round chunky buttons with tiny labels */
	.toolbar {
		display: flex;
		justify-content: center;
		gap: 22px;
		width: 100%;
		max-width: 420px;
		padding: 10px 12px;
		border-radius: var(--radius);
		background: linear-gradient(180deg, var(--surface-2), var(--surface));
		border: 1px solid var(--border);
		box-shadow: var(--shadow);
	}
	.tool {
		all: unset;
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 5px;
		min-width: 72px;
		-webkit-tap-highlight-color: transparent;
	}
	button.tool {
		cursor: pointer;
	}
	.tool-icon {
		display: grid;
		place-items: center;
		width: 50px;
		height: 50px;
		border-radius: 50%;
		font-size: 1.4rem;
		font-weight: 800;
		color: #fff;
		background: linear-gradient(180deg, #ff6f9c, #e0386a);
		box-shadow: inset 0 2px 0 rgba(255, 255, 255, 0.3), inset 0 -5px 0 rgba(0, 0, 0, 0.22), var(--shadow-sm);
		transition: transform 0.12s cubic-bezier(0.34, 1.56, 0.64, 1);
	}
	.tool-icon--gold {
		font-size: 1.2rem;
		background: linear-gradient(180deg, #ffd85c, #e9a90f);
	}
	.tool-icon--blue {
		background: linear-gradient(180deg, #5aa2ff, #2f6fe0);
	}
	button.tool:active .tool-icon {
		transform: scale(0.9);
	}
	button.tool:focus-visible .tool-icon {
		outline: 3px solid #fff;
		outline-offset: 2px;
	}
	.tool-label {
		font-size: 0.72rem;
		font-weight: 600;
		color: var(--text-dim);
		font-variant-numeric: tabular-nums;
		white-space: nowrap;
	}

	/* game over sits over the board, like a native modal */
	.done-scrim {
		position: absolute;
		inset: 0;
		z-index: 10;
		display: grid;
		place-items: center;
		padding: 16px;
		background: color-mix(in srgb, var(--bg) 55%, transparent);
		backdrop-filter: blur(3px);
		-webkit-backdrop-filter: blur(3px);
		border-radius: 22px;
	}
	.done-card {
		padding: 20px 22px;
		text-align: center;
		width: min(100%, 320px);
		box-shadow: var(--shadow-lg);
		animation: kid-pop 0.45s cubic-bezier(0.34, 1.56, 0.64, 1) both;
	}
	.done-emoji {
		font-size: 3rem;
		line-height: 1;
		margin-bottom: 6px;
	}
	.done-card h2 {
		margin: 0 0 4px;
		font-size: 1.2rem;
	}
	.done-card .btn {
		margin-top: 12px;
		width: 100%;
	}
	@media (prefers-reduced-motion: reduce) {
		.done-card { animation: none; }
		.tool-icon { transition: none; }
	}
</style>
