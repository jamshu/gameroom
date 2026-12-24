<script>
	// Multiplayer Blackjack (no money). `game` is the per-session view: every up-card
	// is public, the dealer's hole card is masked until the round is done. Totals are
	// computed server-side and carried on the view, so the client never miscounts.
	import PlayingCard from './PlayingCard.svelte';
	import { playMove, playCapture, arm } from '$lib/sound.js';

	let { store, game, members, myUid } = $props();

	const nameOf = (uid) =>
		members?.find((m) => Number(m.uid) === Number(uid))?.name || `Player ${uid}`;

	const myTurn = $derived(
		Number(game.players[game.turnIdx]) === Number(myUid) && game.phase === 'playing'
	);
	const done = $derived(game.phase === 'done');
	let busy = $state(false);

	async function act(move) {
		if (busy || !myTurn) return;
		busy = true;
		try {
			arm();
			await store.post(`blackjack/${move}`, {});
			move === 'hit' ? playCapture() : playMove();
		} catch (e) {
			console.error(e);
		} finally {
			busy = false;
		}
	}

	const outcomeLabel = { win: '✅ Win', lose: '❌ Lose', push: '➖ Push' };
</script>

<div class="bj-table">
<div class="dealer">
	<h3><span class="avatar" aria-hidden="true">🎩</span>Dealer {#if done}<span class="tot" class:bust={game.dealer.bust}>({game.dealer.total}{game.dealer.bust ? ' — bust' : ''})</span>{:else}<span class="tot">({game.dealer.up}+?)</span>{/if}</h3>
	<div class="hand">
		{#each game.dealer.cards as card, i (i)}
			<PlayingCard card={card.hidden ? null : card} faceDown={!!card.hidden} />
		{/each}
	</div>
</div>

<div class="seats">
	{#each game.players as uid (uid)}
		{@const h = game.hands[uid]}
		{@const isMe = Number(uid) === Number(myUid)}
		{@const isTurn = Number(game.players[game.turnIdx]) === Number(uid) && game.phase === 'playing'}
		<div class="seat" class:me={isMe} class:active={isTurn}>
			<div class="seat-head">
				<span class="pname"><span class="avatar sm" class:mine={isMe} aria-hidden="true">{(isMe ? 'You' : nameOf(uid)).slice(0, 1).toUpperCase()}</span>{isMe ? 'You' : nameOf(uid)}</span>
				<span class="tot" class:bust={h.bust}>{h.total}{h.bust ? ' bust' : ''}</span>
			</div>
			<div class="hand">
				{#each h.cards as card, i (i)}<PlayingCard {card} small />{/each}
			</div>
			{#if done}
				<span class="outcome">{outcomeLabel[game.outcomes?.[uid]] ?? ''}</span>
			{:else if game.busted[uid]}
				<span class="state">bust</span>
			{:else if game.standing[uid]}
				<span class="state">stands</span>
			{:else if isTurn}
				<span class="state turn">acting…</span>
			{/if}
		</div>
	{/each}
</div>
</div>

{#if myTurn}
	<div class="controls">
		<button class="btn btn--primary bj-chip hit" onclick={() => act('hit')} disabled={busy}>Hit</button>
		<button class="btn bj-chip stand" onclick={() => act('stand')} disabled={busy}>Stand</button>
	</div>
{:else if !done}
	<p class="turn-note">Waiting for {nameOf(game.players[game.turnIdx])}…</p>
{:else}
	<p class="turn-note">Round over — {game.dealer.bust ? 'dealer busts' : `dealer has ${game.dealer.total}`}.</p>
{/if}

<style>
	/* felt table: leather rail, green felt with vignette, curved player edge */
	.bj-table {
		position: relative;
		width: 100%;
		max-width: 640px;
		margin: 0 auto;
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 18px;
		padding: 20px 12px 44px;
		border: 10px solid transparent;
		border-radius: 36px 36px 50% 50% / 36px 36px 18% 18%;
		background:
			radial-gradient(ellipse 80% 65% at 50% 40%, #1f9a5c 0%, #137443 55%, #0b4d2c 100%) padding-box,
			linear-gradient(180deg, #6b3a22, #3d1d10 60%, #2a130a) border-box;
		box-shadow:
			inset 0 0 0 2px rgba(255, 204, 51, 0.35),
			inset 0 0 60px rgba(0, 0, 0, 0.45),
			0 3px 0 #1c0c05,
			var(--shadow-lg);
	}
	.dealer,
	.seat {
		text-align: center;
	}
	.dealer {
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 12px;
	}
	.dealer h3 {
		display: inline-flex;
		align-items: center;
		gap: 8px;
		margin: 0;
		padding: 4px 8px 4px 4px;
		border-radius: 999px;
		background: rgba(0, 0, 0, 0.28);
		color: #fff;
		font-size: 1rem;
	}
	.avatar {
		display: grid;
		place-items: center;
		width: 32px;
		height: 32px;
		border-radius: 50%;
		font-size: 18px;
		background: linear-gradient(180deg, #3b3450, #241f30);
		box-shadow: inset 0 -3px 0 rgba(0, 0, 0, 0.3);
	}
	.avatar.sm {
		width: 24px;
		height: 24px;
		font-size: 12px;
		font-family: var(--font-display);
		color: #fff;
	}
	.avatar.mine {
		background: linear-gradient(180deg, #ff6f8a, var(--accent));
	}
	.tot {
		padding: 2px 9px;
		border-radius: 999px;
		font-family: var(--font-display);
		font-weight: 700;
		font-size: 14px;
		color: #2a1a00;
		background: linear-gradient(180deg, #ffe07a, var(--gold));
		box-shadow: inset 0 -2px 0 rgba(0, 0, 0, 0.18);
		font-variant-numeric: tabular-nums;
	}
	.tot.bust {
		color: #fff;
		background: linear-gradient(180deg, #ff6b6b, #d6334a);
	}
	.hand {
		display: inline-flex;
		justify-content: center;
		padding-left: 22px; /* balance the overlap */
	}
	.hand :global(.card) {
		margin-left: -22px;
	}
	.seat .hand {
		padding-left: 18px;
	}
	.seat .hand :global(.card) {
		margin-left: -18px;
	}
	.seats {
		display: flex;
		flex-wrap: wrap;
		justify-content: center;
		gap: 10px;
		width: 100%;
	}
	.seat {
		padding: 10px;
		border-radius: 18px;
		background: rgba(0, 0, 0, 0.22);
		border: 2px solid rgba(255, 255, 255, 0.08);
		box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.06);
		min-width: 132px;
		transition:
			box-shadow 0.2s ease,
			border-color 0.2s ease;
	}
	.seat.me {
		border-color: color-mix(in srgb, var(--accent) 70%, transparent);
	}
	.seat.active {
		border-color: var(--gold);
		box-shadow:
			0 0 0 3px rgba(255, 204, 51, 0.25),
			0 0 24px rgba(255, 204, 51, 0.35);
	}
	.seat-head {
		display: flex;
		justify-content: space-between;
		align-items: center;
		gap: 10px;
		margin-bottom: 8px;
		font-size: 14px;
		color: #fff;
	}
	.pname {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		font-weight: 600;
		max-width: 9em;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.outcome,
	.state {
		display: block;
		margin-top: 8px;
		font-size: 13px;
		font-weight: 600;
		color: rgba(255, 255, 255, 0.75);
	}
	.state.turn {
		color: var(--gold);
	}
	/* chunky casino-chip buttons */
	.controls {
		display: flex;
		justify-content: center;
		gap: 28px;
		margin-top: 20px;
	}
	.bj-chip {
		position: relative;
		width: 84px;
		height: 84px;
		padding: 0;
		border-radius: 50%;
		border: 7px dashed rgba(255, 255, 255, 0.9);
		font-size: 1.1rem;
		font-weight: 700;
		color: #fff;
		text-shadow: 0 2px 0 rgba(0, 0, 0, 0.25);
		background-clip: padding-box;
	}
	.bj-chip::before {
		content: '';
		position: absolute;
		inset: 5px;
		border-radius: 50%;
		border: 2px solid rgba(255, 255, 255, 0.55);
		background: radial-gradient(circle at 35% 25%, rgba(255, 255, 255, 0.35), transparent 55%);
		pointer-events: none;
	}
	.bj-chip.hit {
		background-color: var(--accent);
		box-shadow: 0 0 0 3px #b8243f, 0 6px 0 3px #8e1a30, 0 14px 24px rgba(0, 0, 0, 0.45);
	}
	.bj-chip.stand {
		background-color: #1f8f57;
		box-shadow: 0 0 0 3px #136b3f, 0 6px 0 3px #0c4a2b, 0 14px 24px rgba(0, 0, 0, 0.45);
	}
	.bj-chip:not(:disabled):active {
		transform: translateY(5px) scale(0.96);
	}
	.turn-note {
		text-align: center;
		color: var(--text-dim);
		font-size: 13px;
		margin-top: 16px;
	}
</style>
