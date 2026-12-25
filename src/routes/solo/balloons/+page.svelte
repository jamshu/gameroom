<script>
	import BalloonPop from '$lib/components/BalloonPop.svelte';
	let game = $state(0); // bump to remount = new game
</script>

<svelte:head><title>Balloon Pop · Gamerooms</title></svelte:head>

<div class="fade-in kid">
	<header class="kid-head">
		<a class="btn btn--ghost btn--sm" href="/" aria-label="Back">←</a>
		<h1 class="kid-title">🎈 Balloon Pop</h1>
		<button type="button" class="btn btn--ghost btn--sm" onclick={() => game++}>New</button>
	</header>
	{#key game}<BalloonPop />{/key}
	<a class="btn btn--ghost btn--sm" href="/?new=balloons">👫 Race friends</a>
</div>
