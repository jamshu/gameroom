import { json } from '@sveltejs/kit';
import { requireMember, parseState, writeState, jsonError, httpError } from '$lib/server/room.js';
import { stateView, applySudokuGiveUp } from '$lib/server/gamelogic.js';
import { isDoRoom } from '$lib/server/doflag.js';
import { doOp, isEvacuated } from '$lib/server/dostub.js';
import { settleSudoku as settle } from '../settle.js';

export const prerender = false;

/**
 * Concede the caller's own grid.
 *
 * Same two-path shape as sudoku/fill — the Durable Object applies it inside the
 * object, the Odoo seam is the evacuated fallback — because it is the same kind
 * of write: it touches only `boards[uid]` and can end the game.
 *
 * This exists because fewest-mistakes mode has no other way to stop. A player
 * who finishes first does not end the race there, so one player who walks away
 * would otherwise leave the room with nobody able to close it, and there is no
 * alarm on this game by design.
 */
export async function POST({ params, cookies }) {
	try {
		const { uid, room, members } = await requireMember(cookies, params.id);

		if (isDoRoom(params.id)) {
			const res = await doOp(params.id, { op: 'sudokuGiveUp', uid });
			if (res?.ok) {
				if (res.ended) await settle(params.id, res.state, members, room, uid);
				return json({ ok: true, state: stateView(res.state, uid) });
			}
			if (!isEvacuated(res)) {
				throw httpError(res?.status || 503, res?.error || 'The room is busy — try again', res?.code);
			}
			// evacuated — fall through to the Odoo path, which is authoritative again
		}

		const state = parseState(room);
		const game = state?.game;
		if (!game || game.type !== 'sudoku') throw httpError(409, 'No sudoku game in progress');

		const res = applySudokuGiveUp(game, uid);
		if (!res.ok) throw httpError(res.status || 400, res.error, res.code);

		// guardVersion for the same reason fill uses it: several players are writing
		// at once on this path and there is no tiebreak to fall back on.
		await writeState(params.id, state, {}, { guardVersion: true });
		if (res.ended) await settle(params.id, state, members, room, uid);

		return json({ ok: true, state: stateView(state, uid) });
	} catch (e) {
		const { body, status } = jsonError(e);
		return json(body, { status });
	}
}
