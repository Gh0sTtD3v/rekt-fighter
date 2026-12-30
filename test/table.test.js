// Finding a fight, through Oncyber's own table rules in a room in memory
// (the runtime's createLocalTables): the same rules the room's server runs.
import assert from "node:assert/strict";
import { test } from "node:test";
import { build } from "esbuild";
import { createReplay } from "../src/feed.js";
import { createMatch } from "../src/match.js";
import { RINGS, TABLE, createTable } from "../src/table.js";

// The runtime is TypeScript inside node_modules, which node will not strip.
const { outputFiles } = await build({
    stdin: {
        contents:
            'export * from "@oncyber/game-runtime/matchmaking"; export { matchAuthority } from "@oncyber/game-runtime/roster";',
        resolveDir: "node_modules/oncyber",
    },
    bundle: true,
    format: "esm",
    write: false,
    alias: {
        "@oncyber/game-runtime/matchmaking":
            "./node_modules/oncyber/sdk/games/runtime/src/matchmaking.ts",
        "@oncyber/game-runtime/roster":
            "./node_modules/oncyber/sdk/games/runtime/src/roster.ts",
    },
});
const { createLocalTables, createMatchmaker, matchAuthority } = await import(
    `data:text/javascript;base64,${Buffer.from(outputFiles[0].contents).toString("base64")}`
);

/** A plaza with these people on it, each with the table and the match. */
function plaza(...names) {
    const clock = { now: 1000 };
    const now = () => clock.now;
    const room = createLocalTables(now);
    const people = {};
    const arrive = (name, id = name) => {
        const transport = room.connect(name, id);
        const table = createTable(
            RINGS.map((activity) => createMatchmaker({ ...TABLE, activity, transport, now })),
            { now }
        );
        const heard = [];
        const match = createMatch({
            link: table,
            authorityOf: matchAuthority,
            self: () => table.roster.self || "self",
            now,
            onEvent: ({ type }) => {
                heard.push(type);
                if (type === "over") {
                    const { id: bout, winner, wins } = match.bout;
                    table.finish({ id: bout, winner, wins });
                }
            },
        });
        table.on("start", (start) => {
            heard.push("start");
            match.startVersus({ ...start, seconds: 20, need: 1 });
        });
        const back = table.resume();
        if (back) match.startVersus({ ...back, seconds: 20, need: 1 });
        table.on("alone", ({ why }) => heard.push(why));
        table.on("result", (result) => match.conclude(result));
        return (people[name] = { transport, table, match, heard });
    };
    names.forEach((name) => arrive(name));
    const run = (seconds, skip = []) => {
        for (let t = 0; t < seconds; t += 1 / 30) {
            clock.now += 1000 / 30;
            for (const [name, one] of Object.entries(people)) {
                if (skip.includes(name)) continue;
                one.table.update();
                one.match.update(1 / 30, true);
            }
        }
    };
    const drop = (name) => {
        room.disconnect(people[name].transport);
        delete people[name];
    };
    return { people, run, arrive, drop };
}

test("two strangers: one waits, the other sees it and joins, both fight", () => {
    const { people, run } = plaza("Ada", "Bo");
    const { Ada, Bo } = people;
    Ada.table.join();
    run(2);
    assert.deepEqual(Bo.table.look(), { mine: false, names: ["Ada"], count: 1, seconds: 13, ready: true });
    assert.deepEqual(Ada.table.look(), { mine: true, names: [], count: 1, seconds: 13, ready: false });
    Bo.table.join();
    run(1);
    assert.deepEqual(Ada.table.look().names, ["Bo"]);
    assert.equal(Ada.table.look().ready, true);
    run(13);
    assert.ok(Ada.match.versus && Bo.match.versus);
    assert.equal(Ada.match.bout.id, Bo.match.bout.id);
    assert.deepEqual(Ada.match.bout.teams, [["Ada"], ["Bo"]]);
    assert.deepEqual([Ada.match.role, Bo.match.role], ["authority", "guest"]);
    run(70);
    for (const one of [Ada, Bo]) {
        assert.equal(one.match.bout.phase, "over");
        assert.equal(one.heard.filter((h) => h === "over").length, 1);
        // The table has closed, and it still knows who fought.
        assert.equal(one.table.look(), null);
        assert.equal(one.table.roster.members.length, 2);
    }
    assert.deepEqual(Ada.match.bout.wins, Bo.match.bout.wins);
});

