<script>
	// Solo Blackjack — local, offline. Same rules module as the room; the "opponent"
	// is the dealer, whose play is a fixed rule inside blackjack.js (hit < 17), so
	// there is no bot to write. You are the only player. Tracks a win streak.
	import PlayingCard from '$lib/components/PlayingCard.svelte';
	import { initBlackjack, hit, stand, handValue } from '$lib/shared/blackjack.js';
	import { getBest, recordBest } from '$lib/solo-bests.js';
	import { playMove, playCapture, arm } from '$lib/sound.js';

	const YOU = 0;

	let game = $state(initBlackjack([YOU]));
	let streak = $state(0);
	let best = $state(getBest('blackjack'));

	const done = $derived(game.phase === 'done');
	const myTotal = $derived(handValue(game.hands[YOU]));
	const dealerShown = $derived(
		done ? handValue(game.dealer) : handValue([game.dealer[0]])
	);

	function newGame() {
		game = initBlackjack([YOU]);
	}
	function settleIfDone() {
		if (game.phase !== 'done') return;
		const won = game.outcomes[YOU] === 'win';
		streak = won ? streak + 1 : 0;
		if (won) best = recordBest('blackjack', null, streak).best;
	}
	function doHit() {
		if (done) return;
		hit(game, YOU);
		playCapture();
		settleIfDone();
	}
	function doStand() {
		if (done) return;
		stand(game, YOU);
		playMove();
		settleIfDone();
	}

	const outcomeLabel = { win: '✅ You win', lose: '❌ You lose', push: '➖ Push' };
	arm();
</script>

<svelte:head><title>Solo Blackjack · Gamerooms</title></svelte:head>

