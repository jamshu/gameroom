import { kidsMove } from '$lib/server/kids-route.js';
import { memoryFlip } from '$lib/shared/kids.js';

export const prerender = false;
export const POST = kidsMove('memory', 'Memory Match', (game, uid, body) => memoryFlip(game, uid, Number(body.id)));
