<script>
	// Room Memory Match: 2–4 players take turns flipping two cards. A match scores
	// and keeps the turn; a miss stays face-up until the next flip. The server
	// masks every face-down symbol (memoryView), so the deck can't be peeked.
	import { playMove, playCorrect, arm } from '$lib/sound.js';

	let { store, game, members, myUid } = $props();

	const nameOf = (uid) =>
		Number(uid) === Number(myUid) ? 'You' : members?.find((m) => Number(m.uid) === Number(uid))?.name || `Player ${uid}`;
	const turnUid = $derived(game.players[game.turnIdx]);
	const myTurn = $derived(!game.result && Number(turnUid) === Number(myUid));
	const missed = $derived(game.open.length === 2);
	let busy = $state(false);

	// chime whenever anyone's pair count goes up
	let lastFound = 0;
	$effect(() => {
		const found = Object.keys(game.matched).length;
		if (found > lastFound) playCorrect();
		lastFound = found;
	});

	async function flip(card) {
		if (busy || !myTurn || game.matched[card.id] != null || game.open.includes(card.id)) return;
		busy = true;
		try {
			arm();
			playMove();
			await store.post('memory/flip', { id: card.id });
		} catch (e) {
			console.error(e);
		} finally {
			busy = false;
		}
	}
</script>

<div class="mem">
	<div class="players">
		{#each game.players as uid, i (uid)}
			<span class="kid-pill" class:on={!game.result && game.turnIdx === i}>
				{nameOf(uid)} <strong>{game.scores[uid] ?? 0}</strong>
			</span>
		{/each}
	</div>

	<p class="turn">
		{#if game.result}🎉 All pairs found!
		{:else if myTurn}{missed ? 'No match — your turn now!' : 'Your turn — flip two cards'}
		{:else}{nameOf(turnUid)}'s turn…{/if}
	</p>

	<div class="board" class:board--wait={!myTurn}>
		{#each game.deck as c (c.id)}
			{@const up = c.sym != null}
			{@const owner = game.matched[c.id]}
			<button
				type="button"
				class="mcard"
				class:mcard--up={up}
				class:mcard--got={owner != null}
				class:mcard--mine={owner != null && Number(owner) === Number(myUid)}
				onclick={() => flip(c)}
				aria-label={up ? c.sym : 'Hidden card'}
			>
				<span class="face back">?</span>
				<span class="face front emo">{c.sym ?? ''}</span>
			</button>
		{/each}
	</div>
</div>

<style>
	.mem {
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 14px;
		padding: 8px 0 16px;
		width: 100%;
		max-width: 560px;
		margin: 0 auto;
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
		font-size: 1.2rem;
		font-weight: 600;
		text-align: center;
	}
	.board {
		display: grid;
		grid-template-columns: repeat(4, 1fr);
		gap: 10px;
		width: 100%;
	}
	.mcard {
		position: relative;
		aspect-ratio: 3 / 4;
		perspective: 600px;
		-webkit-tap-highlight-color: transparent;
	}
	.board--wait .mcard {
		cursor: default;
	}
	.face {
		position: absolute;
		inset: 0;
		display: grid;
		place-items: center;
		border-radius: 18px;
		backface-visibility: hidden;
		transition: transform 0.4s cubic-bezier(0.34, 1.3, 0.64, 1);
	}
	.back {
		font-family: var(--font-display);
		font-size: 2rem;
		font-weight: 700;
		color: rgba(255, 255, 255, 0.9);
		background:
			radial-gradient(circle at 25% 25%, rgba(255, 255, 255, 0.3) 0 10%, transparent 11%),
			linear-gradient(145deg, #f97316, #c026d3);
		box-shadow: inset 0 -5px 0 rgba(0, 0, 0, 0.2);
	}
	.front {
		font-size: clamp(1.8rem, 9vw, 3rem);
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
		background: #e0e7ff;
	}
	.mcard--mine .front {
		background: #dcfce7;
	}
</style>
