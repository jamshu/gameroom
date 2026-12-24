<script>
	// The sudoku grid, used by BOTH the solo page and the multiplayer race.
	//
	// It owns no game state — only selection and the transient "that was wrong"
	// flash. `filled` and `mistakes` come down as props and every entry goes back
	// out through `onFill`, so the solo page can answer from the local solution
	// while the room page POSTs to the server. Neither host has to know how the
	// other validates, and the rules live in exactly one place per mode.
	//
	// Wrong digits are REJECTED rather than placed (see the plan): the grid is
	// therefore always valid, a full grid is a correct grid, and there is nothing
	// to erase. That is why there is no eraser key.
	import { onDestroy } from 'svelte';
	import { playCorrect, playWrong, arm } from '$lib/sound.js';
	import { rowOf, colOf, boxOf, progressOf } from '$lib/shared/sudoku.js';
	import { createSudokuTheme, SUDOKU_THEMES } from '$lib/sudokuthemes.svelte.js';

	let {
		puzzle,
		filled = {},
		mistakes = 0,
		frozenUntil = 0,
		disabled = false,
		done = false,
		rivals = [],
		onFill
	} = $props();

	// Per-device, not per-game: the picker lives here so the solo page and the
	// race both get it from the one shared component.
	const theme = createSudokuTheme();
	let themeMenu = $state(null);

	/** Pick and close. The popover hangs directly over the grid's top rows, so
	 *  leaving it open would put cells behind something untappable. */
	function pickTheme(id) {
		theme.set(id);
		if (themeMenu) themeMenu.open = false;
	}

	let selected = $state(null);
	let wrongAt = $state(null); // cell index flashing red
	let wrongDigit = $state(null); // shown in that cell until the flash ends
	let wrongTimer = null;
	let busy = $state(false);

	// Ticks only while frozen, so the countdown is live without a permanent timer.
	let now = $state(Date.now());
	let freezeTimer = null;

	const progress = $derived(progressOf(puzzle ?? [], filled));
	const frozenMs = $derived(Math.max(0, (frozenUntil || 0) - now));
	const isFrozen = $derived(frozenMs > 0);
	const locked = $derived(disabled || done || isFrozen || busy);

	$effect(() => {
		// re-arm whenever a freeze starts; clear it the moment one ends
		if (frozenUntil > Date.now()) {
			if (!freezeTimer) freezeTimer = setInterval(() => (now = Date.now()), 200);
		} else if (freezeTimer) {
			clearInterval(freezeTimer);
			freezeTimer = null;
		}
	});

	onDestroy(() => {
		clearInterval(freezeTimer);
		clearTimeout(wrongTimer);
	});

	const isGiven = (i) => puzzle?.[i] !== 0;
	const digitAt = (i) => (isGiven(i) ? puzzle[i] : (filled?.[i] ?? 0));

	/** Cells sharing a row, column or box with the selection — the standard
	 *  "where can this digit not go" highlight. */
	function isPeer(i) {
		if (selected == null || i === selected) return false;
		return rowOf(i) === rowOf(selected) || colOf(i) === colOf(selected) || boxOf(i) === boxOf(selected);
	}

	/** Every other cell showing the same digit as the selection. */
	function isSameDigit(i) {
		if (selected == null || i === selected) return false;
		const d = digitAt(selected);
		return d !== 0 && digitAt(i) === d;
	}

	function selectCell(i) {
		if (isGiven(i) || filled?.[i]) {
			// A filled cell is still worth selecting — it drives the peer highlight.
			selected = i;
			return;
		}
		selected = i;
	}

	async function enter(digit) {
		if (locked || selected == null) return;
		if (isGiven(selected) || filled?.[selected]) return;
		arm();

		const cell = selected;
		busy = true;
		try {
			const res = await onFill?.(cell, digit);
			// `undefined` from a host that doesn't report back is treated as accepted;
			// only an explicit `correct: false` flashes.
			if (res && res.correct === false) {
				flashWrong(cell, digit);
				playWrong();
			} else {
				playCorrect();
			}
		} catch {
			// A failed round trip is not a wrong answer — say nothing rather than
			// blaming the player for a dropped request.
		} finally {
			busy = false;
		}
	}

	function flashWrong(cell, digit) {
		clearTimeout(wrongTimer);
		wrongAt = cell;
		wrongDigit = digit;
		wrongTimer = setTimeout(() => {
			wrongAt = null;
			wrongDigit = null;
		}, 700);
	}

	function onKey(e) {
		if (locked) return;
		if (e.key >= '1' && e.key <= '9') {
			enter(Number(e.key));
			e.preventDefault();
			return;
		}
		if (selected == null) return;
		// arrow keys move the selection — a keyboard player shouldn't have to reach
		// for the mouse between every digit
		const moves = { ArrowLeft: [0, -1], ArrowRight: [0, 1], ArrowUp: [-1, 0], ArrowDown: [1, 0] };
		const m = moves[e.key];
		if (!m) return;
		const r = Math.min(8, Math.max(0, rowOf(selected) + m[0]));
		const c = Math.min(8, Math.max(0, colOf(selected) + m[1]));
		selected = r * 9 + c;
		e.preventDefault();
	}

	/** How many of each digit are still unplaced — a keypad button for a digit
	 *  that is already nine-times placed is dimmed rather than removed, so the
	 *  pad never reflows under the player's thumb mid-game. */
	/** 0..80 as a real array — Svelte's `#each` needs an iterable, and an
	 *  array-like `{ length: 81 }` is not one. */
	const CELLS = Array.from({ length: 81 }, (_, i) => i);

	const remaining = $derived.by(() => {
		const counts = new Array(10).fill(9);
		for (let i = 0; i < 81; i++) {
			const d = digitAt(i);
			if (d) counts[d]--;
		}
		return counts;
	});
