<script>
	import Pinball from '$lib/components/Pinball.svelte';
	let game = $state(0); // bump to remount = new game
</script>

<svelte:head><title>Pinball · Gamerooms</title></svelte:head>

<div class="fade-in kid">
	<header class="kid-head">
		<a class="btn btn--ghost btn--sm" href="/" aria-label="Back">←</a>
		<h1 class="kid-title">💫 Pinball</h1>
		<button type="button" class="btn btn--ghost btn--sm" onclick={() => game++}>New</button>
	</header>
	{#key game}<Pinball />{/key}
	<a class="btn btn--ghost btn--sm" href="/?new=pinball">👫 Race friends</a>
</div>
