import { kidsMove } from '$lib/server/kids-route.js';
import { raceStep } from '$lib/shared/kids.js';

export const prerender = false;
export const POST = kidsMove('colorsort', 'Color Sort', (game, uid, body) => raceStep(game, uid, Number(body.n)));
