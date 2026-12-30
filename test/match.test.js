// Whole bouts between people through an in-memory room: who runs the bout,
// dropping, taking over, a hidden tab, and packets that are not to be trusted.
import assert from "node:assert/strict";
import { test } from "node:test";
import { createMatch } from "../src/match.js";
import { BITS, WAIT, YOU } from "../src/round.js";

/** A room: every member gets a link shaped like the runtime's party link. */
function room(ids) {
    const members = ids.map((id, order) => ({ id, name: id, state: "here", order }));
    const clock = { now: 0 };
    const links = new Map();
    const queue = [];
    for (const id of ids) {
        const handlers = {};
        links.set(id, {
            handlers,
            get roster() {
                return {
                    self: id,
                    host: members.find((m) => m.state === "here")?.id ?? "",
                    members,
                };
            },
            channel: {
                pending: null,
                state(data) {
                    this.pending = data;
                },
                event(data, to) {
                    queue.push({ from: id, to, data });
                },
                pump() {
                    if (this.pending) queue.push({ from: id, data: this.pending });
                    this.pending = null;
                },
                flush() {},
            },
            on(type, handler) {
                (handlers[type] ??= []).push(handler);
                return () => {};
            },
        });
    }
    const fire = (id, type, event) =>
        (links.get(id).handlers[type] ?? []).forEach((h) => h(event));
    return {
        clock,
        link: (id) => links.get(id),
        deliver() {
            for (const packet of queue.splice(0)) {
                const text = JSON.stringify(packet.data);
                assert.ok(text.length < 1150, "a packet fits the channel");
                for (const member of members)
                    if (
                        member.id !== packet.from &&
                        member.state === "here" &&
                        (!packet.to || packet.to === member.id)
                    )
                        fire(member.id, "match", {
                            from: packet.from,
                            data: JSON.parse(text),
                        });
            }
        },
        drop(id) {
            const member = members.find((m) => m.id === id);
            member.state = "away";
            for (const other of members)
                if (other.state === "here") fire(other.id, "dropped", { member });
        },
        back(id) {
            members.find((m) => m.id === id).state = "here";
        },
    };
}

const authorityOf = (roster, players) =>
    players.includes(roster.host)
        ? roster.host
        : roster.members.find((m) => m.state === "here" && players.includes(m.id))?.id ?? "";

function party(ids) {
    const r = room(ids);
    const events = Object.fromEntries(ids.map((id) => [id, []]));
    const m = Object.fromEntries(
        ids.map((id) => [
            id,
            createMatch({
                link: r.link(id),
                authorityOf,
                self: () => id,
                now: () => r.clock.now,
                onEvent: (event) => events[id].push(event.type),
            }),
        ])
    );
    /** Run `seconds` of 30 Hz frames for the members still in the room. */
    const run = (seconds, { alive = ids, auto = true } = {}) => {
        for (let t = 0; t < seconds; t += 1 / 30) {
            r.clock.now += 1000 / 30;
            for (const id of alive) m[id].update(1 / 30, auto);
            r.deliver();
        }
    };
    /** The table starts everyone (or only `some`) in the same bout. */
    const start = (some = ids, late = false) =>
        some.map((id) =>
            m[id].startVersus({ id: "rf-t1-abc", seed: 5, seconds: 20, late })
        );
    return { r, m, events, run, start };
}

test("two are in the same bout at once and both see it to its end", () => {
    const { m, events, run, start } = party(["a", "b"]);
    start();
    assert.equal(m.a.role, "authority");
    assert.equal(m.b.role, "guest");
    run(0.3);
    assert.equal(m.a.bout.phase, "intro");
    assert.equal(m.a.format, "duel");
    assert.deepEqual(m.b.bout.f.map((f) => f.frog), [YOU, YOU]);
    assert.deepEqual(m.a.report().standIns, []);
    run(140);
    assert.equal(m.a.bout.phase, "over");
    assert.equal(m.b.bout.phase, "over");
    assert.deepEqual(m.a.bout.wins, m.b.bout.wins);
    assert.equal(events.a.filter((e) => e === "over").length, 1);
    assert.equal(events.b.filter((e) => e === "over").length, 1);
});

test("a guest's quick tap reaches the fighter", () => {
    const { m, run, start } = party(["a", "b"]);
    start();
    run(2.2, { auto: false });
    assert.equal(m.a.bout.phase, "fight");
    m.b.hold(BITS.hit);
    run(0.034, { auto: false });
    m.b.hold(0);
    let jabbed = false;
    for (let i = 0; i < 6; i++) {
        run(0.034, { auto: false });
        jabbed ||= m.a.bout.f[1].act === "jab";
    }
    assert.ok(jabbed);
});

test("nobody waits: the CPU takes a corner left empty", () => {
    const { m, run, start } = party(["a", "b"]);
    start(["a"]);
    run(WAIT / 60 + 3);
    assert.notEqual(m.a.bout.phase, "wait");
    assert.deepEqual(m.a.report().standIns, ["b"]);
});

