import { test, expect } from '@playwright/test';

/**
 * Fullscreen video call on a phone: the controls auto-hide, and ANY touch must
 * bring them back — otherwise there is no way out of fullscreen. Taps go through
 * the touchscreen (pointerdown), since iOS fires no click on a bare div/video.
 */
test.use({
	viewport: { width: 390, height: 844 },
	hasTouch: true,
	isMobile: true,
	permissions: ['camera', 'microphone'],
	launchOptions: { args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] }
});

const MEMBERS = [[100, 'Sam'], [101, 'Bee']].map(([uid, name], i) => ({
	id: i + 1, uid, name, status: 'accepted', role: 'player', score: 0, online: true
}));
const ROOM = { id: 1, name: 'Call', gameType: 'videocall', status: 'playing', hostUid: 100, hostName: 'Sam', maxPlayers: 6 };

test('hidden fullscreen controls come back on any tap, so you can always exit', async ({ page }) => {
	await page.route('**/api/**', (x) => {
		const u = x.request().url();
		if (u.includes('/api/auth/me')) return x.fulfill({ json: { user: { uid: 100, name: 'Sam' } } });
		if (u.includes('/api/turn')) return x.fulfill({ json: { iceServers: [] } });
		if (/\/api\/rooms\/\d+$/.test(u)) return x.fulfill({ json: { room: ROOM, members: MEMBERS, me: { status: 'accepted', role: 'player' } } });
		if (u.includes('/poll')) {
			return x.fulfill({ json: { ok: true, cursor: 0, events: [], room: ROOM, members: MEMBERS, state: { v: 1, voice: [100, 101], game: { type: 'videocall' } } } });
		}
		return x.fulfill({ json: { ok: true } });
	});
	await page.goto('/room/1');
	await page.getByRole('button', { name: 'Fullscreen' }).click();

	const stage = page.locator('.vc-stage--fs');
	await expect(stage).not.toHaveClass(/vc-stage--hide/);
	await expect(stage).toHaveClass(/vc-stage--hide/, { timeout: 7000 }); // idle → tucked away

	// tapping your own preview (a button) must still wake them
	const pip = await page.locator('.tile--pip').boundingBox();
	await page.touchscreen.tap(pip.x + pip.width / 2, pip.y + pip.height / 2);
	await expect(stage).not.toHaveClass(/vc-stage--hide/);

	await page.getByRole('button', { name: 'Exit' }).tap();
	await expect(page.locator('.vc-stage--fs')).toHaveCount(0);
});
