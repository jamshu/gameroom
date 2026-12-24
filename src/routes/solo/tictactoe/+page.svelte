<script>
	// Tic-Tac-Toe vs a beatable bot. Kid goes first as X. Rules in shared/kids.js.
	import { tttResult, tttBotMove } from '$lib/shared/kids.js';
	import { playMove, playCorrect, playPass, playWrong } from '$lib/sound.js';

	const ME = 'X';
	const BOT = 'O';
	let board = $state(Array(9).fill(null));
	let thinking = $state(false);
	let score = $state({ win: 0, draw: 0, lose: 0 });

	const result = $derived(tttResult(board));

	function play(i) {
		if (board[i] || result || thinking) return;
		board[i] = ME;
		playMove();
		if (settle()) return;
		thinking = true;
		setTimeout(() => {
			board[tttBotMove(board, BOT)] = BOT;
			thinking = false;
			settle();
		}, 500);
	}

	/** Score a finished board; true when the game is over. */
	function settle() {
		const r = tttResult(board);
		if (!r) return false;
		if (r.who === ME) (score.win++, playCorrect());
		else if (r.who === BOT) (score.lose++, playWrong());
		else (score.draw++, playPass());
		return true;
	}

	function again() {
		board = Array(9).fill(null);
	}
</script>

<svelte:head><title>Tic-Tac-Toe · Gamerooms</title></svelte:head>

<div class="fade-in kid">
	<header class="kid-head">
		<a class="btn btn--ghost btn--sm" href="/" aria-label="Back">←</a>
		<h1 class="kid-title">⭕ Tic-Tac-Toe</h1>
		<button type="button" class="btn btn--ghost btn--sm" onclick={again}>New</button>
	</header>

	<div class="scores">
		<span class="kid-pill">🙂 You {score.win}</span>
		<span class="kid-pill">🤝 {score.draw}</span>
		<span class="kid-pill">🤖 Bot {score.lose}</span>
	</div>

	<a class="btn btn--ghost btn--sm friends" href="/?new=tictactoe">👫 Play with friends</a>
	<p class="turn">
		{#if result?.who === ME}🎉 You win!
		{:else if result?.who === BOT}🤖 Bot wins — try again!
		{:else if result}🤝 It's a draw!
		{:else if thinking}🤖 Thinking…
		{:else}Your turn — tap a square{/if}
	</p>

	<div class="grid">
		{#each board as v, i (i)}
			<button
				type="button"
				class="cell"
				class:cell--win={result?.line?.includes(i)}
				onclick={() => play(i)}
				aria-label={v ? `${v} at square ${i + 1}` : `Empty square ${i + 1}`}
			>
				{#if v === ME}<span class="mark x">✕</span>{:else if v === BOT}<span class="mark o">◯</span>{/if}
			</button>
		{/each}
	</div>

	{#if result}
		<button type="button" class="btn btn--primary big" onclick={again}>Play again</button>
	{/if}
</div>

<style>
	.scores {
		display: flex;
		gap: 8px;
		flex-wrap: wrap;
		justify-content: center;
	}
	.turn {
		margin: 0;
		font-family: var(--font-display);
		font-size: 1.25rem;
		font-weight: 600;
		min-height: 1.6em;
	}
	.grid {
		display: grid;
		grid-template-columns: repeat(3, 1fr);
		gap: 10px;
		width: min(100%, 420px);
		padding: 10px;
		border-radius: 28px;
		background: linear-gradient(145deg, #22d3ee, #6366f1);
		box-shadow: inset 0 -6px 0 rgba(0, 0, 0, 0.2);
	}
	.cell {
		aspect-ratio: 1;
		border-radius: 20px;
		background: #fffdf7;
		box-shadow: inset 0 -5px 0 rgba(0, 0, 0, 0.08);
		display: grid;
		place-items: center;
		-webkit-tap-highlight-color: transparent;
		transition: transform 0.12s ease, background 0.2s ease;
	}
	.cell:active {
		transform: scale(0.94);
	}
	.cell--win {
		background: #fef08a;
	}
	.mark {
		font-family: var(--font-display);
		font-weight: 700;
		font-size: clamp(2.6rem, 16vw, 4.2rem);
		line-height: 1;
		animation: kid-pop 0.3s cubic-bezier(0.34, 1.56, 0.64, 1);
	}
	.x {
		color: #ef4444;
	}
	.o {
		color: #2563eb;
	}
	.big {
		padding: 14px 28px;
		font-size: 1.1rem;
	}
</style>