test("a guest drops: the CPU has their fighter, and they can come back", () => {
    const { r, m, run, start } = party(["a", "b"]);
    start();
    run(3);
    r.drop("b");
    const before = m.a.report().progress;
    run(1, { alive: ["a"] });
    assert.ok(m.a.report().progress > before);
    assert.deepEqual(m.a.report().standIns, ["b"]);
    // The page was reloaded: a new game, told that it is late.
    r.back("b");
    m.b.clear();
    start(["b"], true);
    run(0.3);
    assert.deepEqual(m.a.report().standIns, []);
    assert.ok(m.b.report().progress > before);
});

test("a short hiccup: the fighter comes back without being asked", () => {
    const { r, m, run, start } = party(["a", "b"]);
    start();
    run(3);
    r.drop("b");
    run(0.5, { alive: ["a"] });
    r.back("b");
    run(1.5);
    assert.deepEqual(m.a.report().standIns, []);
});

test("the one running it drops: the other carries the bout on", () => {
    const { r, m, events, run, start } = party(["a", "b"]);
    start();
    run(3);
    const before = m.b.report().progress;
    r.drop("a");
    run(1, { alive: ["b"] });
    assert.equal(m.b.role, "authority");
    assert.ok(m.b.report().progress > before + 30);
    assert.deepEqual(m.b.report().standIns, ["a"]);
    assert.ok(events.b.includes("taken-over"));
    // Back again, they follow; they do not start the bout over.
    r.back("a");
    start(["a"], true);
    run(0.5);
    assert.equal(m.a.role, "guest");
    assert.equal(m.b.role, "authority");
    assert.ok(m.a.report().progress > before);
});

test("silence is a drop, and a hidden tab hands the bout on", () => {
    const quiet = party(["a", "b"]);
    quiet.start();
    quiet.run(3);
    quiet.run(4, { alive: ["b"] });
    assert.equal(quiet.m.b.role, "authority");

    const hidden = party(["a", "b"]);
    hidden.start();
    hidden.run(3);
    hidden.m.a.away(true);
    hidden.r.deliver();
    hidden.run(0.5, { alive: ["b"] });
    assert.equal(hidden.m.b.role, "authority");
    assert.deepEqual(hidden.m.b.report().standIns, ["a"]);
    hidden.m.a.away(false);
    hidden.run(0.5);
    assert.equal(hidden.m.a.role, "guest");
    assert.deepEqual(hidden.m.b.report().standIns, []);
});

test("a table that starts while the host's tab is hidden still starts", () => {
    const { r, m, run, start } = party(["a", "b"]);
    m.a.away(true);
    start();
    r.deliver();
    run(12, { alive: ["b"] });
    assert.equal(m.b.role, "authority");
    assert.notEqual(m.b.bout.phase, "wait");
    m.a.away(false);
    run(1);
    assert.deepEqual(m.b.report().standIns, []);
});

test("five play a relay in two corners, and it ends for all of them", () => {
    const ids = ["a", "b", "c", "d", "e"];
    const { m, run, start } = party(ids);
    start();
    run(0.3);
    assert.equal(m.c.format, "relay");
    assert.deepEqual(m.c.bout.teams, [["a", "c", "e"], ["b", "d"]]);
    run(200);
    for (const id of ids) assert.equal(m[id].bout.phase, "over");
});

test("eight with long ids still fit the channel", () => {
    const ids = Array.from({ length: 8 }, (_, i) => `${i}`.repeat(36));
    const { m, run, start } = party(ids);
    start();
    // The room's own delivery asserts the size of every packet.
    run(20);
    assert.equal(m[ids[7]].role, "guest");
    assert.ok(m[ids[7]].report().progress > 60);
});

test("the table's result ends a bout whose last snapshot was lost", () => {
    const { m, events, run, start } = party(["a", "b"]);
    start();
    run(3);
    for (const junk of [null, {}, { id: "rf-t1-abc", winner: 5, wins: [2, 0] }, { id: "rf-t1-abc", winner: 0, wins: "2" }, { id: "other-bout", winner: 0, wins: [2, 0] }])
        assert.equal(m.b.conclude(junk), false);
    assert.equal(m.b.conclude({ id: "rf-t1-abc", winner: 0, wins: [2, 1] }), true);
    assert.equal(m.b.bout.phase, "over");
    assert.equal(events.b.filter((e) => e === "over").length, 1);
});

test("what comes in off the channel is not trusted", () => {
    const { r, m, run, start } = party(["a", "b"]);
    start();
    run(1);
    const link = r.link("b");
    for (const junk of [null, 5, ["s"], ["s", [1, 2]], ["i", m.a.bout.id, 9999], ["i", m.a.bout.id, "x"], ["j", m.a.bout.id, 77], ["zz"]])
        link.channel.event(junk, "a");
    run(1);
    assert.equal(m.a.role, "authority");
    assert.ok(m.a.bout.f.every((f) => Number.isFinite(f.x)));
});
