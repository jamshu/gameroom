<script>
	import PatternRepeat from '$lib/components/PatternRepeat.svelte';
</script>

<svelte:head><title>Pattern Repeat · Gamerooms</title></svelte:head>

<div class="fade-in kid">
	<header class="kid-head">
		<a class="btn btn--ghost btn--sm" href="/" aria-label="Back">←</a>
		<h1 class="kid-title">🎵 Pattern Repeat</h1>
		<a class="btn btn--ghost btn--sm" href="/?new=pattern">👫 Race</a>
	</header>
	<PatternRepeat />
</div>
