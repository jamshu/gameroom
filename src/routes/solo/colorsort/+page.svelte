<script>
	import ColorSort from '$lib/components/ColorSort.svelte';
	let game = $state(0); // bump to remount = new game
</script>

<svelte:head><title>Color Sort · Gamerooms</title></svelte:head>

<div class="fade-in kid">
	<header class="kid-head">
		<a class="btn btn--ghost btn--sm" href="/" aria-label="Back">←</a>
		<h1 class="kid-title">🎨 Color Sort</h1>
		<button type="button" class="btn btn--ghost btn--sm" onclick={() => game++}>New</button>
	</header>
	{#key game}<ColorSort />{/key}
	<a class="btn btn--ghost btn--sm" href="/?new=colorsort">👫 Race friends</a>
</div>