</script>

<svelte:window on:keydown={onKey} />

<div class="sudoku" style={theme.style}>
	<div class="hud">
		<span class="stat stat--progress" title="Cells completed" style="--pct:{progress.pct}%">
			<strong>{progress.pct}%</strong>
			<small>{progress.done}/{progress.total}</small>
		</span>
		<span class="stat" class:stat--bad={mistakes > 0} title="Wrong entries">
			✗ <strong>{mistakes}</strong>
		</span>
		{#if isFrozen}
			<span class="stat stat--frozen">❄ {(frozenMs / 1000).toFixed(1)}s</span>
		{/if}
		<details class="theme-menu" bind:this={themeMenu}>
			<summary class="stat" title="Board theme">🎨</summary>
			<div class="menu-pop card">
				<span class="menu-label">Board theme</span>
				<div class="swatches" role="radiogroup" aria-label="Board theme">
					{#each SUDOKU_THEMES as t (t.id)}
						<button
							type="button"
							class="swatch"
							class:on={theme.id === t.id}
							style="background:{t.swatch}"
							role="radio"
							aria-checked={theme.id === t.id}
							aria-label={t.label}
							title={t.label}
							onclick={() => pickTheme(t.id)}
						></button>
					{/each}
				</div>
			</div>
		</details>
	</div>

	{#if rivals.length}
		<ul class="rivals">
			{#each rivals as r (r.uid)}
				<li class:done={r.done} class:out={r.out}>
					<span class="ravatar" aria-hidden="true">{(r.name || '?')[0]}</span>
					<span class="rname">{r.name}</span>
					<span class="bar"><i style="width:{r.pct}%"></i></span>
					<!-- mistakes matter in fewest-mistakes mode and are worth seeing in
					     either, so the ticker carries them next to the progress -->
					<span class="rmiss" class:some={r.mistakes > 0} title="Wrong entries">✗{r.mistakes}</span>
					<span class="rpct">{r.done ? '✓' : r.out ? '—' : `${r.pct}%`}</span>
				</li>
			{/each}
		</ul>
	{/if}

	<div class="grid" class:locked>
		{#each CELLS as i (i)}
			{@const d = i === wrongAt ? wrongDigit : digitAt(i)}
			<button
				type="button"
				class="cell"
				class:given={isGiven(i)}
				class:sel={selected === i}
				class:peer={isPeer(i)}
				class:same={isSameDigit(i)}
				class:wrong={wrongAt === i}
				class:r3={rowOf(i) % 3 === 2 && rowOf(i) !== 8}
				class:c3={colOf(i) % 3 === 2 && colOf(i) !== 8}
				onclick={() => selectCell(i)}
				aria-label={`row ${rowOf(i) + 1} column ${colOf(i) + 1}${d ? `, ${d}` : ', empty'}`}
			>
				{#if d}{#key d}<span class="dg">{d}</span>{/key}{/if}
			</button>
		{/each}
	</div>

	<div class="pad">
		{#each [1, 2, 3, 4, 5, 6, 7, 8, 9] as d}
			<button
				type="button"
				class="key"
				class:spent={remaining[d] <= 0}
				style="--left:{Math.max(0, remaining[d])}"
				disabled={locked || selected == null}
				onclick={() => enter(d)}
			>
				{d}<i class="pips" aria-hidden="true"></i>
			</button>
		{/each}
	</div>
</div>


<style>
	.sudoku {
		display: flex;
		flex-direction: column;
		gap: 12px;
		align-items: center;
		/* fill the host column so the board's width:100% has a definite basis —
		   without this, a centred flex host shrinks us to content and the board
		   never reaches --board-cap */
		width: 100%;

		/* Board palette. Every one of these falls back to the app's own token, so
		   the default theme ("classic") is the absence of an override and still
		   follows light/dark. A picked theme sets the same names inline on this
		   element — see sudokuthemes.svelte.js. */
		--sk-surface: var(--surface);
		--sk-given: var(--text);
		--sk-entry: var(--accent);
		--sk-accent: var(--accent);
		--sk-line: var(--border);
		--sk-key-bg: var(--surface-2);
		--sk-key-fg: var(--text);
		--sk-key-line: var(--border);
		/* the 3x3 seam: the thin line pulled toward the digit colour, so it reads
		   on both dark and light themes */
		--sk-seam: color-mix(in srgb, var(--sk-line) 62%, var(--sk-given));
	}

	/* ---- top bar: progress · mistakes · theme ---- */
	.hud {
		display: flex;
		gap: 8px;
		align-items: center;
		width: 100%;
		max-width: var(--board-cap, 520px);
	}
	.stat {
		display: inline-flex;
		justify-content: center;
		gap: 5px;
		min-height: 40px;
		box-sizing: border-box;
		padding: 0 14px;
		align-items: center;
		border-radius: 999px;
		background: linear-gradient(180deg, color-mix(in srgb, var(--surface-2) 100%, #fff 4%), var(--surface));
		box-shadow:
			inset 0 1px 0 rgba(255, 255, 255, 0.06),
			var(--shadow-sm);
		color: var(--text-dim);
		font-variant-numeric: tabular-nums;
		font-size: 0.9rem;
	}
	.stat--progress {
		flex: 1;
		justify-content: flex-start;
		/* the pill doubles as the progress bar */
		background:
			linear-gradient(90deg,
				color-mix(in srgb, var(--accent) 38%, transparent) var(--pct, 0%),
				transparent var(--pct, 0%)),
			linear-gradient(180deg, var(--surface-2), var(--surface));
		transition: background 0.3s;
	}
	.stat strong {
		color: var(--text);
		font-family: var(--font-display);
		font-size: 1.05rem;
	}
	.stat small {
		color: var(--text-faint);
	}
	.stat--bad strong {
		color: var(--red);
	}
	.stat--frozen {
		color: #fff;
		background: linear-gradient(180deg, #6ec8ff, #3b82f6);
		font-weight: 700;
		animation: frost-in 0.25s ease-out;
	}
	@keyframes frost-in {
		from { transform: scale(0.7); opacity: 0; }
	}

	/* theme picker — folded into a popover so it costs the HUD one chip */
	.theme-menu {
		position: relative;
	}
	.theme-menu > summary {
		list-style: none;
		cursor: pointer;
		display: grid;
		place-items: center;
		width: 44px;
		height: 44px;
		min-height: 0;
		padding: 0;
		font-size: 1.1rem;
		transition: transform 0.12s;
	}
	.theme-menu > summary:active {
		transform: scale(0.92);
	}
	.theme-menu > summary::-webkit-details-marker {
		display: none;
	}
	.menu-pop {
		position: absolute;
		right: 0;
		top: calc(100% + 8px);
		z-index: 20;
		display: flex;
		flex-direction: column;
		gap: 10px;
		padding: 14px;
		box-shadow: var(--shadow-lg);
		animation: kid-pop 0.2s ease-out;
	}
	.menu-label {
		font-size: 0.8rem;
		color: var(--text-dim);
		white-space: nowrap;
	}
	.swatches {
		display: flex;
		gap: 8px;
	}
	.swatch {
		all: unset;
		width: 40px;
		height: 40px;
		border-radius: 50%;
		border: 2px solid var(--border);
		cursor: pointer;
		box-shadow: inset 0 -4px 0 rgba(0, 0, 0, 0.18), var(--shadow-sm);
		transition: transform 0.12s;
	}
	.swatch:active {
		transform: scale(0.9);
	}
	.swatch.on {
		border-color: var(--accent);
		outline: 3px solid color-mix(in srgb, var(--accent) 45%, transparent);
	}

	/* ---- rival rows — the race ticker. Hidden entirely in solo (empty array). ---- */
	.rivals {
		list-style: none;
		margin: 0;
		padding: 6px 12px;
		box-sizing: border-box;
		width: 100%;
		max-width: var(--board-cap, 520px);
		display: flex;
		flex-direction: column;
		border-radius: var(--radius-sm);
		background: var(--surface);
		box-shadow: var(--shadow-sm);
	}
	.rivals li {
		display: flex;
		align-items: center;
		gap: 10px;
		min-height: 40px;
		font-size: 0.88rem;
		color: var(--text-dim);
	}
	.rivals li + li {
		border-top: 1px solid var(--border);
	}
	.ravatar {
		flex: 0 0 28px;
		height: 28px;
		border-radius: 50%;
		display: grid;
		place-items: center;
		font-family: var(--font-display);
		font-weight: 700;
		text-transform: uppercase;
		color: #fff;
		background: linear-gradient(145deg, var(--accent), color-mix(in srgb, var(--accent) 55%, #6d28d9));
		box-shadow: inset 0 -3px 0 rgba(0, 0, 0, 0.2);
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
		box-shadow: inset 0 1px 2px rgba(0, 0, 0, 0.35);
		overflow: hidden;
	}
	.bar i {
		display: block;
		height: 100%;
		border-radius: inherit;
		background: linear-gradient(90deg, var(--accent), var(--gold));
		transition: width 0.3s ease;
	}
	.rivals li.done .bar i {
		background: var(--green, #22c55e);
	}
	/* out of the race — the bar stops meaning "how close", so it greys out */
	.rivals li.out {
		opacity: 0.55;
	}
	.rivals li.out .bar i {
		background: var(--text-dim);
	}
	.rmiss {
		flex: 0 0 2.2em;
		text-align: right;
		font-variant-numeric: tabular-nums;
		opacity: 0.7;
	}
	.rmiss.some {
		color: var(--red);
		opacity: 1;
	}
	.rpct {
		flex: 0 0 2.5em;
		text-align: right;
		font-variant-numeric: tabular-nums;
		font-weight: 700;
		color: var(--text);
	}

	/* ---- the grid ---- */
	.grid {
		display: grid;
		grid-template-columns: repeat(9, 1fr);
		aspect-ratio: 1;
		width: 100%;
		max-width: var(--board-cap, 520px);
		box-sizing: border-box;
		background: var(--sk-surface);
		border: 3px solid var(--sk-seam);
		border-radius: 18px;
		overflow: hidden;
		box-shadow:
			0 0 0 1px color-mix(in srgb, var(--sk-line) 60%, transparent),
			0 18px 40px -12px rgba(0, 0, 0, 0.55),
			var(--shadow-lg);
		/* digits size against the BOARD, not the viewport, so the same component
		   reads correctly at the room's smaller --board-cap and full width solo */
		container-type: inline-size;
		transition: opacity 0.2s, filter 0.2s;
	}
	.grid.locked {
		opacity: 0.8;
		filter: saturate(0.7);
	}

	.cell {
		all: unset;
		box-sizing: border-box;
		display: grid;
		place-items: center;
		background: var(--sk-surface);
		color: var(--sk-entry);
		font-family: var(--font-display);
		font-weight: 600;
		font-size: clamp(0.8rem, 6cqw, 1.9rem);
		line-height: 1;
		cursor: pointer;
		aspect-ratio: 1;
		font-variant-numeric: tabular-nums;
		border-right: 1px solid var(--sk-line);
		border-bottom: 1px solid var(--sk-line);
		transition: background-color 0.15s;
		-webkit-tap-highlight-color: transparent;
	}
	/* the 3x3 box seams — a heavier cut on every third row/column; the outer
	   edge belongs to the frame, so the last row/column draw none */
	.cell.c3 {
		border-right: 3px solid var(--sk-seam);
	}
	.cell.r3 {
		border-bottom: 3px solid var(--sk-seam);
	}
	.cell:nth-child(9n) {
		border-right: 0;
	}
	.cell:nth-child(n + 73) {
		border-bottom: 0;
	}
	.cell.given {
		color: var(--sk-given);
		font-weight: 700;
		cursor: default;
	}
	.cell.peer {
		background: color-mix(in srgb, var(--sk-accent) 9%, var(--sk-surface));
	}
	.cell.same {
		background: color-mix(in srgb, var(--sk-accent) 26%, var(--sk-surface));
		color: color-mix(in srgb, var(--sk-accent) 70%, var(--sk-given));
	}
	.cell.sel {
		background: color-mix(in srgb, var(--sk-accent) 38%, var(--sk-surface));
		box-shadow:
			inset 0 0 0 2px var(--sk-accent),
			inset 0 0 14px color-mix(in srgb, var(--sk-accent) 45%, transparent);
	}
	.cell.wrong {
		background: color-mix(in srgb, var(--red) 32%, var(--sk-surface));
		color: var(--red);
		animation: shake 0.3s;
	}
	.dg {
		display: block;
		animation: cell-pop 0.22s ease-out;
	}
	@keyframes cell-pop {
		from { transform: scale(0.4); opacity: 0; }
		70% { transform: scale(1.12); }
	}
	@keyframes shake {
		25% { transform: translateX(-3px); }
		75% { transform: translateX(3px); }
	}

	/* ---- keypad ----
	   Five across, so the nine keys take two rows and each one is roughly twice
	   the width it had at repeat(9). The ninth key lands in row 2 column 4 and
	   leaves column 5 empty — deliberate: stretching or centring the short row
	   would move every key's position between the two rows. The key height is
	   part of the solo page's --board-cap subtrahend: grow it and that has to
	   grow too (sudoku-layout.spec.js). */
	.pad {
		display: grid;
		grid-template-columns: repeat(5, 1fr);
		gap: 8px;
		width: 100%;
		max-width: var(--board-cap, 520px);
		margin-top: 2px;
	}
	.key {
		all: unset;
		position: relative;
		box-sizing: border-box;
		display: grid;
		place-items: center;
		height: clamp(52px, 7.6svh, 66px);
		border-radius: 16px;
		background:
			linear-gradient(180deg, rgba(255, 255, 255, 0.14), rgba(255, 255, 255, 0) 55%),
			var(--sk-key-bg);
		border: 1px solid var(--sk-key-line);
		box-shadow:
			inset 0 -5px 0 rgba(0, 0, 0, 0.22),
			inset 0 1px 0 rgba(255, 255, 255, 0.12),
			var(--shadow-sm);
		color: var(--sk-key-fg);
		font-family: var(--font-display);
		font-weight: 700;
		font-size: 1.6rem;
		line-height: 1;
		padding-bottom: 6px;
		cursor: pointer;
		font-variant-numeric: tabular-nums;
		transition: transform 0.08s, box-shadow 0.08s, opacity 0.2s;
		-webkit-tap-highlight-color: transparent;
	}
	.key:not(:disabled):active {
		transform: translateY(2px) scale(0.96);
		box-shadow:
			inset 0 -2px 0 rgba(0, 0, 0, 0.22),
			inset 0 1px 0 rgba(255, 255, 255, 0.12);
	}
	.key:focus-visible {
		outline: 3px solid var(--sk-accent);
		outline-offset: 2px;
	}
	/* how many of this digit are still to place — a bar, not a number, so the
	   key's text stays exactly its digit */
	.pips {
		position: absolute;
		left: 22%;
		right: 22%;
		bottom: 9px;
		height: 4px;
		border-radius: 999px;
		background: rgba(0, 0, 0, 0.25);
		overflow: hidden;
	}
	.pips::after {
		content: '';
		display: block;
		height: 100%;
		width: calc(var(--left, 9) / 9 * 100%);
		border-radius: inherit;
		background: color-mix(in srgb, var(--sk-key-fg) 75%, transparent);
		transition: width 0.3s ease;
	}
	.key:disabled {
		opacity: 0.45;
		cursor: default;
	}
	/* all nine placed — dimmed, never removed, so the pad can't reflow mid-game */
	.key.spent {
		opacity: 0.3;
		box-shadow: inset 0 -2px 0 rgba(0, 0, 0, 0.2);
	}

	/* phones: the board is width-bound, so the spare height goes to bigger keys */
	@media (max-width: 760px) {
		.key {
			height: clamp(56px, 8.8svh, 78px);
			font-size: 1.85rem;
		}
	}

	@media (prefers-reduced-motion: reduce) {
		.cell.wrong,
		.dg,
		.stat--frozen,
		.menu-pop {
			animation: none;
		}
		.key,
		.cell,
		.swatch,
		.theme-menu > summary {
			transition: none;
		}
	}
</style>
