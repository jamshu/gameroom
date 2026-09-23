import { finishRoom, appendEvent } from '$lib/server/room.js';
import { sudokuScores, winnerUids } from '$lib/server/gamelogic.js';

/**
 * Credit the win and announce it, once a sudoku game has actually ended.
 *
 * Shared by `fill` and `giveup` so the two cannot drift: both can be the call
 * that ends the game, and in fewest-mistakes mode either one can be the last
 * thing that happens in a room.
 *
 * `game.result` may legitimately be null — every player conceded without
 * finishing. finishRoom guards its wins tally on a non-empty winners list, so
 * that path finishes the room and credits nobody, which is the right outcome
 * rather than an error.
 */
export async function settleSudoku(roomId, state, members, room, uid) {
	const game = state?.game;
	if (!game) return;
	await finishRoom(roomId, members, sudokuScores(game), room, {
		state,
		winners: winnerUids(game)
	});
	// `solved` is no longer always true: a fewest-mistakes game can end with the
	// last player conceding, and a game everybody quit has no winner at all.
	const reason = game.result ? 'solved' : 'gave-up';
	await appendEvent(
		roomId,
		'system',
		{
			kind: 'game-over',
			result: game.result,
			by: reason,
			endReason: reason,
			winnerUid: game.result ?? null
		},
		uid
	);
}
