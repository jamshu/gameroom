<script>
	// The multiplayer half of sudoku: everything room-shaped — whose board is
	// whose, what the rival ticker says, where a digit gets POSTed — so that
	// SudokuBoard stays a pure grid the solo page can use unchanged.
	//
	// There is no local rules copy here on purpose. The solution never reaches the
	// client, so every digit is a round trip and the SERVER decides whether it was
	// right. That is also what enforces the ten-second freeze: a client ignoring
	// its own countdown is still refused (see applySudokuFill).
	import SudokuBoard from './SudokuBoard.svelte';
	import { MODES } from '$lib/shared/sudoku.js';

	let { store, game, members, myUid } = $props();

	const nameOf = (uid) =>
		members?.find((m) => Number(m.uid) === Number(uid))?.name || `Player ${uid}`;

	// gameView projects everyone but me down to their metrics and keeps my own
	// `filled`/`frozenUntil`. Once my game is over it sends everyone's digits too,
	// which is what the spectate switcher below renders. A spectator has no entry.
	const mine = $derived(game?.boards?.[myUid] ?? null);
	const amPlayer = $derived(!!mine);
	const fewest = $derived(game?.mode === MODES.FEWEST);

	/* The game is over, which is NOT the same as "someone won": a fewest-mistakes
	   game every player quit ends with no winner at all, so `result` is null and
	   `endedAt` is the only thing that says it has finished. */
	const over = $derived(!!(game?.result || game?.endedAt));
	const iWon = $derived(over && Number(game?.result) === Number(myUid));
	// my own race is done — finished, eliminated or conceded — while others play on
	const myRaceOver = $derived(!!(mine?.doneAt || mine?.outAt));

	const others = $derived(
		Object.entries(game?.boards ?? {})
			.filter(([uid]) => Number(uid) !== Number(myUid))
			.map(([uid, b]) => ({
				uid: Number(uid),
				name: nameOf(uid),
				pct: b?.pct ?? 0,
				mistakes: b?.mistakes ?? 0,
				done: !!b?.doneAt,
				out: !!b?.outAt,
				gaveUp: !!b?.gaveUp,
				filled: b?.filled ?? null
			}))
			// furthest along first, so the person to beat is at the top
			.sort((a, b) => b.pct - a.pct)
	);

	// Which board is on screen. null = my own. Only ever set once my own race is
	// over, and cleared if the player I was watching stops being watchable.
	let watchUid = $state(null);
	const watching = $derived(
		watchUid == null ? null : (others.find((o) => o.uid === watchUid) ?? null)
	);
	// Only boards the server actually sent digits for can be opened.
	const watchable = $derived(others.filter((o) => o.filled));

	$effect(() => {
		if (watchUid != null && !watching?.filled) watchUid = null;
	});

	// In fewest-mistakes mode the bar to beat is the best finish so far; a player
	// still going is out the moment they REACH it, so this is what they're racing.
	const bar = $derived.by(() => {
		if (!fewest) return null;
		const finished = Object.values(game?.boards ?? {}).filter((b) => b?.doneAt);
		if (!finished.length) return null;
		return Math.min(...finished.map((b) => b.mistakes || 0));
	});

	let conceding = $state(false);

	/**
	 * Send one digit. Returns `{ correct }` for the board's flash — anything else
	 * (a rejection, a dropped request) is reported as "nothing happened" rather
	 * than as a wrong answer, so a flaky connection never costs a mistake.
	 */
	async function fill(cell, digit) {
		try {
			const res = await store.post('sudoku/fill', { cell, digit });
			return { ok: true, correct: res?.correct !== false };
		} catch {
			return { ok: false };
		}
	}

	async function giveUp() {
		if (conceding) return;
		conceding = true;
		try {
			await store.post('sudoku/giveup', {});
		} catch {
			// the button stays available — the state push will say if it landed
		} finally {
			conceding = false;
		}
	}
</script>

