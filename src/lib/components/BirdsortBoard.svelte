<script>
	// The bird-sort tree, used by BOTH the solo page and the multiplayer race.
	//
	// Owns no game state — only the selection (tap a branch to pick up its outer
	// birds, tap another to move them). `tubes` comes down as a prop and every move
	// goes back out through `onMove(from, to)`, so the solo page can apply it
	// against the local rules while the room page POSTs to the server. Neither host
	// knows how the other validates.
	//
	// LAYOUT: each "tube" in the rules is a horizontal BRANCH off a central trunk.
	// Birds perch from the trunk (index 0) outward to the tip (last index); the tip
	// is the open, movable end — the "top" of the stack in tube terms.
	import { onDestroy } from 'svelte';
	import { playCorrect, playWrong, arm } from '$lib/sound.js';
	import { HEIGHT, progressOf } from '$lib/shared/birdsort.js';

	let { tubes = [], disabled = false, done = false, rivals = [], onMove } = $props();

	// One glyph + colour per bird kind. Colour AND shape both differ so the board
	// is readable for colour-blind players.
	const KINDS = [
		{ bg: '#ef4444', glyph: '🐦' },
		{ bg: '#f59e0b', glyph: '🐤' },
		{ bg: '#eab308', glyph: '🦆' },
		{ bg: '#22c55e', glyph: '🦜' },
		{ bg: '#3b82f6', glyph: '🕊️' },
		{ bg: '#a855f7', glyph: '🦉' }
	];

	let selected = $state(null); // index of the picked-up branch, or null
	let wrongAt = $state(null); // branch index flashing after an illegal move
	let wrongTimer = null;
	let busy = $state(false);

	const progress = $derived(progressOf(tubes));
	const locked = $derived(disabled || done || busy);

	// Branches alternate sides of the trunk, so the tree looks like a tree rather
	// than a comb. Left branches mirror (birds grow leftward from the trunk).
	const sideOf = (ti) => (ti % 2 === 0 ? 'right' : 'left');

	onDestroy(() => clearTimeout(wrongTimer));

	function flashWrong(i) {
		clearTimeout(wrongTimer);
		wrongAt = i;
		wrongTimer = setTimeout(() => (wrongAt = null), 400);
	}

	async function tap(i) {
		if (locked) return;
		arm();
		if (selected == null) {
			if (tubes[i]?.length) selected = i; // can't pick up an empty branch
			return;
		}
		if (i === selected) {
			selected = null; // tap the held branch again to put it back
			return;
		}
		const from = selected;
		selected = null;
		busy = true;
		try {
			const res = await onMove?.(from, i);
			if (res && res.ok === false) {
				flashWrong(from);
				playWrong();
			} else {
				playCorrect();
			}
		} catch {
			flashWrong(from);
		} finally {
			busy = false;
		}
	}

	// The outer same-colour run of the held branch lifts, so it's clear which birds
	// will fly before you commit.
	function isLifting(ti, bi) {
		if (ti !== selected) return false;
		const t = tubes[ti];
		if (!t?.length) return false;
		const top = t[t.length - 1];
		for (let k = t.length - 1; k >= 0; k--) {
			if (t[k] !== top) return bi > k;
		}
		return true; // whole branch is one colour
	}
</script>

