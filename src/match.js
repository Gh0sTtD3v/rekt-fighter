// Who runs a bout, and how the others follow it (docs/games/party.md).
//
// Alone, the visitor's own browser runs the bout. Between people one of them
// is the authority: it steps the bout and sends it whole as a small snapshot
// on the table's channel (src/table.js). The others send what they hold;
// everyone draws what the snapshots say. A fighter whose player dropped, hid
// their tab or has not taken their corner is played by the CPU until they are
// back, so nobody waits on anybody. When the authority goes, or is silent for
// three seconds, the next one carries the bout on from the last snapshot. No
// page and no renderer here: the tests play bouts through an in-memory room.
import { createRecorder } from "./feed.js";
import {
    KO,
    STEP,
    YOU,
    active,
    callRound,
    cpuMask,
    createBout,
    readSnapshot,
    sideOf,
    snapshot,
    stepBout,
} from "./round.js";

const SILENCE_MS = 3000;
/** How often a fighter the CPU still has is asked for again. */
const ASK_MS = 700;
const VERSUS = ["duel", "relay"];
/** The CPU that stands in for a member, and the one a check plays with. */
const STAND_IN_LEVEL = 3;
const AUTO_LEVEL = 5;
/** Steps a slow frame may catch up on, and a follower may run ahead. */
const CATCH_UP = 20;
const AHEAD = 10;

/**
 * `link` is the table (src/table.js: roster, channel, events) or a stand-in
 * with the same shape. `authorityOf(roster, ids)` is the runtime's
 * `matchAuthority`. `onEvent(event)` hears: joined, taken-over, lost, over.
 */
