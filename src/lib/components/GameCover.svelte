<script>
	// Big game cover art — a gradient tile with a confetti pattern and a giant
	// emoji. Pure CSS, so every game (and any new one) gets art with no assets.
	// ponytail: swap in real illustrations per id when they exist.
	import { COVERS } from '$lib/games.js';

	let { id, emoji, size = 'md' } = $props();
	const [a, b] = $derived(COVERS[id] ?? ['#ff4d6d', '#6d28d9']);
</script>

<span class="cover cover--{size}" style="--a:{a}; --b:{b}" aria-hidden="true">
	<span class="glyph emo">{emoji}</span>
</span>

<style>
	.cover {
		position: relative;
		display: grid;
		place-items: center;
		width: 100%;
		aspect-ratio: 1;
		border-radius: 24px;
		overflow: hidden;
		background:
			radial-gradient(circle at 18% 22%, rgba(255, 255, 255, 0.35) 0 7%, transparent 7.5%),
			radial-gradient(circle at 84% 16%, rgba(255, 255, 255, 0.22) 0 4%, transparent 4.5%),
			radial-gradient(circle at 78% 82%, rgba(255, 255, 255, 0.18) 0 10%, transparent 10.5%),
			radial-gradient(circle at 12% 88%, rgba(0, 0, 0, 0.18) 0 12%, transparent 12.5%),
			radial-gradient(120% 90% at 30% 10%, rgba(255, 255, 255, 0.25), transparent 55%),
			linear-gradient(145deg, var(--a), var(--b));
		box-shadow:
			inset 0 -6px 0 rgba(0, 0, 0, 0.18),
			inset 0 2px 0 rgba(255, 255, 255, 0.3);
	}
	.glyph {
		font-size: 4.4rem;
		transform: rotate(-8deg);
		filter: drop-shadow(0 8px 10px rgba(0, 0, 0, 0.35));
	}
	.cover--sm {
		border-radius: 16px;
	}
	.cover--sm .glyph {
		font-size: 1.9rem;
	}
	.cover--lg .glyph {
		font-size: 5.6rem;
	}
</style>