<div class="birdsort">
	<div class="hud">
		<span class="stat" title="Branches sorted">
			<strong>{progress.pct}%</strong>
			<small>{progress.done}/{progress.total}</small>
		</span>
	</div>

	{#if rivals.length}
		<ul class="rivals">
			{#each rivals as r (r.uid)}
				<li class:done={r.done}>
					<span class="ravatar" aria-hidden="true">{r.name.slice(0, 1).toUpperCase()}</span>
					<span class="rname">{r.name}</span>
					<span class="bar"><i style="width:{r.pct}%"></i></span>
					<span class="rpct">{r.done ? '✓' : `${r.pct}%`}</span>
				</li>
			{/each}
		</ul>
	{/if}

	<div class="tree" class:locked>
		<div class="canopy" aria-hidden="true"></div>
		<div class="trunk" aria-hidden="true"></div>
		<div class="ground" aria-hidden="true"></div>
		<div class="branches">
			{#each tubes as tube, ti (ti)}
				<button
					type="button"
					class="branch {sideOf(ti)}"
					class:sel={selected === ti}
					class:wrong={wrongAt === ti}
					onclick={() => tap(ti)}
					aria-label={`Branch ${ti + 1}, ${tube.length} birds`}
				>
					<span class="twig"></span>
					<span class="perches">
						{#each Array(HEIGHT) as _, j (j)}
							{@const bird = tube[j]}
							<span
								class="perch"
								class:filled={bird != null}
								class:lift={bird != null && isLifting(ti, j)}
								style={bird != null ? `background:${KINDS[bird]?.bg}` : ''}
							>
								{bird != null ? (KINDS[bird]?.glyph ?? '') : ''}
							</span>
						{/each}
					</span>
				</button>
			{/each}
		</div>
	</div>
</div>

<style>
	.birdsort {
		display: flex;
		flex-direction: column;
		gap: 12px;
		align-items: center;
		width: 100%;
	}
	.hud {
		display: flex;
		gap: 8px;
		justify-content: center;
	}
	.stat {
		display: inline-flex;
		align-items: baseline;
		gap: 6px;
		padding: 6px 14px;
		border-radius: 999px;
		background: var(--surface);
		box-shadow: var(--shadow-sm);
		color: var(--text-dim);
		font-variant-numeric: tabular-nums;
	}
	.stat strong {
		color: var(--green);
		font-family: var(--font-display);
		font-size: 1.05rem;
	}

	/* rival ticker — native list rows; hidden in solo (empty array) */
	.rivals {
		list-style: none;
		margin: 0;
		padding: 6px 12px;
		width: 100%;
		max-width: var(--board-cap, 520px);
		display: flex;
		flex-direction: column;
		gap: 6px;
		border-radius: var(--radius-sm);
		background: var(--surface);
		box-shadow: var(--shadow-sm);
	}
	.rivals li {
		display: flex;
		align-items: center;
		gap: 10px;
		min-height: 32px;
		font-size: 0.85rem;
		color: var(--text-dim);
	}
	.ravatar {
		display: grid;
		place-items: center;
		flex: 0 0 26px;
		height: 26px;
		border-radius: 50%;
		font-family: var(--font-display);
		font-size: 12px;
		font-weight: 700;
		color: #fff;
		background: linear-gradient(180deg, #4a4264, var(--surface-2));
		box-shadow: inset 0 -2px 0 rgba(0, 0, 0, 0.25);
	}
	.rivals li.done .ravatar {
		background: linear-gradient(180deg, #5ff0b5, #1fb57a);
	}
	.rname {
		flex: 0 0 5.5em;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		color: var(--text);
		font-weight: 600;
	}
	.bar {
		flex: 1;
		height: 8px;
		border-radius: 999px;
		background: var(--surface-2);
		box-shadow: inset 0 1px 2px rgba(0, 0, 0, 0.4);
		overflow: hidden;
	}
	.bar i {
		display: block;
		height: 100%;
		border-radius: inherit;
		background: linear-gradient(90deg, var(--accent), #ff8aa0);
		transition: width 0.3s ease;
	}
	.rivals li.done .bar i {
		background: linear-gradient(90deg, #1fb57a, var(--green, #22c55e));
	}
	.rpct {
		flex: 0 0 2.5em;
		text-align: right;
		font-variant-numeric: tabular-nums;
	}

	/* --- the tree ------------------------------------------------------------ */
	.tree {
		position: relative;
		width: 100%;
		max-width: var(--board-cap, 520px);
		display: flex;
		justify-content: center;
		padding: 64px 0 46px;
		border-radius: var(--radius);
		overflow: hidden;
		/* dusk sky behind the tree */
		background:
			radial-gradient(ellipse 70% 40% at 50% 0%, rgba(120, 220, 160, 0.18), transparent 70%),
			linear-gradient(180deg, #2a3a5c 0%, #2b2742 55%, #241f30 100%);
		box-shadow:
			inset 0 1px 0 rgba(255, 255, 255, 0.08),
			var(--shadow);
		transition: opacity 0.2s ease;
	}
	.tree.locked {
		opacity: 0.75;
	}
	/* leafy crown over the top of the trunk */
	.canopy {
		position: absolute;
		top: -40px;
		left: 50%;
		width: 260px;
		height: 120px;
		translate: -50% 0;
		background:
			radial-gradient(circle at 30% 50%, rgba(255, 255, 255, 0.18) 0 10px, transparent 11px),
			radial-gradient(circle at 62% 42%, rgba(255, 255, 255, 0.14) 0 8px, transparent 9px),
			radial-gradient(circle at 14% 66%, #2c8f4f 0 22px, transparent 23px),
			radial-gradient(circle at 86% 66%, #2c8f4f 0 22px, transparent 23px),
			radial-gradient(circle at 28% 58%, #3fbf6a 0 28px, transparent 29px),
			radial-gradient(circle at 72% 58%, #37ad60 0 30px, transparent 31px),
			radial-gradient(circle at 50% 72%, #2a8a4c 0 34px, transparent 35px),
			radial-gradient(circle at 40% 36%, #52d27d 0 28px, transparent 29px),
			radial-gradient(circle at 60% 34%, #48c574 0 28px, transparent 29px);
		filter: drop-shadow(0 6px 8px rgba(0, 0, 0, 0.35));
		pointer-events: none;
	}
	/* grassy ground the trunk stands in */
	.ground {
		position: absolute;
		left: 0;
		right: 0;
		bottom: 0;
		height: 34px;
		background:
			radial-gradient(ellipse 60% 100% at 50% 100%, #2f9a55, transparent 70%),
			linear-gradient(180deg, transparent, rgba(47, 154, 85, 0.35));
		pointer-events: none;
	}
	/* central trunk running the height of the branch stack: bark gradient + grain */
	.trunk {
		position: absolute;
		top: 30px;
		bottom: 14px;
		left: 50%;
		width: 22px;
		transform: translateX(-50%);
		border-radius: 11px 11px 6px 6px;
		background:
			repeating-linear-gradient(90deg, rgba(0, 0, 0, 0.14) 0 2px, transparent 2px 6px),
			linear-gradient(90deg, #4e2f17, #8a5a2b 40%, #a06a36 55%, #5c3a1c);
		box-shadow:
			inset -3px 0 0 rgba(0, 0, 0, 0.2),
			0 8px 20px rgba(0, 0, 0, 0.45);
	}
	.branches {
		position: relative;
		z-index: 1;
		display: flex;
		flex-direction: column;
		width: 100%;
	}

	/* one branch = one tube. Right branches grow rightward, left ones mirror. */
	.branch {
		all: unset;
		position: relative;
		display: flex;
		align-items: center;
		gap: 4px;
		max-width: 50%;
		box-sizing: border-box;
		cursor: pointer;
		padding: 4px 0 8px;
		-webkit-tap-highlight-color: transparent;
	}
	/* the long woody limb under the birds' feet */
	.branch::before {
		content: '';
		position: absolute;
		bottom: 4px;
		height: 9px;
		background:
			repeating-linear-gradient(0deg, rgba(0, 0, 0, 0.12) 0 1px, transparent 1px 3px),
			linear-gradient(180deg, #a06a36, #7a4c24 60%, #5c3a1c);
		box-shadow: 0 3px 4px rgba(0, 0, 0, 0.35);
		transition:
			background 0.2s ease,
			box-shadow 0.2s ease;
	}
	/* a leaf sprouting at the tip */
	.branch::after {
		content: '';
		position: absolute;
		bottom: 6px;
		width: 14px;
		height: 9px;
		border-radius: 0 100% 0 100%;
		background: linear-gradient(135deg, #5fdc88, #2f9a55);
		pointer-events: none;
	}
	/* branches hug the trunk; consecutive ones (opposite sides) overlap by half a
	   row so the tree is staggered rather than a tall ladder */
	.branch + .branch {
		margin-top: -10px;
	}
	.branch.right {
		align-self: flex-start;
		margin-left: 50%;
		flex-direction: row;
		padding-left: 11px; /* clear the trunk */
		padding-right: 6px; /* bare tip past the last bird */
	}
	.branch.right::before {
		left: 0;
		right: 6px;
		border-radius: 0 6px 6px 0;
	}
	.branch.right::after {
		right: -4px;
		rotate: -20deg;
	}
	.branch.left {
		align-self: flex-end;
		margin-right: 50%;
		flex-direction: row-reverse;
		padding-right: 11px;
		padding-left: 6px;
	}
	.branch.left::before {
		right: 0;
		left: 6px;
		border-radius: 6px 0 0 6px;
	}
	.branch.left::after {
		left: -4px;
		transform: scaleX(-1);
		rotate: 20deg;
	}
	.branch:focus-visible {
		outline: 3px solid var(--gold);
		outline-offset: 2px;
		border-radius: 999px;
	}

	/* a tiny knot where the limb meets the trunk */
	.twig {
		flex: 0 0 2px;
		height: 6px;
	}

	.perches {
		position: relative;
		display: flex;
		align-items: center;
		gap: 3px;
		flex: 0 0 auto;
	}
	.branch.left .perches {
		flex-direction: row-reverse; /* index 0 stays nearest the trunk */
	}

	.perch {
		position: relative;
		display: grid;
		place-items: center;
		width: 34px;
		height: 34px;
		flex: 0 0 34px;
		border-radius: 50%;
		background: rgba(255, 255, 255, 0.04);
		box-shadow: inset 0 0 0 2px rgba(255, 255, 255, 0.08);
		font-size: 1.1rem;
		transition: transform 0.18s cubic-bezier(0.34, 1.56, 0.64, 1);
	}
	/* glossy token: colour comes inline; bottom edge + drop shadow + highlight */
	.perch.filled {
		box-shadow:
			inset 0 -4px 0 rgba(0, 0, 0, 0.22),
			inset 0 0 0 2px rgba(255, 255, 255, 0.18),
			0 4px 6px rgba(0, 0, 0, 0.35);
		animation: perch-pop 0.3s cubic-bezier(0.34, 1.56, 0.64, 1) both;
	}
	.perch.filled::after {
		content: '';
		position: absolute;
		top: 3px;
		left: 6px;
		width: 55%;
		height: 38%;
		border-radius: 50%;
		background: linear-gradient(180deg, rgba(255, 255, 255, 0.6), rgba(255, 255, 255, 0));
		pointer-events: none;
	}
	.branch:active .perch.filled {
		transform: scale(0.94);
	}
	/* the outer run of the held branch rises, as if about to take flight */
	.perch.lift,
	.branch:active .perch.lift {
		transform: translateY(-9px) scale(1.06);
		box-shadow:
			inset 0 -4px 0 rgba(0, 0, 0, 0.22),
			inset 0 0 0 2px rgba(255, 255, 255, 0.35),
			0 10px 14px rgba(0, 0, 0, 0.4),
			0 0 14px rgba(255, 204, 51, 0.55);
	}

	/* selected branch: the limb turns gold and glows */
	.branch.sel::before {
		background: linear-gradient(180deg, #ffe07a, var(--gold) 55%, #d99a12);
		box-shadow:
			0 0 0 2px rgba(255, 204, 51, 0.35),
			0 0 18px rgba(255, 204, 51, 0.7);
	}
	.branch.wrong {
		animation: shake 0.3s;
	}
	.branch.wrong::before {
		background: linear-gradient(180deg, #ff8a8a, #d6334a);
	}
	@keyframes shake {
		25% { transform: translateX(-3px); }
		75% { transform: translateX(3px); }
	}
	@keyframes perch-pop {
		from { transform: scale(0.6); opacity: 0; }
	}
	@media (prefers-reduced-motion: reduce) {
		.branch.wrong { animation: none; }
		.perch,
		.perch.filled { animation: none; transition: none; }
	}
	@media (min-width: 761px) {
		.tree {
			max-width: min(var(--board-cap, 520px), 560px);
		}
		.perch {
			width: 46px;
			height: 46px;
			flex-basis: 46px;
			font-size: 1.45rem;
		}
		.perches {
			gap: 5px;
		}
		.branch + .branch {
			margin-top: -14px;
		}
	}
</style>