test("the first to sit can start early, and a rematch needs no countdown", () => {
    const { people, run } = plaza("Ada", "Bo");
    const { Ada, Bo } = people;
    Ada.table.join();
    Bo.table.join();
    run(0.2);
    Ada.table.start();
    run(0.5);
    assert.ok(Ada.match.versus && Bo.match.versus);
    run(75);
    assert.equal(Bo.match.bout.phase, "over");
    // Both press Run it back; whoever sat first hears that all are there.
    Bo.match.clear();
    Bo.table.join();
    run(0.5);
    assert.equal(Bo.table.complete(["Ada"]), false);
    Ada.match.clear();
    Ada.table.join();
    run(0.2);
    assert.equal(Bo.table.complete(["Ada"]), true);
    assert.equal(Ada.table.complete(["Bo"]), false);
    Bo.table.start();
    run(0.5);
    assert.ok(Ada.match.versus);
    assert.equal(Ada.match.role, "guest");
});

test("nobody comes: the visitor is told, for a solo fight", () => {
    const { people, run } = plaza("Ada", "Bo");
    people.Ada.table.join();
    run(16);
    assert.deepEqual(people.Ada.heard, ["alone"]);
    assert.equal(people.Bo.table.look(), null);
});

test("two pairs fight side by side", () => {
    const { people, run } = plaza("Ada", "Bo", "Cy", "Di");
    const { Ada, Bo, Cy, Di } = people;
    Ada.table.join();
    Bo.table.join();
    run(0.2);
    Ada.table.start();
    run(1);
    Cy.table.join();
    Di.table.join();
    run(0.2);
    Cy.table.start();
    run(3);
    assert.notEqual(Ada.match.bout.id, Cy.match.bout.id);
    assert.deepEqual(Bo.match.bout.teams.flat(), ["Ada", "Bo"]);
    assert.deepEqual(Di.match.bout.teams.flat(), ["Cy", "Di"]);
    assert.deepEqual(Di.match.report().standIns, []);
});

test("the one running it loses their connection and comes back in time", () => {
    const { people, run, arrive, drop } = plaza("Ada", "Bo");
    const { Ada, Bo } = people;
    Ada.table.join();
    Bo.table.join();
    run(0.2);
    Ada.table.start();
    run(4);
    drop("Ada");
    run(2);
    assert.equal(Bo.match.role, "authority");
    assert.deepEqual(Bo.match.report().standIns, ["Ada"]);
    const progress = Bo.match.report().progress;
    const again = arrive("Ada");
    run(1);
    assert.equal(again.match.role, "guest");
    assert.ok(again.match.report().progress > progress);
    assert.deepEqual(Bo.match.report().standIns, []);
});

test("leaving a bout gives the fighter to the CPU and frees the visitor", () => {
    const { people, run } = plaza("Ada", "Bo");
    const { Ada, Bo } = people;
    Ada.table.join();
    Bo.table.join();
    run(0.2);
    Ada.table.start();
    run(4);
    Ada.match.leave();
    Ada.table.leave();
    run(1);
    assert.equal(Bo.match.role, "authority");
    assert.ok(Bo.match.versus);
    // And can look for another at once.
    Ada.table.join();
    run(0.2);
    assert.equal(Ada.table.gathering, true);
});

test("a ninth gets a ring of their own", () => {
    const names = Array.from({ length: 9 }, (_, i) => `P${i}`);
    const { people, run } = plaza(...names);
    for (const name of names) people[name].table.join();
    run(0.2);
    assert.deepEqual(people.P8.heard, []);
    assert.equal(people.P8.table.gathering, true);
    run(4);
    assert.equal(people.P7.match.format, "relay");
    assert.equal(people.P7.match.bout.teams.flat().length, 8);
});

