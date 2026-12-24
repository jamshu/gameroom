import { kidsMove } from '$lib/server/kids-route.js';
import { colorsortStep } from '$lib/shared/kids.js';

export const prerender = false;
export const POST = kidsMove('colorsort', 'Color Sort', (game, uid, body) => colorsortStep(game, uid, Number(body.n)));
