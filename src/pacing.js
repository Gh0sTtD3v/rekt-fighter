// Which screen refreshes to draw at. A strong graphics card draws at every
// one. A card that has to work for it, on a screen that refreshes 240 times a
// second, never gets to rest: its queue fills up and frames arrive in lumps.
// Given a steady 60 or so instead, the same card is smooth with more effects.

/** Fewer than this a second is never asked for. */
const LEAST = 58;

export function createPacer() {
    const gaps = [];
    let seen = 0,
        drawn = 0,
        gap = 1000 / 60;
    return {
        /** At `now` (ms), the time of a refresh: is this one to draw at? */
        due(now, rest) {
            if (seen && now > seen) gaps.push(now - seen);
            seen = now;
            if (gaps.length >= 40) {
                // The shorter ones: a late frame says nothing about the screen.
                gap = gaps.sort((a, b) => a - b)[10];
                gaps.length = 0;
            }
            // Every second, third, fourth: a rate that does not divide the
            // screen's would stutter.
            const every = rest ? Math.max(1, Math.floor(1000 / gap / LEAST)) : 1;
            if (every > 1 && now - drawn < (every - 0.5) * gap) return false;
            drawn = now;
            return true;
        },
    };
}