test("three rings are on, and the next pair is told they are full", () => {
    const { people, run } = plaza("A", "B", "C", "D", "E", "F", "G");
    for (const [one, two] of ["AB", "CD", "EF"]) {
        people[one].table.join();
        run(0.1);
        people[two].table.join();
        run(0.1);
        people[one].table.start();
        run(0.5);
    }
    assert.equal(new Set("ACE".split("").map((n) => people[n].match.bout.id)).size, 3);
    people.G.table.join();
    run(0.2);
    assert.deepEqual(people.G.heard, ["full"]);
});

/** Somebody at the ropes: every fight the room shows them, played out. */
function spectate(one) {
    const seen = { replay: null, frames: 0, back: 0, jumps: 0, late: [] };
    const watch = ({ table, value }) => {
        if (seen.replay?.table !== table) seen.replay = createReplay(table);
        seen.replay.push(value);
    };
    one.table.on("show", watch);
    one.table.on("dark", () => seen.replay?.close());
    one.table.shows().forEach(watch);
    return seen;
}

test("a spectator sees the fight as it is, a moment later, to its end", () => {
    const { people, run } = plaza("Ada", "Bo", "Cy");
    const { Ada, Bo, Cy } = people;
    Ada.table.join();
    Bo.table.join();
    run(0.2);
    Ada.table.start();
    run(3);
    const seen = spectate(Cy);
    // What Ada's browser says happened at every step it ran.
    const truth = new Map();
    let frames = 0,
        wrong = 0,
        furthest = 0,
        last = 0;
    for (let i = 0; i < 80 * 30; i++) {
        run(1 / 30);
        const real = Ada.match.bout;
        truth.set(real.frame, real.f.map(({ act, hp, x }) => ({ act, hp, x })));
        seen.replay.update(1 / 30);
        const { bout } = seen.replay;
        assert.ok(bout.frame >= last, "never back in time");
        last = bout.frame;
        if (bout.phase === "over") break;
        if (truth.has(bout.frame) && bout.phase === "fight") {
            frames++;
            const then = truth.get(bout.frame);
            if (bout.f.some((f, i) => f.act !== then[i].act || f.hp !== then[i].hp)) wrong++;
            furthest = Math.max(furthest, ...bout.f.map((f, i) => Math.abs(f.x - then[i].x)));
        }
        if (real.phase === "fight" && frames > 30)
            assert.ok(real.frame - bout.frame < 110, `${real.frame - bout.frame} steps behind`);
    }
    assert.ok(frames > 60, `${frames} compared`);
    assert.ok(wrong / frames < 0.05, `${wrong} of ${frames} were different`);
    assert.ok(furthest < 0.15, `a fighter was ${furthest.toFixed(2)} m off`);
    if (process.env.SHOW) console.log(`DIFF moves/health ${wrong} of ${frames}, furthest ${furthest.toFixed(3)} m`);
    assert.equal(seen.replay.bout.phase, "over");
    assert.deepEqual(seen.replay.bout.wins, Ada.match.bout.wins);
    assert.equal(seen.replay.bout.winner, Ada.match.bout.winner);
    // Cy never sat down, and the fight never knew.
    assert.equal(Cy.match.bout, null);
    assert.deepEqual(Ada.match.bout.teams.flat(), ["Ada", "Bo"]);
});

test("a spectator who comes late, and one who sees the host drop", () => {
    const { people, run, arrive, drop } = plaza("Ada", "Bo");
    people.Ada.table.join();
    people.Bo.table.join();
    run(0.2);
    people.Ada.table.start();
    run(5);
    const late = arrive("Cy");
    run(0.5);
    assert.equal(late.table.shows().length, 1);
    const seen = spectate(late);
    const watch = (seconds) => {
        for (let t = 0; t < seconds; t += 1 / 30) {
            run(1 / 30);
            seen.replay.update(1 / 30);
        }
    };
    watch(2);
    const before = seen.replay.bout.frame;
    drop("Ada");
    watch(4);
    assert.ok(seen.replay.bout.frame > before + 100, "the show went on");
    // Bo goes as well: there is nothing left to see.
    // The room holds their seats for twenty seconds; the show does not.
    drop("Bo");
    watch(8);
    assert.equal(late.table.shows().length, 0);
    assert.equal(seen.replay.ended, true);
});