<div class="fade-in solo">
	<header class="solo-head">
		<a class="btn btn--ghost btn--sm" href="/" aria-label="Back">←</a>
		<h1 class="title">🎰 Blackjack</h1>
		<button class="btn btn--ghost btn--sm" onclick={newGame}>New</button>
	</header>

	<p class="streak">🔥 Win streak: <strong>{streak}</strong>{#if best} <span class="sep">·</span> best <strong>{best.value}</strong>{/if}</p>

	<div class="table">
		<section class="area dealer-zone">
			<h3 class="seat-row">
				<span class="avatar" aria-hidden="true">🎩</span>
				<span class="who">Dealer</span>
				<span class="tot" class:bust={done && dealerShown.bust}>{done ? dealerShown.total + (dealerShown.bust ? ' bust' : '') : dealerShown.total + '+?'}</span>
			</h3>
			<div class="hand">
				{#each game.dealer as card, i (i)}
					<PlayingCard card={!done && i === 1 ? null : card} faceDown={!done && i === 1} />
				{/each}
			</div>
		</section>

		<div class="felt-print" aria-hidden="true">
			<span>Blackjack pays 3 to 2</span>
			<small>Dealer must stand on 17</small>
		</div>

		<section class="area player-zone">
			<div class="hand">
				{#each game.hands[YOU] as card, i (i)}<PlayingCard {card} />{/each}
			</div>
			<h3 class="seat-row">
				<span class="avatar me" aria-hidden="true">🙂</span>
				<span class="who">You</span>
				<span class="tot" class:bust={myTotal.bust}>{myTotal.total}{myTotal.bust ? ' bust' : ''}</span>
			</h3>
		</section>

		{#if done}
			<p class="verdict" class:won={game.outcomes[YOU] === 'win'}>{outcomeLabel[game.outcomes[YOU]]}</p>
		{/if}
	</div>

	{#if done}
		<button class="btn btn--primary deal" onclick={newGame}>Deal again</button>
	{:else}
		<div class="controls">
			<button class="btn btn--primary bj-chip hit" onclick={doHit}>Hit</button>
			<button class="btn bj-chip stand" onclick={doStand}>Stand</button>
		</div>
	{/if}
</div>

<style>
	.solo {
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 14px;
		max-width: 560px;
		margin: 0 auto;
		padding-bottom: 24px;
	}
	.solo-head {
		display: flex;
		align-items: center;
		gap: 12px;
		width: 100%;
	}
	.title {
		margin: 0;
		font-size: 1.25rem;
		flex: 1;
		text-align: center;
	}
	.streak {
		font-size: 13px;
		color: var(--text-dim);
		margin: 0;
		padding: 6px 14px;
		border-radius: 999px;
		background: var(--surface);
		box-shadow: var(--shadow-sm);
	}
	.streak strong {
		color: var(--gold);
	}
	.sep {
		opacity: 0.5;
	}

	/* ── the table: leather rail around green felt, curved player edge ── */
	.table {
		position: relative;
		width: 100%;
		min-height: min(560px, calc(100dvh - 300px));
		display: flex;
		flex-direction: column;
		justify-content: space-between;
		align-items: center;
		gap: 10px;
		padding: 22px 12px 40px;
		border: 10px solid transparent;
		border-radius: 36px 36px 50% 50% / 36px 36px 22% 22%;
		background:
			radial-gradient(ellipse 80% 65% at 50% 42%, #1f9a5c 0%, #137443 55%, #0b4d2c 100%) padding-box,
			linear-gradient(180deg, #6b3a22, #3d1d10 60%, #2a130a) border-box;
		box-shadow:
			inset 0 0 0 2px rgba(255, 204, 51, 0.35),
			inset 0 0 60px rgba(0, 0, 0, 0.45),
			0 3px 0 #1c0c05,
			var(--shadow-lg);
		overflow: hidden;
	}
	/* felt grain */
	.table::before {
		content: '';
		position: absolute;
		inset: 0;
		border-radius: inherit;
		background: repeating-radial-gradient(circle at 30% 20%, rgba(255, 255, 255, 0.025) 0 1px, transparent 1px 3px);
		pointer-events: none;
	}
	.area {
		position: relative;
		text-align: center;
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 12px;
	}
	.area h3 {
		margin: 0;
	}
	.seat-row {
		display: inline-flex;
		align-items: center;
		gap: 8px;
		padding: 4px 6px 4px 4px;
		border-radius: 999px;
		background: rgba(0, 0, 0, 0.28);
		box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.08);
		font-size: 1rem;
		color: #fff;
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
	.avatar.me {
		background: linear-gradient(180deg, #ff6f8a, var(--accent));
	}
	.who {
		font-family: var(--font-display);
		font-weight: 600;
	}
	.tot {
		min-width: 34px;
		padding: 3px 10px;
		border-radius: 999px;
		font-family: var(--font-display);
		font-weight: 700;
		font-size: 15px;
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
		min-height: 108px;
		padding-left: 22px; /* balance the overlap so the fan stays centred */
	}
	/* overlap like a dealt hand, each card a touch lower than the last */
	.hand :global(.card) {
		margin-left: -22px;
	}
	.hand :global(.card:nth-child(2)) { translate: 0 3px; }
	.hand :global(.card:nth-child(3)) { translate: 0 6px; }
	.hand :global(.card:nth-child(4)) { translate: 0 9px; }
	.hand :global(.card:nth-child(n + 5)) { translate: 0 12px; }

	.felt-print {
		position: relative;
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 2px;
		padding: 8px 22px;
		border-top: 2px solid rgba(255, 204, 51, 0.35);
		border-bottom: 2px solid rgba(255, 204, 51, 0.35);
		border-radius: 50%;
		color: rgba(255, 220, 120, 0.75);
		text-transform: uppercase;
		letter-spacing: 0.14em;
		font-family: var(--font-display);
		font-size: 12px;
		font-weight: 700;
		text-align: center;
	}
	.felt-print small {
		font-size: 9px;
		letter-spacing: 0.18em;
		opacity: 0.75;
	}

	.verdict {
		position: absolute;
		left: 50%;
		top: 50%;
		translate: -50% -50%;
		z-index: 2;
		margin: 0;
		padding: 12px 26px;
		border-radius: 999px;
		font-family: var(--font-display);
		font-size: 1.25rem;
		font-weight: 700;
		white-space: nowrap;
		color: #fff;
		background: linear-gradient(180deg, #3b3450, #1d1828);
		box-shadow:
			inset 0 -4px 0 rgba(0, 0, 0, 0.3),
			0 0 0 3px rgba(255, 255, 255, 0.12),
			var(--shadow);
		animation: kid-pop 0.45s cubic-bezier(0.34, 1.56, 0.64, 1) both;
	}
	.verdict.won {
		color: #2a1a00;
		background: linear-gradient(180deg, #ffe07a, var(--gold));
		box-shadow:
			inset 0 -4px 0 rgba(0, 0, 0, 0.18),
			0 0 0 4px rgba(255, 204, 51, 0.3),
			0 0 40px rgba(255, 204, 51, 0.5);
	}

	/* ── chunky casino-chip action buttons ── */
	.controls {
		display: flex;
		gap: 28px;
		padding-top: 4px;
	}
	.bj-chip {
		position: relative;
		width: 88px;
		height: 88px;
		padding: 0;
		border-radius: 50%;
		border: 7px dashed rgba(255, 255, 255, 0.9);
		font-size: 1.15rem;
		font-weight: 700;
		letter-spacing: 0.02em;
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
		box-shadow:
			0 0 0 3px #b8243f,
			0 6px 0 3px #8e1a30,
			0 14px 24px rgba(0, 0, 0, 0.45);
	}
	.bj-chip.stand {
		background-color: #1f8f57;
		box-shadow:
			0 0 0 3px #136b3f,
			0 6px 0 3px #0c4a2b,
			0 14px 24px rgba(0, 0, 0, 0.45);
	}
	.bj-chip:not(:disabled):active {
		transform: translateY(5px) scale(0.96);
	}
	.bj-chip.hit:not(:disabled):active {
		box-shadow: 0 0 0 3px #b8243f, 0 1px 0 3px #8e1a30, 0 6px 12px rgba(0, 0, 0, 0.4);
	}
	.bj-chip.stand:not(:disabled):active {
		box-shadow: 0 0 0 3px #136b3f, 0 1px 0 3px #0c4a2b, 0 6px 12px rgba(0, 0, 0, 0.4);
	}
	.deal {
		min-width: 200px;
		min-height: 54px;
		font-size: 1.1rem;
		border-radius: 999px;
		animation: kid-pop 0.45s cubic-bezier(0.34, 1.56, 0.64, 1) both;
	}
	@media (prefers-reduced-motion: reduce) {
		.verdict,
		.deal {
			animation: none;
		}
	}
</style>
