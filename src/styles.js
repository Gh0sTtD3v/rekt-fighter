// How each rival fights when the CPU is at the controls: plain data that
// `cpuMask` in src/round.js reads. How well they do it is the level's, not
// the style's: a style only says what a fighter likes.
//
// `far`, `mid` and `near` are what they do at that distance, as weights:
// in, out, wait, brace (crouch and block), shot, leap, fly (jump in with a
// kick), bait (step back, then a sweep), jab, kick, sweep, upper.
// `guard` and `rest` are times the usual share of blows seen coming and of
// standing about; `punish` how keenly an attack that missed is answered,
// with `counter`. `combos` are their favourites. `holds`: full hype is kept
// for the bell, unless the super would win it.

const PEPE = {
    name: "the all-rounder",
    guard: 1,
    rest: 1,
    punish: 0.4,
    counter: "jab",
    far: { in: 64, shot: 24, leap: 12 },
    mid: { in: 50, kick: 18, fly: 12, shot: 10, out: 10 },
    near: { jab: 36, kick: 26, sweep: 16, upper: 8, out: 14 },
    combos: [],
};

export const STYLES = {
    pepe: PEPE,
    // Waits, blocks, and makes you pay for whatever you missed with.
    diamond: {
        name: "the wall",
        guard: 1.35,
        rest: 1.15,
        punish: 1.5,
        counter: "kick",
        far: { in: 48, shot: 22, brace: 30 },
        mid: { in: 40, kick: 16, brace: 32, shot: 12 },
        near: { jab: 28, kick: 24, upper: 10, sweep: 6, brace: 32 },
        combos: ["Buy the dip", "Dump it"],
        holds: true,
    },
    // In and out, and always at your feet.
    rug: {
        name: "the trickster",
        guard: 1.2,
        rest: 0.7,
        punish: 0.7,
        counter: "sweep",
        far: { in: 58, shot: 24, leap: 18 },
        mid: { bait: 20, in: 38, sweep: 10, kick: 14, fly: 8, shot: 2, out: 8 },
        near: { jab: 48, sweep: 16, kick: 20, upper: 2, out: 14 },
        combos: ["Rug pull", "Flash crash"],
    },
    // Rockets from over there, then out of the sky.
    moon: {
        name: "the high flyer",
        guard: 0.9,
        rest: 0.8,
        punish: 0.4,
        counter: "jab",
        far: { shot: 48, in: 22, leap: 14, wait: 8, out: 8 },
        mid: { fly: 42, shot: 16, out: 18, kick: 14, in: 10 },
        near: { jab: 32, kick: 20, upper: 18, out: 30 },
        combos: ["Dead cat bounce", "Pump it"],
    },
    // Walks through it all and does not stop swinging.
    bear: {
        name: "the brawler",
        guard: 0.55,
        rest: 1.1,
        punish: 0.6,
        counter: "kick",
        far: { in: 86, shot: 8, leap: 6 },
        mid: { in: 72, kick: 16, fly: 8, shot: 4 },
        near: { kick: 34, jab: 42, sweep: 12, upper: 8, out: 4 },
        combos: ["Liquidated", "Short squeeze"],
    },
    you: PEPE,
};