{#if over}
	<p class="verdict" class:won={iWon}>
		{#if !game.result}
			Nobody finished — no winner.
		{:else if iWon}
			🏆 {fewest ? `You win — ${mine?.mistakes ?? 0} mistake${mine?.mistakes === 1 ? '' : 's'}` : 'You solved it first!'}
		{:else}
			{nameOf(game.result)}
			{fewest ? 'wins with the fewest mistakes' : 'solved it first'}
		{/if}
	</p>
{:else if !amPlayer}
	<p class="muted spectating">Spectating — you can see how far everyone has got.</p>
{:else if mine?.outAt}
	<p class="verdict">
		{mine.gaveUp ? 'You gave up.' : `Out — ${mine.mistakes} mistakes.`} Waiting for the others…
	</p>
{:else if mine?.doneAt}
	<p class="verdict won">
		✓ Done with {mine.mistakes} mistake{mine.mistakes === 1 ? '' : 's'}.
		{fewest ? 'You win unless someone finishes below that.' : ''}
	</p>
{:else if fewest && bar != null}
	<p class="muted bar">
		Beat <b>{bar}</b> mistake{bar === 1 ? '' : 's'} to win — you're out if you reach it.
	</p>
{/if}

<!-- Switching boards is offered once your own race is over: there is nothing
     left for you to do, and by then the server has sent everyone's digits. -->
{#if watchable.length && (myRaceOver || over)}
	<div class="watch" role="group" aria-label="Whose board to show">
		<button type="button" class="chip" class:on={watchUid == null} onclick={() => (watchUid = null)}>
			Your board
		</button>
		{#each watchable as o (o.uid)}
			<button type="button" class="chip" class:on={watchUid === o.uid} onclick={() => (watchUid = o.uid)}>
				{o.name}
				<small>{o.done ? '✓' : o.out ? '✗' : `${o.pct}%`}</small>
			</button>
		{/each}
	</div>
{/if}

<SudokuBoard
	puzzle={game.puzzle}
	filled={watching ? watching.filled : (mine?.filled ?? {})}
	mistakes={watching ? watching.mistakes : (mine?.mistakes ?? 0)}
	frozenUntil={watching ? 0 : (mine?.frozenUntil ?? 0)}
	done={over || myRaceOver}
	disabled={!amPlayer || !!watching}
	rivals={others}
	onFill={fill}
/>

{#if amPlayer && !over && !myRaceOver}
	<div class="concede">
		<button type="button" class="btn btn--ghost btn--sm" onclick={giveUp} disabled={conceding}>
			{conceding ? 'Giving up…' : 'Give up'}
		</button>
	</div>
{/if}

<style>
	.verdict {
		text-align: center;
		font-family: var(--font-display);
		font-weight: 700;
		font-size: 1.05rem;
		margin: 0 auto 10px;
		padding: 10px 18px;
		width: fit-content;
		max-width: 100%;
		box-sizing: border-box;
		border-radius: 999px;
		background: var(--surface);
		box-shadow: var(--shadow-sm);
		color: var(--text-dim);
		animation: kid-pop 0.3s ease-out;
	}
	.verdict.won {
		color: #2a1a00;
		background: linear-gradient(180deg, color-mix(in srgb, var(--gold) 80%, #fff), var(--gold));
		box-shadow: inset 0 -4px 0 rgba(0, 0, 0, 0.15), var(--shadow-sm);
	}
	.spectating,
	.bar {
		text-align: center;
		margin: 0 0 10px;
	}
	.watch {
		display: flex;
		flex-wrap: wrap;
		gap: 8px;
		justify-content: center;
		margin: 0 0 10px;
	}
	.chip {
		all: unset;
		cursor: pointer;
		display: inline-flex;
		align-items: center;
		gap: 6px;
		min-height: 40px;
		box-sizing: border-box;
		padding: 0 14px;
		border-radius: 999px;
		background: linear-gradient(180deg, var(--surface-2), var(--surface));
		box-shadow: inset 0 -3px 0 rgba(0, 0, 0, 0.2), var(--shadow-sm);
		color: var(--text-dim);
		font-size: 0.88rem;
		font-weight: 600;
		transition: transform 0.1s;
		-webkit-tap-highlight-color: transparent;
	}
	.chip:active {
		transform: scale(0.95);
	}
	.chip:focus-visible {
		outline: 3px solid var(--accent);
		outline-offset: 2px;
	}
	.chip small {
		opacity: 0.75;
		font-variant-numeric: tabular-nums;
	}
	.chip.on {
		color: #fff;
		background: linear-gradient(180deg, color-mix(in srgb, var(--accent) 85%, #fff), var(--accent));
	}
	.concede {
		display: flex;
		justify-content: center;
		margin-top: 14px;
	}
	.concede .btn {
		min-height: 44px;
		padding-inline: 22px;
	}
	@media (prefers-reduced-motion: reduce) {
		.verdict {
			animation: none;
		}
		.chip {
			transition: none;
		}
	}
</style>
