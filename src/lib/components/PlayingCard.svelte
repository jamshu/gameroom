<script>
	// One playing card, CSS-only. Shared by every card game's board AND their solo
	// pages — the app has no card art, so this is the whole deck's look. A face-down
	// card is a rival's card or the stock; `selectable` + `onclick` make it a button.
	import { rankLabel, suitGlyph, isRed } from '$lib/shared/cards.js';

	let {
		card = null, // { r, s } or null when faceDown
		faceDown = false,
		selectable = false,
		disabled = false,
		small = false,
		onclick = null
	} = $props();

	const red = $derived(!faceDown && card && isRed(card.s));
</script>

<button
	type="button"
	class="card"
	class:down={faceDown}
	class:red
	class:small
	class:selectable
	disabled={disabled || !selectable}
	onclick={() => selectable && onclick?.(card)}
	aria-label={faceDown ? 'face-down card' : `${rankLabel(card?.r)} of ${suitGlyph(card?.s)}`}
>
	{#if !faceDown && card}
		<span class="corner tl">{rankLabel(card.r)}{suitGlyph(card.s)}</span>
		<span class="pip">{suitGlyph(card.s)}</span>
		<span class="corner br">{rankLabel(card.r)}{suitGlyph(card.s)}</span>
	{/if}
</button>

<style>
	.card {
		position: relative;
		width: 76px;
		height: 108px;
		border-radius: 10px;
		border: 1px solid rgba(0, 0, 0, 0.12);
		background:
			linear-gradient(160deg, rgba(255, 255, 255, 0.9), rgba(255, 255, 255, 0) 45%),
			linear-gradient(180deg, #ffffff, #f3efe7);
		color: #1a1a24;
		padding: 0;
		font-family: var(--font-display, inherit);
		box-shadow:
			inset 0 -3px 0 rgba(0, 0, 0, 0.07),
			0 1px 1px rgba(0, 0, 0, 0.25),
			0 8px 18px -4px rgba(0, 0, 0, 0.45);
		flex: 0 0 auto;
		cursor: default;
		animation: card-deal 0.38s cubic-bezier(0.2, 0.9, 0.3, 1.15) both;
		transition:
			transform 0.15s ease,
			box-shadow 0.15s ease;
	}
	.card.small {
		width: 58px;
		height: 82px;
		border-radius: 8px;
	}
	.card.red {
		color: #d0263c;
	}
	.card.selectable:not(:disabled) {
		cursor: pointer;
	}
	.card.selectable:not(:disabled):hover {
		transform: translateY(-6px);
		box-shadow:
			0 1px 1px rgba(0, 0, 0, 0.25),
			0 14px 24px -6px rgba(0, 0, 0, 0.5);
	}
	.card.selectable:not(:disabled):active {
		transform: translateY(-2px) scale(0.97);
	}
	.card:disabled {
		opacity: 1; /* a non-selectable card is just static, not greyed */
	}
	.card.selectable:disabled {
		opacity: 0.45; /* an illegal-to-play card IS greyed */
	}
	/* card back: white border, then a deep-red lattice with a gold medallion */
	.card.down {
		background: linear-gradient(180deg, #ffffff, #ece7dd);
		border-color: rgba(0, 0, 0, 0.18);
	}
	.card.down::before {
		content: '';
		position: absolute;
		inset: 5px;
		border-radius: 6px;
		background:
			radial-gradient(circle at 50% 50%, #ffcc33 0 7px, transparent 8px),
			radial-gradient(circle at 50% 50%, transparent 0 11px, rgba(255, 204, 51, 0.6) 12px 13px, transparent 14px),
			repeating-linear-gradient(45deg, rgba(255, 255, 255, 0.12) 0 2px, transparent 2px 9px),
			repeating-linear-gradient(-45deg, rgba(255, 255, 255, 0.12) 0 2px, transparent 2px 9px),
			linear-gradient(160deg, #c81e3c, #7d0e24);
		box-shadow: inset 0 0 0 1px rgba(0, 0, 0, 0.25);
	}
	.small.down::before {
		inset: 4px;
		border-radius: 5px;
	}
	.corner {
		position: absolute;
		display: flex;
		flex-direction: column;
		align-items: center;
		font-size: 18px;
		font-weight: 700;
		line-height: 1;
		letter-spacing: -0.03em;
	}
	.small .corner {
		font-size: 14px;
	}
	.tl {
		top: 6px;
		left: 6px;
	}
	.br {
		bottom: 6px;
		right: 6px;
		transform: rotate(180deg);
	}
	.pip {
		position: absolute;
		inset: 0;
		display: grid;
		place-items: center;
		font-size: 44px;
		filter: drop-shadow(0 2px 1px rgba(0, 0, 0, 0.15));
	}
	.small .pip {
		font-size: 32px;
	}
	@keyframes card-deal {
		from {
			opacity: 0;
			transform: translate(30px, -70px) rotate(-12deg) scale(0.85);
		}
	}
	@media (prefers-reduced-motion: reduce) {
		.card {
			animation: none;
			transition: none;
		}
	}
</style>
