// One POST handler shape for the kid room games (tictactoe/play, memory/flip,
// colorsort/step, pattern/step). The move is applied INSIDE writeState's
// stillValid, i.e. to the freshest state at write time, not the copy read at
// the start of the request: the race games have several writers at once, and
// applying to a stale copy would drop another player's report. A write that
// still loses the race (409 conflict) is retried against a fresh read.
import { json } from '@sveltejs/kit';
import { requireMember, parseState, writeState, appendEvent, finishRoom, jsonError, httpError } from '$lib/server/room.js';
import { stateView, winnerUids, kidsScores } from '$lib/server/gamelogic.js';

/** `apply(game, uid, body)` mutates the game or throws httpError. */
export function kidsMove(type, label, apply) {
	return async ({ params, cookies, request }) => {
		try {
			const { uid, room, members } = await requireMember(cookies, params.id);
			const body = await request.json().catch(() => ({}));
			const state = parseState(room) || {};
			const stillValid = (fresh) => {
				const game = fresh?.game;
				if (!game || game.type !== type) throw httpError(409, `No ${label} game in progress`);
				apply(game, uid, body);
				Object.assign(state, fresh);
				return true;
			};
			for (let tries = 0; ; tries++) {
				try {
					await writeState(params.id, state, {}, { stillValid });
					break;
				} catch (e) {
					if (e?.code !== 'conflict' || tries >= 2) throw e;
				}
			}

			const game = state.game;
			await appendEvent(params.id, 'move', { kind: type, uid, v: state.v }, uid);
			if (game.result) {
				const winners = winnerUids(game);
				await finishRoom(params.id, members, kidsScores(game), room, { state, winners });
				await appendEvent(
					params.id,
					'system',
					{ kind: 'game-over', result: game.result, winnerUid: winners.length === 1 ? winners[0] : null },
					uid
				);
			}
			return json({ ok: true, state: stateView(state, uid) });
		} catch (e) {
			const { body, status } = jsonError(e);
			return json(body, { status });
		}
	};
}
