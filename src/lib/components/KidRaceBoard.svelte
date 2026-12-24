<script>
	// Room race for Color Sort and Pattern Repeat: everyone plays the same rounds
	// (from game.seed) on their own screen; progress goes to colorsort/step or
	// pattern/step and comes back to everyone as game.progress. Rules in shared/kids.js.
	import ColorSort from './ColorSort.svelte';
	import PatternRepeat from './PatternRepeat.svelte';
	import { sortRounds, patternTune, raceWinners, SORT_ROUNDS } from '$lib/shared/kids.js';

	let { store, game, members, myUid } = $props();

	const sort = $derived(game.type === 'colorsort');
	const me = (uid) => Number(uid) === Number(myUid);
	const nameOf = (uid) => (me(uid) ? 'You' : members?.find((m) => Number(m.uid) === Number(uid))?.name || `Player ${uid}`);
	const winners = $derived(raceWinners(game));
	const rounds = $derived(sort ? sortRounds(game.seed) : null);
	const tune = $derived(sort ? null : patternTune(game.seed));
	const playing = $derived(game.players.some(me));

	const send = (path, body) => store.post(path, body).catch((e) => console.error(e));
</script>

<div class="race kid">
	<div class="racers">
		{#each game.players as uid (uid)}
			<span class="kid-pill" class:on={winners.some((w) => Number(w) === Number(uid))}>
				{nameOf(uid)} ·
				{#if sort}{game.progress[uid] || 0}/{SORT_ROUNDS}{:else}Lv {game.progress[uid] || 0}{game.out?.[uid] ? ' ✋' : ''}{/if}
			</span>
		{/each}
	</div>

	{#if game.result}
		<p class="say">
			🎉 {winners.map(nameOf).join(' & ')}
			{winners.length === 1 && !winners.some(me) ? 'wins' : 'win'}!
		</p>
	{:else}
		<p class="muted say-sm">{sort ? 'First to sort them all wins!' : 'Longest tune wins!'}</p>
	{/if}

	{#if playing && !(game.result && sort)}
		{#if sort}
			<ColorSort {rounds} locked={!!game.result} onprogress={(n) => send('colorsort/step', { n })} />
		{:else if !game.result}
			<PatternRepeat {tune} onlevel={(level, out) => send('pattern/step', { level, out })} />
		{/if}
	{/if}
</div>

<style>
	.race {
		padding: 8px 0 16px;
	}
	.racers {
		display: flex;
		gap: 8px;
		flex-wrap: wrap;
		justify-content: center;
	}
	.on {
		border-color: var(--accent);
		box-shadow: 0 0 0 3px color-mix(in srgb, var(--accent) 30%, transparent);
	}
	.say {
		margin: 0;
		font-family: var(--font-display);
		font-size: 1.3rem;
		font-weight: 600;
	}
	.say-sm {
		margin: 0;
	}
</style>
