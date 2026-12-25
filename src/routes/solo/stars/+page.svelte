<script>
	import StarCatcher from '$lib/components/StarCatcher.svelte';
	let game = $state(0); // bump to remount = new game
</script>

<svelte:head><title>Star Catcher · Gamerooms</title></svelte:head>

<div class="fade-in kid">
	<header class="kid-head">
		<a class="btn btn--ghost btn--sm" href="/" aria-label="Back">←</a>
		<h1 class="kid-title">🌟 Star Catcher</h1>
		<button type="button" class="btn btn--ghost btn--sm" onclick={() => game++}>New</button>
	</header>
	{#key game}<StarCatcher />{/key}
	<a class="btn btn--ghost btn--sm" href="/?new=stars">👫 Race friends</a>
</div>
