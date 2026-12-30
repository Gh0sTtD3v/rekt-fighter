// A bout for people who are only watching.
//
// Spectators have no seat at the table, so its channel never reaches them.
// What the room does show everyone is one short line of text a table, about
// four times a second (docs/games/matchmaking.md, "Showing a board to
// spectators"): far too little for positions at sixty a second. But the rules
// decide everything from what the two sides hold. So a line is where the bout
// stood, and what both held in the third of a second after it; the
// spectator's browser plays that out, a moment behind. Every line starts from
// scratch: one that is lost costs a jump, nothing more.
import {
    CHAINS,
    STEP,
    active,
    readSnapshot,
    snapshot,
    stepBout,
} from "./round.js";

/** Steps in a line: three lines a second, under the room's limit of four. */
export const SPAN = 20;
/** The most characters the room takes. */
export const LINE = 256;
/** Changes when a line no longer means the same. */
const VERSION = "1";

const BASE = 95;
/** A whole number as `size` printable characters. */
function put(value, size) {
    let left = Math.max(0, Math.min(BASE ** size - 1, Math.round(value) || 0)),
        out = "";
    for (let i = 0; i < size; i++) {
        out = String.fromCharCode(32 + (left % BASE)) + out;
        left = Math.floor(left / BASE);
    }
    return out;
}
/** Reads them back, in order; `ok` turns false when the text runs out. */
function reader(text) {
    let at = 0;
    return {
        ok: true,
        num(size) {
            let value = 0;
            for (let i = 0; i < size; i++) {
                const code = text.charCodeAt(at++) - 32;
                if (!(code >= 0 && code < BASE)) this.ok = false;
                value = value * BASE + code;
            }
            return this.ok ? value : 0;
        },
        text(size) {
            const part = text.slice(at, (at += size));
            if (part.length !== size) this.ok = false;
            return part;
        },
    };
}

// The numbers of a snapshot, by their place in it: [index, characters, added].
const HEAD = [[1, 1, 0], [4, 1, 0], [5, 2, 0], [6, 1, 0], [7, 3, 0], [8, 3, 0], [9, 3, 0], [10, 1, 0], [11, 1, 1], [12, 1, 1], [20, 3, 0]];
// The same for a fighter: x, y, vx, vy, facing, hp ... down to its bell.
const BODY = [[0, 1, 0], [1, 2, 700], [2, 2, 0], [3, 2, 2000], [4, 2, 3000], [5, 1, 1], [6, 2, 0], [7, 2, 0], [8, 1, 0], [9, 2, 0], [10, 2, 0], [11, 2, 0], [12, 1, 0], [13, 1, 0], [14, 1, 0]];
const SHOT = [[0, 1, 0], [1, 1, 0], [2, 2, 900], [3, 1, 1], [4, 2, 0]];
const write = (layout, from) =>
    layout.map(([at, size, add]) => put(from[at] + add, size)).join("");
const read = (layout, from, into) => {
    for (const [at, size, add] of layout) into[at] = from.num(size) - add;
    return into;
};
const ID = /^[\w-]{1,28}$/;

/** Where the bout stands. `who(id)` is a player's session in the room. */
function writeStart(bout, who) {
    const all = snapshot(bout);
    const up = [0, 1].map((side) => active(bout, side));
    const names = up.map((id) => String(who(id) ?? ""));
    return (
        VERSION +
        write(HEAD, all) +
        put(all[13][0], 1) +
        put(all[13][1], 1) +
        put(up.reduce((bits, id, i) => bits + (bout.off.includes(id) ? 1 << i : 0), 0), 1) +
        names.map((id) => (ID.test(id) ? put(id.length, 1) + id : put(0, 1))).join("") +
        bout.f
            .map(
                (f, i) =>
                    write(BODY, all[18][i]) +
                    put(CHAINS.indexOf(f.chain), 1) +
                    put(f.buf, 2) +
                    put(f.bufT, 1)
            )
            .join("") +
        put(all[19].length, 1) +
        all[19].map((shot) => write(SHOT, shot)).join("")
    );
}

/** `held` is what both sides held, step by step, from that start. */
function writeLine(start, held) {
    const before = [0, 0];
    let line = start + put(held.length, 1),
        since = 0;
    held.forEach((masks, step) => {
        for (const side of [0, 1]) {
            if (masks[side] === before[side]) continue;
            before[side] = masks[side];
            // No room for more: the rest of this line is a guess.
            if (line.length + 3 > LINE) return;
            line += put(step - since, 1) + put(masks[side] + side * 256, 2);
            since = step;
        }
    });
    return line;
}

/**
 * A line back into `{ bout, held }`, or null for anything that is not one.
 * It is input from someone else's browser: `readSnapshot` clamps it all.
 */