export function createMatch({
    link,
    authorityOf,
    self,
    now = () => performance.now(),
    newId = () =>
        `rf-${Math.random().toString(36).slice(2, 10)}${Date.now().toString(
            36
        )}`,
    onEvent = () => {},
}) {
    let bout = null,
        role = "",
        authority = "",
        heard = 0,
        heardFrame = 0,
        away = false,
        ended = false,
        spare = 0,
        mine = 0,
        sentMask = -1,
        sentAt = 0,
        askedAt = 0;
    // For the authority: who has taken their corner, and what they hold.
    const seated = new Set();
    // For people who only watch: whoever runs the bout shows it (feed.js).
    const recorder = createRecorder({
        publish: (line) => link.show?.(line),
        who: (id) => link.roster.members.find((m) => m.id === id)?.session,
    });
    const queues = new Map();
    const holding = new Map();
    const off = [];

    const inRoster = (id) => link.roster.members.some((m) => m.id === id);
    const here = (id) =>
        link.roster.members.some((m) => m.id === id && m.state === "here");
    const versus = () => !!bout && VERSUS.includes(bout.format);
    const running = () => !!bout && bout.phase !== "over";
    const send = (data, to) => link.channel.event(data, to);
    const players = () => bout.teams.flat().filter((id) => id !== "cpu");

    function over() {
        if (ended) return;
        ended = true;
        onEvent({ type: "over" });
    }
    function reset() {
        ended = false;
        spare = 0;
        sentMask = -1;
        recorder.reset();
        seated.clear();
        queues.clear();
        holding.clear();
    }

    /** Who carries the bout on when `gone` no longer can. */
    function successor(gone) {
        const ids = players().filter(
            (id) => id !== gone && (id === self() ? !away : here(id))
        );
        return (
            authorityOf(link.roster, ids) ||
            (ids.includes(self()) ? self() : "")
        );
    }

    function takeOver(gone) {
        if (!running() || role !== "guest") return;
        const next = successor(gone);
        if (next === self()) {
            role = "authority";
            authority = self();
            spare = 0;
            // Everyone still here keeps their corner; the CPU has the rest.
            seated.clear();
            for (const id of players())
                if (
                    id === self() ||
                    (id !== gone && here(id) && !bout.off.includes(id))
                )
                    seated.add(id);
            onEvent({ type: "taken-over" });
        } else if (next) {
            authority = next;
            heard = now();
        } else {
            // Only people watching are left.
            bout = null;
            role = authority = "";
            onEvent({ type: "lost" });
        }
    }

    function follow(next, from) {
        bout = next;
        role = "guest";
        authority = from;
        heard = now();
        heardFrame = next.frame;
        if (next.phase === "over") over();
    }

    /** Ask whoever runs the bout for this member's corner. */
    function takeSeat() {
        sentMask = -1;
        askedAt = now();
        send(["j", bout.id], authority);
    }

    off.push(
        link.on("match", ({ from, data }) => {
            if (!inRoster(from) || from === self() || !Array.isArray(data))
                return;
            const [kind, a, b] = data;
            if (kind === "s" || kind === "o") {
                const next = readSnapshot(a);
                if (!next || !VERSUS.includes(next.format)) return;
                if (!running() || !versus() || next.id !== bout.id) return;
                if (role === "authority") {
                    // Two running one bout: the one the roster names keeps
                    // it, the other follows.
                    if (authorityOf(link.roster, [self(), from]) === self())
                        return;
                    follow(next, from);
                    if (running()) takeSeat();
                    return;
                }
                // The authority's word; or anyone's once it has gone or
                // gone quiet.
                if (
                    from !== authority &&
                    here(authority) &&
                    now() - heard < 1000
                )
                    return;
                follow(next, from);
                return;
            }
            if (!running() || a !== bout.id) return;
            if (role !== "authority") {
                // The authority said it is stepping away.
                if (kind === "a" && from === authority) takeOver(from);
                return;
            }
            if (kind === "j") {
                if (sideOf(bout, from) < 0) return;
                if (seated.has(from)) return;
                seated.add(from);
                onEvent({ type: "joined", id: from });
            } else if (kind === "i") {
                if (!Number.isInteger(b) || b < 0 || b > 255) return;
                if (!seated.has(from)) return;
                const queue = queues.get(from) ?? [];
                queue.push(b);
                queues.set(from, queue.slice(-8));
            } else if (kind === "l" || kind === "a") unseat(from);
        }),
        link.on("dropped", ({ member }) => gone(member.id)),
        link.on("left", ({ member }) => gone(member.id))
    );
    function unseat(id) {
        seated.delete(id);
        queues.delete(id);
        holding.delete(id);
    }
    function gone(id) {
        if (!running() || !versus()) return;
        if (role === "authority") unseat(id);
        else if (id === authority) takeOver(id);
    }

    /** A tab that draws no frames hands the bout to the next member. */
    function handOn() {
        const next = successor(self());
        if (!next) return;
        link.channel.state(null);
        send(["a", bout.id]);
        link.channel.flush();
        role = "guest";
        authority = next;
        heard = now();
    }

    /** What the player on `side` holds this step, for the one running it. */
    function maskFor(side, auto) {
        const id = active(bout, side);
        if (id === "cpu") return cpuMask(bout, side, bout.level);
        if (id === self() && !away)
            return auto ? cpuMask(bout, side, AUTO_LEVEL) : mine;
        if (!seated.has(id) || !here(id))
            return cpuMask(bout, side, STAND_IN_LEVEL);
        // One change a step, in order: a quick tap is never lost.
        const queue = queues.get(id);
        if (queue?.length) holding.set(id, queue.shift());
        return holding.get(id) ?? 0;
    }

    /** Whole steps this frame's `seconds` make up. */
    function steps(seconds) {
        spare = Math.min(spare + seconds, CATCH_UP * STEP);
        const count = Math.floor(spare / STEP + 1e-6);
        spare = Math.max(0, spare - count * STEP);
        return count;
    }

    return {
        get bout() {
            return bout;
        },
        get format() {
            return bout?.format ?? "";
        },
        get role() {
            return role;
        },
        /** True while a bout between people is being fought. */
        get versus() {
            return running() && versus();
        },
        /** True while this visitor has a fighter in the bout. */
        get fighting() {
            return !!bout && sideOf(bout, self()) >= 0;
        },
        /** Start a bout against the CPU: this browser runs it. */
        startSolo({ seed, seconds, need, frog: picked, rival, level }) {
            reset();
            role = "solo";
            authority = self();
            bout = createBout({
                id: newId(),
                seed,
                seconds,
                need,
                level,
                teams: [[self()], ["cpu"]],
                frogs: { [self()]: picked, cpu: rival },
            });
            return bout.id;
        },
        /**
         * The table has started. Everyone on it makes the same bout, from the
         * roster and the seed they all got, and one of them runs it. `late`
         * is somebody coming back to it: they follow whoever has it now.
         */
        startVersus({ id, seed, seconds, need, late = false }) {
            reset();
            // Arrival order, one to each corner in turn. Everyone comes as
            // themselves.
            const ids = [...link.roster.members]
                .sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
                .map((m) => m.id)
                .slice(0, 8);
            bout = createBout({
                id,
                format: ids.length > 2 ? "relay" : "duel",
                seed,
                seconds,
                need,
                level: STAND_IN_LEVEL,
                teams: [0, 1].map((side) => ids.filter((_, i) => i % 2 === side)),
                frogs: Object.fromEntries(ids.map((player) => [player, YOU])),
                wait: true,
            });
            heard = now();
            heardFrame = 0;
            const others = ids.filter((player) => player !== self());
            const first = authorityOf(link.roster, late ? others : ids);
            if (first && first !== self()) {
                role = "guest";
                authority = first;
                takeSeat();
                return bout.id;
            }
            role = "authority";
            authority = self();
            seated.add(self());
            // Their tab is hidden: it draws no frames, so someone else runs it.
            if (away) handOn();
            return bout.id;
        },
        /**
         * The table closed with this result: the last word, in case the last
         * snapshot was lost. False when it is not about this bout.
         */
        conclude(result) {
            const { id, winner, wins } = result ?? {};
            if (!running() || !versus() || id !== bout.id) return false;
            if (![null, 0, 1].includes(winner)) return false;
            if (
                !Array.isArray(wins) ||
                wins.length !== 2 ||
                !wins.every((n) => Number.isInteger(n) && n >= 0 && n <= 9)
            )
                return false;
            Object.assign(bout, { phase: "over", winner, wins: [...wins] });
            over();
            return true;
        },
        /** What the visitor holds, as `maskOf` reads it. */
        hold(mask) {
            mine = mask;
        },
        /** Once a frame while a bout is on. `auto` plays with nobody there. */
        update(seconds, auto = false) {
            if (!running()) return;
            const count = steps(seconds);
            if (role === "guest") {
                // Between snapshots the bout runs on as it was going, never
                // far past the last one.
                for (let i = 0; i < count; i++) {
                    if (bout.frame - heardFrame >= AHEAD) break;
                    if (bout.phase === "ko" && bout.t >= KO - 2) break;
                    stepBout(bout, [bout.f[0].held, bout.f[1].held]);
                }
                const side = sideOf(bout, self());
                if (side >= 0 && !away) {
                    // The CPU has this fighter: ask for it (again).
                    if (bout.off.includes(self()) && now() - askedAt > ASK_MS)
                        takeSeat();
                    const up = active(bout, side) === self();
                    const mask = !up
                        ? 0
                        : auto
                        ? cpuMask(bout, side, AUTO_LEVEL)
                        : mine;
                    // A change at once; the same again now and then, in
                    // case the authority is someone new.
                    if (mask !== sentMask || now() - sentAt > 400) {
                        sentMask = mask;
                        sentAt = now();
                        send(["i", bout.id, mask], authority);
                    }
                }
                // The room takes the show from the table's host alone, who
                // may be following somebody else's bout.
                recorder.glance(bout);
                if (now() - heard > SILENCE_MS) takeOver(authority);
            } else {
                if (versus()) {
                    bout.off = players().filter(
                        (id) =>
                            !(id === self() ? !away : seated.has(id) && here(id))
                    );
                    if (bout.phase === "wait" && !bout.off.length)
                        callRound(bout);
                }
                for (let i = 0; i < count && running(); i++) {
                    const masks = [maskFor(0, auto), maskFor(1, auto)];
                    if (versus()) recorder.step(bout, masks);
                    stepBout(bout, masks);
                }
                if (versus()) {
                    if (!running()) {
                        // The last word must arrive: an event, not a state.
                        send(["o", snapshot(bout)]);
                        link.channel.flush();
                        recorder.over(bout);
                    } else link.channel.state(["s", snapshot(bout)]);
                }
                if (!running()) over();
            }
            if (versus()) link.channel.pump();
        },
        /** The visitor leaves the bout before it ends. */
        leave() {
            if (running() && versus()) {
                if (role === "guest") send(["l", bout.id], authority);
                else {
                    // Hand the bout on: the next member runs it from the
                    // last snapshot they have.
                    link.channel.state(null);
                    send(["a", bout.id]);
                }
                link.channel.flush();
                link.channel.pump();
            }
            this.clear();
        },
        /** The bout is over and has been shown: forget it. */
        clear() {
            bout = null;
            role = authority = "";
            reset();
        },
        /**
         * The tab was hidden or shown: a hidden member draws no frames, so
         * it says so and lets the next member run the bout.
         */
        away(hidden) {
            away = hidden;
            if (!running() || !versus()) return;
            if (hidden) {
                if (role === "authority") {
                    handOn();
                } else if (role === "guest" && sideOf(bout, self()) >= 0) {
                    send(["l", bout.id], authority);
                    link.channel.flush();
                }
            } else if (role === "guest") {
                heard = now();
                if (sideOf(bout, self()) >= 0) takeSeat();
            }
        },
        /** Who is in the bout and who runs it, for the tests. */
        report() {
            if (!running()) return null;
            return {
                format: bout.format,
                players: players(),
                authority,
                role,
                progress: bout.frame,
                standIns: [...bout.off],
            };
        },
        dispose() {
            off.forEach((stop) => stop());
        },
    };
}
