import { kidsMove } from '$lib/server/kids-route.js';
import { tttPlay } from '$lib/shared/kids.js';

export const prerender = false;
export const POST = kidsMove('tictactoe', 'Tic-Tac-Toe', (game, uid, body) => tttPlay(game, uid, Number(body.cell)));
