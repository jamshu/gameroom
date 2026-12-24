<script>
	// Room Tic-Tac-Toe: two players, X (players[0]) moves first. Server-authoritative
	// via POST tictactoe/play; rules in shared/kids.js.
	import { playMove, arm } from '$lib/sound.js';

	let { store, game, members, myUid } = $props();

	const nameOf = (uid) =>
		Number(uid) === Number(myUid) ? 'You' : members?.find((m) => Number(m.uid) === Number(uid))?.name || `Player ${uid}`;
	const turnUid = $derived(game.players[game.turnIdx]);
	const myTurn = $derived(!game.result && Number(turnUid) === Number(myUid));
	let busy = $state(false);

	async function play(cell) {
		if (busy || !myTurn || game.board[cell]) return;
		busy = true;
		try {
			arm();
			playMove();
			await store.post('tictactoe/play', { cell });
		} catch (e) {
			console.error(e);
		} finally {
			busy = false;
		}
	}
</script>

<div class="ttt">
	<div class="players">
		{#each game.players as uid, i (uid)}
			<span class="kid-pill" class:on={!game.result && game.turnIdx === i}>
				<span class={i === 0 ? 'x' : 'o'}>{i === 0 ? '✕' : '◯'}</span>
				{nameOf(uid)}
			</span>
		{/each}
	</div>

	<p class="turn">
		{#if game.result === 'draw'}🤝 It's a draw!
		{:else if game.result}🎉 {nameOf(game.result)} {Number(game.result) === Number(myUid) ? 'win' : 'wins'}!
		{:else if myTurn}Your turn — tap a square
		{:else}Waiting for {nameOf(turnUid)}…{/if}
	</p>

	<div class="grid" class:grid--wait={!myTurn}>
		{#each game.board as v, i (i)}
			<button
				type="button"
				class="cell"
				class:cell--win={game.line?.includes(i)}
				onclick={() => play(i)}
				aria-label={v ? `${v} at square ${i + 1}` : `Empty square ${i + 1}`}
			>
				{#if v === 'X'}<span class="mark x">✕</span>{:else if v === 'O'}<span class="mark o">◯</span>{/if}
			</button>
		{/each}
	</div>
</div>

<style>
	.ttt {
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 14px;
		padding: 8px 0 16px;
	}
	.players {
		display: flex;
		gap: 8px;
		flex-wrap: wrap;
		justify-content: center;
	}
	.on {
		border-color: var(--accent);
		box-shadow: 0 0 0 3px color-mix(in srgb, var(--accent) 30%, transparent);
	}
	.turn {
		margin: 0;
		font-family: var(--font-display);
		font-size: 1.25rem;
		font-weight: 600;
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
		transition: filter 0.2s ease;
	}
	.grid--wait {
		filter: saturate(0.6);
	}
	.cell {
		aspect-ratio: 1;
		border-radius: 20px;
		background: #fffdf7;
		box-shadow: inset 0 -5px 0 rgba(0, 0, 0, 0.08);
		display: grid;
		place-items: center;
		-webkit-tap-highlight-color: transparent;
		transition: transform 0.12s ease;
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
		font-weight: 700;
	}
	.o {
		color: #2563eb;
		font-weight: 700;
	}
</style>
