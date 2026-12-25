import { kidsMove } from '$lib/server/kids-route.js';
import { raceReport } from '$lib/shared/kids.js';

export const prerender = false;
export const POST = kidsMove('stars', 'Star Catcher', (game, uid, body) =>
	raceReport(game, uid, Number(body.score), !!body.out)
);
