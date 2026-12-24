<script>
	// Color Sort — a shape appears, tap the bucket of the same colour. Ten rounds,
	// a wrong tap just wiggles (no penalty beyond the star count). Rules in
	// shared/kids.js. Solo page and room race both render this; a race passes the
	// shared `rounds` and gets `onprogress(n)` after each cleared round.
	import { sortRound, SORT_ROUNDS as ROUNDS } from '$lib/shared/kids.js';
	import { playCorrect, playWrong } from '$lib/sound.js';

	let { rounds = null, onprogress = null, locked = false } = $props();
	const race = !!rounds;
	const SHAPES = {
		circle: 'M50 8a42 42 0 1 0 0.01 0Z',
		square: 'M14 14h72v72H14Z',
		star: 'M50 6l12.9 27.6 30.1 3.7-22.2 20.7 5.8 29.8L50 73 23.4 87.8l5.8-29.8L7 37.3l30.1-3.7Z',
		heart: 'M50 88S8 62 8 34a21 21 0 0 1 42-5 21 21 0 0 1 42 5c0 28-42 54-42 54Z',
		triangle: 'M50 8l44 80H6Z'
	};

	let round = $state(null);
	let n = $state(0);
	let mistakes = $state(0);
	let wrongId = $state(null);
	let hit = $state(false);

	const done = $derived(n >= ROUNDS);
	const stars = $derived(mistakes === 0 ? 3 : mistakes <= 3 ? 2 : 1);

	function newGame() {
		n = 0;
		mistakes = 0;
		round = race ? rounds[0] : sortRound(Math.random);
	}

	function choose(c) {
		if (hit || done || locked) return;
		if (c.id !== round.color.id) {
			mistakes++;
			wrongId = c.id;
			playWrong();
			setTimeout(() => (wrongId = null), 450);
			return;
		}
		playCorrect();
		hit = true;
		setTimeout(() => {
			hit = false;
			n++;
			onprogress?.(n);
			if (n < ROUNDS) round = race ? rounds[n] : sortRound(Math.random, round.color.id);
		}, 550);
	}

	newGame();
</script>

	<div class="progress" aria-label={`Round ${Math.min(n + 1, ROUNDS)} of ${ROUNDS}`}>
		{#each Array(ROUNDS) as _, i (i)}
			<span class="dot" class:dot--on={i < n}></span>
		{/each}
	</div>

	{#if done && race}
		<p class="ask">🏁 Done!</p>
	{:else if done}
		<div class="card kid-done">
			<div class="kid-party emo">{'⭐'.repeat(stars)}</div>
			<h2>Great sorting!</h2>
			<p class="muted">{mistakes === 0 ? 'Perfect — no mistakes!' : `${mistakes} oops — try for 3 stars!`}</p>
			<button type="button" class="btn btn--primary" onclick={newGame}>Play again</button>
		</div>
	{:else if round}
		<p class="ask">Which bucket matches?</p>
		<div class="stage">
			{#key `${n}-${round.color.id}`}
				<svg class="shape" class:shape--fly={hit} viewBox="0 0 100 100" aria-label={`${round.color.id} ${round.shape}`}>
					<path d={SHAPES[round.shape]} fill={round.color.hex} stroke="rgba(0,0,0,.18)" stroke-width="3" />
				</svg>
			{/key}
		</div>
		<div class="buckets">
			{#each round.choices as c (c.id)}
				<button
					type="button"
					class="bucket"
					class:bucket--wrong={wrongId === c.id}
					style="--c:{c.hex}"
					onclick={() => choose(c)}
					aria-label={`${c.id} bucket`}
				>
					<svg viewBox="0 0 100 90" aria-hidden="true">
						<path d="M10 20h80l-10 64H20Z" fill="var(--c)" />
						<rect x="4" y="12" width="92" height="14" rx="7" fill="var(--c)" />
						<rect x="4" y="12" width="92" height="14" rx="7" fill="rgba(255,255,255,.25)" />
					</svg>
				</button>
			{/each}
		</div>
	{/if}

<style>
	.progress {
		display: flex;
		gap: 6px;
	}
	.dot {
		width: 14px;
		height: 14px;
		border-radius: 999px;
		background: var(--surface-2);
		border: 2px solid var(--border);
		transition: background 0.2s ease, transform 0.2s ease;
	}
	.dot--on {
		background: var(--green);
		border-color: var(--green);
		transform: scale(1.15);
	}
	.ask {
		margin: 0;
		font-family: var(--font-display);
		font-size: 1.3rem;
		font-weight: 600;
	}
	.stage {
		display: grid;
		place-items: center;
		width: min(100%, 300px);
		aspect-ratio: 1;
		border-radius: 32px;
		background: #fffdf7;
		box-shadow: inset 0 -6px 0 rgba(0, 0, 0, 0.08), var(--shadow);
	}
	.shape {
		width: 72%;
		animation: kid-pop 0.4s cubic-bezier(0.34, 1.56, 0.64, 1);
		transition: transform 0.5s cubic-bezier(0.5, 0, 0.75, 0), opacity 0.5s ease;
	}
	.shape--fly {
		transform: translateY(160%) scale(0.3);
		opacity: 0;
	}
	.buckets {
		display: grid;
		grid-template-columns: repeat(3, 1fr);
		gap: 14px;
		width: 100%;
	}
	.bucket {
		padding: 14px 10px 10px;
		border-radius: 24px;
		background: var(--surface);
		border: 2px solid var(--border);
		box-shadow: 0 5px 0 color-mix(in srgb, var(--border) 80%, #000);
		-webkit-tap-highlight-color: transparent;
		transition: transform 0.1s ease, box-shadow 0.1s ease;
	}
	.bucket:active {
		transform: translateY(5px);
		box-shadow: none;
	}
	.bucket--wrong {
		animation: kid-wiggle 0.45s ease;
	}
	.bucket svg {
		width: 100%;
		display: block;
	}
</style>
