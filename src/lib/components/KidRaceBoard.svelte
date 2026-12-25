<script>
	// Room race for the kid games: everyone plays the same rounds (from game.seed)
	// on their own screen; progress goes to <type>/step and comes back to everyone
	// as game.progress. First-to races (colour sort, balloons) end when someone
	// reaches the goal; best-of races (pattern, stars) when everyone is out.
	// Rules in shared/kids.js.
	import ColorSort from './ColorSort.svelte';
	import PatternRepeat from './PatternRepeat.svelte';
	import BalloonPop from './BalloonPop.svelte';
	import StarCatcher from './StarCatcher.svelte';
	import Pinball from './Pinball.svelte';
	import BrickBreaker from './BrickBreaker.svelte';
	import { sortRounds, patternTune, raceWinners, FIRST_TO } from '$lib/shared/kids.js';
	import { makeRng } from '$lib/shared/rng.js';

	let { store, game, members, myUid } = $props();

	const type = $derived(game.type);
	const sort = $derived(type === 'colorsort');
	const goal = $derived(FIRST_TO[type]); // undefined for best-of races
	const SAY = {
		colorsort: 'First to sort them all wins!',
		pattern: 'Longest tune wins!',
		balloons: `First to pop ${FIRST_TO.balloons} wins!`,
		stars: 'Most stars in a minute wins!',
		pinball: 'Highest score after 3 balls wins!',
		bricks: 'Highest score after 3 lives wins!'
	};
	const seeded = (kind) => makeRng(`${kind}-${game.seed}`);
	const me = (uid) => Number(uid) === Number(myUid);
	const nameOf = (uid) => (me(uid) ? 'You' : members?.find((m) => Number(m.uid) === Number(uid))?.name || `Player ${uid}`);
	const winners = $derived(raceWinners(game));
	const rounds = $derived(sort ? sortRounds(game.seed) : null);
	const tune = $derived(type === 'pattern' ? patternTune(game.seed) : null);
	const playing = $derived(game.players.some(me));

	const send = (path, body) => store.post(path, body).catch((e) => console.error(e));
</script>

<div class="race kid">
	<div class="racers">
		{#each game.players as uid (uid)}
			<span class="kid-pill" class:on={winners.some((w) => Number(w) === Number(uid))}>
				{nameOf(uid)} ·
				{#if goal}{game.progress[uid] || 0}/{goal}{:else}{{ stars: '⭐', pinball: '💫', bricks: '🧱' }[type] ?? 'Lv'} {game.progress[uid] || 0}{game.out?.[uid] ? ' ✋' : ''}{/if}
			</span>
		{/each}
	</div>

	{#if game.result}
		<p class="say">
			🎉 {winners.map(nameOf).join(' & ')}
			{winners.length === 1 && !winners.some(me) ? 'wins' : 'win'}!
		</p>
	{:else}
		<p class="muted say-sm">{SAY[type]}</p>
	{/if}

	{#if playing && !(game.result && goal)}
		{#if sort}
			<ColorSort {rounds} locked={!!game.result} onprogress={(n) => send('colorsort/step', { n })} />
		{:else if type === 'balloons'}
			<BalloonPop race rng={seeded('balloons')} onprogress={(n) => send('balloons/step', { n })} />
		{:else if !game.result && type === 'pattern'}
			<PatternRepeat {tune} onlevel={(level, out) => send('pattern/step', { level, out })} />
		{:else if !game.result && type === 'stars'}
			<StarCatcher race rng={seeded('stars')} onscore={(score, out) => send('stars/step', { score, out })} />
		{:else if !game.result && type === 'pinball'}
			<Pinball race onscore={(score, out) => send('pinball/step', { score, out })} />
		{:else if !game.result && type === 'bricks'}
			<BrickBreaker race rng={seeded('bricks')} onscore={(score, out) => send('bricks/step', { score, out })} />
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
