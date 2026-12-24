<script>
	// Pattern Repeat — watch the pads light up, then tap them back in order. The
	// tune grows by one each round. Rules in shared/kids.js.
	import { onDestroy } from 'svelte';
	import { extendPattern, patternStep } from '$lib/shared/kids.js';
	import { getBest, recordBest } from '$lib/solo-bests.js';
	import { playNote, playWrong, playCorrect } from '$lib/sound.js';

	const PADS = [
		{ color: '#ef4444', emoji: '🍎', freq: 329.63 },
		{ color: '#3b82f6', emoji: '🐳', freq: 392.0 },
		{ color: '#22c55e', emoji: '🐸', freq: 523.25 },
		{ color: '#facc15', emoji: '🌟', freq: 659.25 }
	];

	let seq = $state([]);
	let step = $state(0);
	let phase = $state('idle'); // idle | watch | play | over
	let lit = $state(-1);
	let best = $state(getBest('pattern', 'classic'));
	let improved = $state(false);
	let timers = [];
	onDestroy(() => timers.forEach(clearTimeout));
	const later = (fn, ms) => timers.push(setTimeout(fn, ms));

	const level = $derived(seq.length);

	function flash(pad, ms = 380) {
		lit = pad;
		playNote(PADS[pad].freq);
		later(() => (lit = -1), ms);
	}

	function nextRound() {
		seq = extendPattern(seq);
		step = 0;
		phase = 'watch';
		// speeds up a little as the tune grows
		const gap = Math.max(380, 700 - seq.length * 25);
		seq.forEach((pad, i) => later(() => flash(pad, gap * 0.6), 600 + i * gap));
		later(() => (phase = 'play'), 600 + seq.length * gap);
	}

	function start() {
		timers.forEach(clearTimeout);
		timers = [];
		seq = [];
		improved = false;
		nextRound();
	}

	function tap(pad) {
		if (phase !== 'play') return;
		flash(pad, 220);
		const r = patternStep(seq, step, pad);
		if (r === 'wrong') {
			phase = 'over';
			playWrong();
			const res = recordBest('pattern', 'classic', seq.length - 1);
			best = res.best;
			improved = res.improved;
		} else if (r === 'next') {
			step++;
		} else {
			phase = 'watch';
			later(playCorrect, 250);
			later(nextRound, 900);
		}
	}
</script>

<svelte:head><title>Pattern Repeat · Gamerooms</title></svelte:head>

<div class="fade-in kid">
	<header class="kid-head">
		<a class="btn btn--ghost btn--sm" href="/" aria-label="Back">←</a>
		<h1 class="kid-title">🎵 Pattern Repeat</h1>
		<span class="kid-pill">Lv {level}</span>
	</header>

	<p class="say">
		{#if phase === 'watch'}👀 Watch…
		{:else if phase === 'play'}👆 Your turn! ({step}/{seq.length})
		{:else if phase === 'over'}Oops!
		{:else}Copy the tune!{/if}
	</p>
	{#if best}<p class="muted" style="margin:0">Best: level {best.value}</p>{/if}

	<div class="pads" class:pads--locked={phase !== 'play'}>
		{#each PADS as p, i (i)}
			<button
				type="button"
				class="pad"
				class:pad--lit={lit === i}
				style="--c:{p.color}"
				onclick={() => tap(i)}
				aria-label={`Pad ${i + 1}`}
			>
				<span class="emo">{p.emoji}</span>
			</button>
		{/each}
	</div>

	{#if phase === 'idle'}
		<button type="button" class="btn btn--primary big" onclick={start}>▶ Start</button>
	{:else if phase === 'over'}
		<div class="card kid-done">
			<div class="kid-party emo">🎶</div>
			<h2>You reached level {seq.length - 1}!</h2>
			<p class="muted">{improved ? '🏆 New best!' : 'Can you go further?'}</p>
			<button type="button" class="btn btn--primary" onclick={start}>Try again</button>
		</div>
	{/if}
</div>

<style>
	.say {
		margin: 0;
		font-family: var(--font-display);
		font-size: 1.35rem;
		font-weight: 600;
		min-height: 1.5em;
	}
	.pads {
		display: grid;
		grid-template-columns: repeat(2, 1fr);
		gap: 16px;
		width: min(100%, 400px);
	}
	.pad {
		aspect-ratio: 1;
		border-radius: 32px;
		background: var(--c);
		box-shadow:
			inset 0 -8px 0 rgba(0, 0, 0, 0.22),
			inset 0 3px 0 rgba(255, 255, 255, 0.3);
		display: grid;
		place-items: center;
		font-size: clamp(2.4rem, 14vw, 3.6rem);
		filter: saturate(0.7) brightness(0.8);
		-webkit-tap-highlight-color: transparent;
		transition: transform 0.12s ease, filter 0.12s ease, box-shadow 0.12s ease;
	}
	.pad--lit {
		filter: saturate(1.2) brightness(1.2);
		transform: scale(1.06);
		box-shadow:
			0 0 0 6px color-mix(in srgb, var(--c) 40%, transparent),
			0 0 40px var(--c);
	}
	.pads:not(.pads--locked) .pad:active {
		transform: scale(0.94);
	}
	.pads--locked .pad {
		cursor: default;
	}
	.big {
		padding: 16px 36px;
		font-size: 1.2rem;
	}
</style>
