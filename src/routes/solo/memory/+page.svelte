<script>
	// Memory Match — flip two cards, keep them if they match. Local-only, like
	// every /solo page. Rules (the deal) in shared/kids.js.
	import { dealMemory } from '$lib/shared/kids.js';
	import { getBest, recordBest } from '$lib/solo-bests.js';
	import { playCorrect, playMove } from '$lib/sound.js';

	const LEVELS = [
		{ id: 'easy', pairs: 6, cols: 3 },
		{ id: 'big', pairs: 8, cols: 4 }
	];
	let level = $state(LEVELS[0]);
	let cards = $state([]);
	let open = $state([]); // ids face-up and unresolved (0–2)
	let matched = $state(new Set());
	let moves = $state(0);
	let best = $state(null);
	let improved = $state(false);
	let busy = false;

	const done = $derived(cards.length > 0 && matched.size === cards.length);

	function newGame(lv = level) {
		level = lv;
		cards = dealMemory(`memory-${Date.now()}-${Math.random()}`, lv.pairs);
		open = [];
		matched = new Set();
		moves = 0;
		improved = false;
		best = getBest('memory', lv.id);
	}

	function flip(card) {
		if (busy || open.includes(card.id) || matched.has(card.id)) return;
		playMove();
		open = [...open, card.id];
		if (open.length < 2) return;
		moves++;
		const [a, b] = open.map((id) => cards[id]);
		if (a.sym === b.sym) {
			matched = new Set([...matched, a.id, b.id]);
			open = [];
			playCorrect();
			if (matched.size === cards.length) {
				const res = recordBest('memory', level.id, moves);
				best = res.best;
				improved = res.improved;
			}
		} else {
			busy = true;
			setTimeout(() => {
				open = [];
				busy = false;
			}, 850);
		}
	}

	newGame();
</script>

<svelte:head><title>Memory Match · Gamerooms</title></svelte:head>

<div class="fade-in kid">
	<header class="kid-head">
		<a class="btn btn--ghost btn--sm" href="/" aria-label="Back">←</a>
		<h1 class="kid-title">🧠 Memory Match</h1>
		<button type="button" class="btn btn--ghost btn--sm" onclick={() => newGame()}>New</button>
	</header>

	<div class="row">
		{#each LEVELS as lv (lv.id)}
			<button
				type="button"
				class="kid-pill lv"
				class:lv--on={level.id === lv.id}
				onclick={() => newGame(lv)}>{lv.pairs} pairs</button
			>
		{/each}
		<span class="kid-pill">👆 {moves}</span>
	</div>
	{#if best}<p class="muted" style="margin:0">Best: {best.value} moves</p>{/if}
	<a class="btn btn--ghost btn--sm friends" href="/?new=memory">👫 Play with friends</a>


	{#if done}
		<div class="card kid-done">
			<div class="kid-party emo">🎉</div>
			<h2>You found them all!</h2>
			<p class="muted">{moves} moves{improved ? ' · 🏆 new best!' : ''}</p>
			<button type="button" class="btn btn--primary" onclick={() => newGame()}>Play again</button>
		</div>
	{/if}

	<div class="board" style="--cols:{level.cols}">
		{#each cards as c (c.id)}
			{@const up = open.includes(c.id) || matched.has(c.id)}
			<button
				type="button"
				class="mcard"
				class:mcard--up={up}
				class:mcard--got={matched.has(c.id)}
				onclick={() => flip(c)}
				aria-label={up ? c.sym : 'Hidden card'}
			>
				<span class="face back">?</span>
				<span class="face front emo">{c.sym}</span>
			</button>
		{/each}
	</div>
</div>

<style>
	.row {
		display: flex;
		gap: 8px;
		flex-wrap: wrap;
		justify-content: center;
	}
	.lv {
		cursor: pointer;
		color: var(--text-dim);
	}
	.lv--on {
		background: var(--accent);
		border-color: var(--accent);
		color: var(--on-accent);
	}
	.board {
		display: grid;
		grid-template-columns: repeat(var(--cols), 1fr);
		gap: 12px;
		width: 100%;
	}
	.mcard {
		position: relative;
		aspect-ratio: 3 / 4;
		perspective: 600px;
		-webkit-tap-highlight-color: transparent;
	}
	.face {
		position: absolute;
		inset: 0;
		display: grid;
		place-items: center;
		border-radius: 20px;
		backface-visibility: hidden;
		transition: transform 0.4s cubic-bezier(0.34, 1.3, 0.64, 1);
	}
	.back {
		font-family: var(--font-display);
		font-size: 2.2rem;
		font-weight: 700;
		color: rgba(255, 255, 255, 0.9);
		background:
			radial-gradient(circle at 25% 25%, rgba(255, 255, 255, 0.3) 0 10%, transparent 11%),
			linear-gradient(145deg, #f97316, #c026d3);
		box-shadow: inset 0 -5px 0 rgba(0, 0, 0, 0.2);
	}
	.front {
		font-size: clamp(2rem, 11vw, 3.4rem);
		background: #fffdf7;
		box-shadow: inset 0 -5px 0 rgba(0, 0, 0, 0.08);
		transform: rotateY(180deg);
	}
	.mcard--up .back {
		transform: rotateY(-180deg);
	}
	.mcard--up .front {
		transform: rotateY(0);
	}
	.mcard--got .front {
		background: #dcfce7;
		animation: kid-pop 0.4s cubic-bezier(0.34, 1.56, 0.64, 1);
	}
	.mcard:active {
		transform: scale(0.95);
	}
</style>
