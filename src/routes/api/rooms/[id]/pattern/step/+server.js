import { kidsMove } from '$lib/server/kids-route.js';
import { raceReport } from '$lib/shared/kids.js';

export const prerender = false;
export const POST = kidsMove('pattern', 'Pattern Repeat', (game, uid, body) =>
	raceReport(game, uid, Number(body.level), !!body.out)
);
