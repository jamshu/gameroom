import { test, expect } from '@playwright/test';

/**
 * The sudoku keypad has to stay on screen.
 *
 * The solo page bounds the board with `--board-cap: min(94vw, calc(100svh -
 * 280px), 860px)` and that subtrahend is mostly the keypad — two rows of tall
 * keys, ~134px. It is a hand-tuned constant with nothing else enforcing it, so
 * changing the key padding or font silently pushes the bottom row below the
 * fold on a short viewport and the game becomes unplayable there. Pinned at
 * 700px because that is where the svh term actually binds; at 1000px the width
 * or the 860px cap wins and the bug cannot reproduce.
 */
for (const height of [700, 1000]) {
	test(`the solo sudoku keypad stays in view at ${height}px`, async ({ page }) => {
		await page.setViewportSize({ width: 1280, height });
		await page.goto('/solo/sudoku');
		await expect(page.locator('.pad .key')).toHaveCount(9);

		const pad = await page.locator('.pad').boundingBox();
		const rows = await page.evaluate(
			() =>
				new Set(
					[...document.querySelectorAll('.pad .key')].map((k) =>
						Math.round(k.getBoundingClientRect().top)
					)
				).size
		);

		expect(rows, 'nine keys across five columns is two rows').toBe(2);
		expect(pad.y + pad.height, `the whole keypad must fit in ${height}px`).toBeLessThanOrEqual(height);
	});
}
