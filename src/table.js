// The table where fights between people are made (docs/games/matchmaking.md).
//
// Everyone at the game's link stands on one plaza. Whoever looks for a fight
// sits at the table that is gathering, or opens one; the room's server counts
// down and starts everybody at once. This wraps the runtime's matchmaker in
// the shape src/match.js reads: a roster, a channel, and who dropped. No page
// and no renderer here: the tests seat players in a room in memory.

/** Two get a duel, three to eight a relay. */
export const TABLE = { min: 2, max: 8, countdown: 15 };
/**
 * The rings: one fight in each at a time, so several can be on at once. (One
 * table with `parallel` would do that too, but the room shows spectators only
 * what is not parallel.)
 */
export const RINGS = ["ring-1", "ring-2", "ring-3"];
/** A start heard this long after it happened is somebody coming back. */
const LATE_MS = 2500;
/** A fight that has shown nothing new for this long has nobody left in it. */
const DARK_MS = 5000;
const NOBODY = { self: "", host: "", members: [] };

/** `makers` is the runtime's matchmaker for each of the rings. */
export function createTable(makers, { now = () => performance.now() } = {}) {
    const handlers = {};
    const fire = (type, event) =>
        [...(handlers[type] ?? [])].forEach((run) => run(event));
    // Who is in the bout. Kept after the table closes, so that the result
    // can still say who fought.
    let roster = NOBODY,
        table = "",
        playing = false;
    // The ring this visitor is at, or was last.
    let at = makers[0];
    // The rings that have already said no to this join.
    let tried = null;
    // What each ring shows to whoever watches.
    const shows = new Map();

    function read(state) {
        const before = state.table === table ? roster.members : [];
        roster = {
            self: state.self,
            host: state.host,
            members: state.members.map((m) => ({ ...m })),
        };
        for (const old of before) {
            if (old.id === roster.self) continue;
            const member = roster.members.find((m) => m.id === old.id);
            if (!member) fire("left", { member: { ...old, state: "left" } });
            else if (old.state === "here" && member.state === "away")
                fire("dropped", { member });
        }
    }

    /** The bout the table is playing, as everyone on it makes it. */
    const bout = (state, late) => ({
        id: `rf-${state.table}-${state.seed.toString(36)}`,
        seed: state.seed,
        late,
    });
    function seat(state) {
        read(state);
        table = state.table;
        playing = true;
    }

    /** The ring to sit down in: where somebody waits, or else a free one. */
    function pick() {
        const open = makers.filter(
            (maker) => !tried.has(maker) && maker.state.phase === "idle"
        );
        return (
            open.find(({ state: { waiting } }) => waiting && waiting.count < waiting.max) ??
            open.find(({ state: { waiting, busy } }) => !waiting && !busy)
        );
    }
    function sit() {
        const ring = pick();
        if (!ring) {
            tried = null;
            return fire("alone", { why: "full" });
        }
        tried.add(ring);
        at = ring;
        ring.join();
    }
    /** What a ring shows has changed, or gone. */
    function watch(maker, state) {
        const before = shows.get(maker),
            next = state.phase === "idle" ? state.display : undefined;
        if (before?.table === next?.table && before?.value === next?.value) return;
        if (next) shows.set(maker, { ...next, at: now(), dark: false });
        else shows.delete(maker);
        if (before && !before.dark && before.table !== next?.table)
            fire("dark", { table: before.table });
        if (next) fire("show", next);
    }
    /** The room keeps a dropped fighter's seat, and their last line, a while. */
    function dim() {
        for (const show of shows.values()) {
            if (show.dark || now() - show.at < DARK_MS) continue;
            show.dark = true;
            fire("dark", { table: show.table });
        }
    }

    const off = makers.flatMap((maker) => [
        maker.on("change", (state) => {
            watch(maker, state);
            if (maker === at && state.phase === "playing" && playing) read(state);
        }),
        maker.on("start", (state) => {
            at = maker;
            tried = null;
            // Somebody who came back to a bout everyone else has left.
            if (state.members.length < 2) {
                maker.leave();
                return fire("alone", { why: "alone" });
            }
            const back = state.table === table;
            seat(state);
            fire("start", bout(state, back || maker.elapsed() > LATE_MS));
        }),
        maker.on("data", ({ from, data }) => fire("match", { from, data })),
        maker.on("refused", ({ why }) => {
            // Somebody was quicker: there are other rings.
            if (tried && (why === "busy" || why === "full")) return sit();
            tried = null;
            fire("alone", { why });
        }),
        maker.on("end", ({ why, result }) => {
            if (maker !== at) return;
            tried = null;
            if (!playing) return fire("alone", { why });
            playing = false;
            if (why === "finished" && result) return fire("result", result);
            // Nobody can be reached any more: the CPU has their fighters.
            roster = {
                ...roster,
                host: roster.self,
                members: roster.members.map((m) =>
                    m.id === roster.self ? m : { ...m, state: "away" }
                ),
            };
            for (const member of roster.members)
                if (member.id !== roster.self) fire("dropped", { member });
        }),
    ]);

    // A page that was reloaded in the middle of a bout still has its seat.
    for (const maker of makers) {
        if (maker.state.phase !== "playing") continue;
        at = maker;
        seat(maker.state);
    }

    function leave() {
        playing = false;
        tried = null;
        at.leave();
    }

    return {
        get roster() {
            return roster;
        },
        get channel() {
            return at.channel;
        },
        on(type, handler) {
            (handlers[type] ??= []).push(handler);
            return () => {
                handlers[type] = handlers[type].filter((h) => h !== handler);
            };
        },
        /** Counting down with this visitor in. */
        get gathering() {
            return at.state.phase === "gathering";
        },
        /**
         * The bout this visitor already has a seat in when the game opens
         * (they reloaded the page), or null.
         */
        resume() {
            if (!playing || roster.members.length < 2) return null;
            return bout(at.state, true);
        },
        /**
         * What the plaza shows: `mine` when this visitor is in, `names` of
         * who is (the others, when it is mine), `count`, `seconds` left and
         * whether they may start it now. Null when nobody is looking.
         */
        look() {
            const { phase, members, self, isHost, min } = at.state;
            if (phase === "gathering")
                return {
                    mine: true,
                    names: members.filter((m) => m.id !== self).map((m) => m.name),
                    count: members.length,
                    seconds: at.secondsLeft(),
                    ready: isHost && members.length >= min,
                };
            const others = makers.filter((maker) => maker.state.waiting);
            const other =
                others.find(({ state: { waiting: w } }) => w.count < w.max) ?? others[0];
            if (phase !== "idle" || !other) return null;
            const { waiting } = other.state;
            return {
                mine: false,
                names: waiting.names,
                count: waiting.count,
                seconds: other.secondsLeft(),
                ready: waiting.count < waiting.max,
            };
        },
        /** Are all of these at the table, and may this visitor start it? */
        complete(ids) {
            const { phase, members, isHost } = at.state;
            return (
                phase === "gathering" &&
                isHost &&
                ids.length > 0 &&
                ids.every((id) => members.some((m) => m.id === id))
            );
        },
        join() {
            // The last table may not have closed yet.
            if (at.state.phase === "playing") leave();
            tried = new Set();
            sit();
        },
        leave,
        start: () => at.start(),
        /** The bout is over: the host closes the table with its score. */
        finish(result) {
            if (playing) at.end(result);
        },
        /** One line of the bout, for everyone who watches (feed.js). */
        show: (line) => playing && at.display(line),
        /** The fights that can be watched now: `[{ table, value }]`. */
        shows: () =>
            [...shows.values()]
                .filter((show) => !show.dark)
                .map(({ table: id, value }) => ({ table: id, value })),
        /** Against the CPU: nobody else is in it. */
        alone() {
            leave();
            roster = NOBODY;
        },
        /** Once a frame, whatever is on the screen. */
        update() {
            makers.forEach((maker) => maker.update());
            dim();
        },
        dispose() {
            off.forEach((stop) => stop());
        },
    };
}
