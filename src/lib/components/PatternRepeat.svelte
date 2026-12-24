<script>
	// Pattern Repeat — watch the pads light up, then tap them back in order. The
	// tune grows by one each round. Rules in shared/kids.js. Solo page and room
	// race both render this; a race passes the shared `tune` and gets
	// `onlevel(level, out)` after each repeated level and on the miss.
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

	let { tune = null, onlevel = null } = $props();
	const race = !!tune;

	let seq = $state([]);
	let step = $state(0);
	let phase = $state('idle'); // idle | watch | play | over
	let lit = $state(-1);
	let best = $state(race ? null : getBest('pattern', 'classic'));
	let improved = $state(false);
	let reached = $state(0);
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
		seq = race ? tune.slice(0, seq.length + 1) : extendPattern(seq);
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
			reached = seq.length - 1;
			onlevel?.(reached, true);
			if (race) return;
			const res = recordBest('pattern', 'classic', seq.length - 1);
			best = res.best;
			improved = res.improved;
		} else if (r === 'next') {
			step++;
		} else {
			phase = 'watch';
			onlevel?.(seq.length, seq.length === tune?.length);
			later(playCorrect, 250);
			if (seq.length === tune?.length) {
				reached = seq.length;
				phase = 'over';
			}
			else later(nextRound, 900);
		}
	}
</script>

<span class="kid-pill">Lv {level}</span>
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
	{:else if phase === 'over' && race}
		<p class="say">You reached level {reached}!</p>
	{:else if phase === 'over'}
		<div class="card kid-done">
			<div class="kid-party emo">🎶</div>
			<h2>You reached level {seq.length - 1}!</h2>
			<p class="muted">{improved ? '🏆 New best!' : 'Can you go further?'}</p>
			<button type="button" class="btn btn--primary" onclick={start}>Try again</button>
		</div>
	{/if}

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
