import { kidsMove } from '$lib/server/kids-route.js';
import { patternReport } from '$lib/shared/kids.js';

export const prerender = false;
export const POST = kidsMove('pattern', 'Pattern Repeat', (game, uid, body) =>
	patternReport(game, uid, Number(body.level), !!body.out)
);