export function readLine(value, table = "0") {
    if (typeof value !== "string" || value.length > LINE || value[0] !== VERSION)
        return null;
    const from = reader(value.slice(1));
    const all = read(HEAD, from, []);
    const wins = [from.num(1), from.num(1)],
        away = from.num(1);
    const teams = ["red-corner", "blue-corner"].map((none) => {
        const size = from.num(1);
        const id = size ? from.text(size) : "";
        return [ID.test(id) ? id : none];
    });
    if (teams[0][0] === teams[1][0]) return null;
    const spare = [];
    const fighters = [0, 1].map(() => {
        const f = read(BODY, from, []);
        f[15] = CHAINS[from.num(1)] ?? "";
        spare.push({ buf: from.num(2) & 255, bufT: Math.min(8, from.num(1)) });
        return f;
    });
    const shots = Array.from({ length: Math.min(2, from.num(1)) }, () => read(SHOT, from, []));
    const steps = Math.min(SPAN, from.num(1));
    if (!from.ok) return null;
    Object.assign(all, {
        0: `watch-${table}`,
        2: 0,
        3: 0,
        13: wins,
        14: [0, 0],
        15: teams,
        16: [fighters[0][0], fighters[1][0]],
        17: [0, 1].filter((i) => away & (1 << i)),
        18: fighters,
        19: shots,
        21: [],
    });
    const bout = readSnapshot(all);
    if (!bout) return null;
    bout.f.forEach((f, i) => Object.assign(f, spare[i]));
    // Every change, back into what was held at each step.
    const changes = [];
    let step = 0;
    for (let left = Math.floor((value.length - 1) / 3); left > 0; left--) {
        const wait = from.num(1),
            what = from.num(2);
        if (!from.ok) break;
        step += wait;
        changes.push([step, what >> 8 ? 1 : 0, what & 255]);
    }
    const held = [],
        now = [0, 0];
    for (let i = 0; i < steps; i++) {
        for (const [at, side, mask] of changes) if (at === i) now[side] = mask;
        held.push([...now]);
    }
    return { bout, held };
}

/**
 * The end that is watched. The browser that runs the bout calls `step` before
 * every step, and `over` when it has ended; `publish(line)` shows it.
 */
export function createRecorder({ publish, who }) {
    let start = "",
        held = [],
        next = -1,
        told = -1;
    function flush() {
        if (start) publish(writeLine(start, held));
        start = "";
        held = [];
    }
    return {
        step(bout, masks) {
            // Another bout, or one that somebody else ran for a while.
            if (start && bout.frame !== next) {
                start = "";
                held = [];
            }
            if (!start) start = writeStart(bout, who);
            held.push([...masks]);
            next = bout.frame + 1;
            if (held.length === SPAN) flush();
        },
        /**
         * Following a bout that another member runs: the place it is in now
         * and then, with both sides holding on to what they hold.
         */
        glance(bout) {
            if (bout.frame >= told && bout.frame < told + SPAN) return;
            told = bout.frame;
            const same = bout.f.map((f) => f.held);
            publish(writeLine(writeStart(bout, who), Array(SPAN).fill(same)));
        },
        /** The end itself is what counts now, not the steps up to it. */
        over(bout) {
            start = "";
            held = [];
            publish(writeLine(writeStart(bout, who), []));
        },
        reset() {
            start = "";
            held = [];
            next = told = -1;
        },
    };
}

/** Steps kept in hand, so that a late line does not stop the show. */
const IN_HAND = 34;
/** Further behind than this, the spectator is taken to the present. */
const TOO_FAR = 110;

/** The end that watches: lines go in, a bout that moves comes out. */
export function createReplay(table) {
    let bout = null,
        line = null,
        at = 0,
        rolling = false,
        waited = 0,
        spare = 0,
        closed = false,
        last = -1;
    const queue = [];
    const left = () =>
        (line ? line.held.length - at : 0) +
        queue.reduce((sum, { held }) => sum + held.length, 0);

    function turnTo(next) {
        line = next;
        at = 0;
        // What happened keeps its numbers, so nothing is told twice.
        const fx = bout?.fx ?? [],
            n = bout?.n ?? 0;
        bout = next.bout;
        bout.fx = fx;
        bout.n = Math.max(n, bout.n);
    }

    return {
        table,
        get bout() {
            return bout;
        },
        /** Nothing more is coming, and all there was has been shown. */
        get ended() {
            return closed && !queue.length && left() === 0;
        },
        push(value) {
            const next = readLine(value, table);
            if (!next) return false;
            closed = false;
            const { frame } = next.bout;
            if (frame <= last && next.bout.phase !== "over") return false;
            last = frame;
            queue.push(next);
            if (!bout) turnTo(queue.shift());
            return true;
        },
        /** The room shows nothing any more: play out what is left. */
        close() {
            closed = true;
        },
        update(seconds) {
            if (!bout) return;
            const over = queue.some((next) => next.bout.phase === "over");
            waited += seconds;
            if (!rolling) {
                // A little in hand first, unless this is all there will be.
                if (left() < IN_HAND && !closed && !over && waited < 1.5) return;
                rolling = true;
            }
            while (left() > TOO_FAR && queue.length > 1) turnTo(queue.shift());
            // A shade faster or slower, to stay as far behind as it means to.
            const pace = over || closed ? 1 : Math.max(0.85, Math.min(1.2, 1 + (left() - IN_HAND) / 150));
            spare = Math.min(spare + seconds * pace, 12 * STEP);
            while (spare >= STEP - 1e-6) {
                if (at >= line.held.length) {
                    if (!queue.length) {
                        rolling = false;
                        waited = spare = 0;
                        return;
                    }
                    turnTo(queue.shift());
                    if (bout.phase === "over") return;
                    continue;
                }
                spare -= STEP;
                stepBout(bout, line.held[at++]);
                // The end is the word of whoever ran it, never a guess.
                if (bout.phase === "over") {
                    at = line.held.length;
                    if (!queue.length) return;
                }
            }
        },
    };
}
