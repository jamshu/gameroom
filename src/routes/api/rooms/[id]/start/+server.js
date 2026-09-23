import { json } from '@sveltejs/kit';
import { requireHost, appendEvent, parseState, writeState, pushRoster, jsonError, httpError } from '$lib/server/room.js';
import { initGame, stateView } from '$lib/server/gamelogic.js';
import { MODES as SUDOKU_MODES } from '$lib/shared/sudoku.js';

export const prerender = false;

/** Host starts the game with the accepted players. */
export async function POST({ params, request, cookies }) {
	try {
		const { uid, room, members } = await requireHost(cookies, params.id);
		if (room.x_studio_status !== 'lobby') throw httpError(409, 'Game already started');
		/* Optional: callers that predate the sudoku mode send no body at all, and
		   `request.json()` throws on an empty one — so a missing body has to read as
		   "no settings", not as a failed start. */
		const body = await request.json().catch(() => ({}));

		const playerUids = members
			.filter((m) => m.x_studio_status === 'accepted' && m.x_studio_role === 'player')
			.map((m) => m.x_studio_user_id?.[0]);

		const state = parseState(room) || { v: 0, voice: [], game: null };
		// chess colour swap: initGame makes playerUids[0] white, so put last
		// round's black player first. Consume the flag so it applies once.
		if (room.x_studio_game_type === 'chess' && state.nextWhiteUid && playerUids.includes(state.nextWhiteUid)) {
			playerUids.sort((a, b) => (a === state.nextWhiteUid ? -1 : b === state.nextWhiteUid ? 1 : 0));
		}
		delete state.nextWhiteUid;
		/* The sudoku win condition comes from the host's lobby pick and is NOT
		   persisted anywhere: it needs no Odoo column, and stateView is a strict
		   allowlist that would never carry it back to the lobby to re-seed the
		   control. Deliberately re-chosen per game rather than remembered badly —
		   "play again" returns to the lobby, so the host always sees the picker
		   before a start. Unrecognised values fall back to the original race. */
		const sudokuMode = body?.sudokuMode === SUDOKU_MODES.FEWEST ? SUDOKU_MODES.FEWEST : SUDOKU_MODES.SPEED;
		state.game = initGame(room.x_studio_game_type, playerUids, room, { sudokuMode });
		await writeState(params.id, state, { x_studio_status: 'playing' });
		await appendEvent(params.id, 'system', { kind: 'game-started', players: playerUids }, uid);
		// the pushed state carries the game, but `lobby → playing` lives on the room
		// row and gates what every client renders around the board
		room.x_studio_status = 'playing';
		await pushRoster(params.id, room, members);
		return json({ ok: true, state: stateView(state, uid) });
	} catch (e) {
		const { body, status } = jsonError(e);
		return json(body, { status });
	}
}
