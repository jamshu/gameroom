<script>
	import BrickBreaker from '$lib/components/BrickBreaker.svelte';
	let game = $state(0); // bump to remount = new game
</script>

<svelte:head><title>Brick Breaker · Gamerooms</title></svelte:head>

<div class="fade-in kid">
	<header class="kid-head">
		<a class="btn btn--ghost btn--sm" href="/" aria-label="Back">←</a>
		<h1 class="kid-title">🧱 Brick Breaker</h1>
		<button type="button" class="btn btn--ghost btn--sm" onclick={() => game++}>New</button>
	</header>
	{#key game}<BrickBreaker />{/key}
	<a class="btn btn--ghost btn--sm" href="/?new=bricks">👫 Race friends</a>
</div>
