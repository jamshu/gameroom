// One POST handler shape for the kid room games (tictactoe/play, memory/flip):
// both are turn-based single-writer moves that may end the round. Same steps as
// the blackjack routes, written once.
import { json } from '@sveltejs/kit';
import { requireMember, parseState, writeState, appendEvent, finishRoom, jsonError, httpError } from '$lib/server/room.js';
import { stateView, winnerUids, kidsScores } from '$lib/server/gamelogic.js';

/** `apply(game, uid, body)` mutates the game or throws httpError. */
export function kidsMove(type, label, apply) {
	return async ({ params, cookies, request }) => {
		try {
			const { uid, room, members } = await requireMember(cookies, params.id);
			const body = await request.json().catch(() => ({}));
			const state = parseState(room);
			const game = state?.game;
			if (!game || game.type !== type) throw httpError(409, `No ${label} game in progress`);

			apply(game, uid, body);

			await writeState(params.id, state);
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
