// The rules, played without a browser: blows, blocks, the second wind, whole
// bouts between two CPUs, the relay's line-up, and snapshots.
import assert from "node:assert/strict";
import { test } from "node:test";
import {
    ARENA,
    BITS,
    COMBOS,
    FROGS,
    FULL,
    INTRO,
    SECOND_WIND,
    YOU,
    active,
    boutResult,
    cpuMask,
    createBout,
    newsSince,
    readSnapshot,
    rivalFor,
    savedBest,
    snapshot,
    stepBout,
} from "../src/round.js";
import { STYLES } from "../src/styles.js";

const make = (options = {}) =>
    createBout({
        id: "bout-0001",
        seed: 11,
        teams: [["me"], ["cpu"]],
        ...options,
    });
/** A bout past its call, the fighters `gap` apart. */
function ready(gap = 1, options) {
    const bout = make(options);
    for (let i = 0; i < INTRO; i++) stepBout(bout, [0, 0]);
    assert.equal(bout.phase, "fight");
    bout.f[0].x = -gap / 2;
    bout.f[1].x = gap / 2;
    return bout;
}
const run = (bout, frames, a = 0, b = 0) => {
    for (let i = 0; i < frames; i++) stepBout(bout, [a, b]);
};
const settled = (bout, limit = 60 * 60 * 12) => {
    let frames = 0;
    while (bout.phase !== "over" && frames++ < limit)
        stepBout(bout, [cpuMask(bout, 0, 6), cpuMask(bout, 1, 2)]);
    return frames;
};

test("a jab in reach lands once, out of reach never", () => {
    const near = ready(1);
    run(near, 30, BITS.hit);
    assert.equal(near.f[1].hp, 95);
    assert.equal(near.f[1].combo > 0 || near.f[1].act === "idle", true);
    const far = ready(4);
    run(far, 30, BITS.hit);
    assert.equal(far.f[1].hp, 100);
});

test("holding away blocks; a sweep goes under a standing guard", () => {
    const high = ready(1);
    run(high, 20, BITS.kick, BITS.right);
    assert.equal(high.f[1].hp, 100);
    const low = ready(1);
    run(low, 20, BITS.down | BITS.kick, BITS.right);
    assert.ok(low.f[1].hp < 100);
    const crouched = ready(1);
    run(crouched, 20, BITS.down | BITS.kick, BITS.right | BITS.down);
    assert.equal(crouched.f[1].hp, 100);
});

test("a candle crosses the stage and can be jumped", () => {
    const hit = ready(4);
    run(hit, 90, BITS.special);
    assert.equal(hit.f[1].hp, 92);
    const jumped = ready(3);
    run(jumped, 18, BITS.special);
    run(jumped, 60, 0, BITS.up);
    assert.equal(jumped.f[1].hp, 100);
});

test("knocked out with full hype: they didnt hear no bell, once", () => {
    const bout = ready(1);
    Object.assign(bout.f[1], { hp: 1, hype: FULL });
    run(bout, 12, BITS.hit);
    assert.equal(bout.phase, "fight");
    assert.equal(bout.f[1].hp, SECOND_WIND);
    assert.equal(bout.f[1].bell, true);
    run(bout, 160);
    Object.assign(bout.f[1], { hp: 1, hype: FULL });
    bout.f[0].x = bout.f[1].x - 1;
    run(bout, 12, BITS.hit);
    assert.equal(bout.phase, "ko");
    assert.deepEqual(bout.wins, [1, 0]);
});

test("the super needs a full meter and spends it", () => {
    const bout = ready(1.6);
    run(bout, 5, BITS.super);
    assert.notEqual(bout.f[0].act, "super");
    run(bout, 12);
    bout.f[0].hype = FULL;
    run(bout, 40, BITS.super);
    assert.ok(bout.f[1].hp <= 70);
    assert.ok(bout.f[0].hype < FULL);
});

test("fighters stay on the stage and out of each other", () => {
    const bout = ready(1);
    run(bout, 400, BITS.right, BITS.right);
    assert.ok(Math.abs(bout.f[1].x) <= ARENA + 1e-9);
    assert.ok(Math.abs(bout.f[1].x - bout.f[0].x) > 0.7);
});

test("every pairing of CPUs finishes a bout, and the seed decides it", () => {
    for (let a = 0; a < FROGS.length; a++)
        for (let b = 0; b < FROGS.length; b++) {
            const options = {
                seed: a * 31 + b,
                frogs: { me: a, cpu: b },
                seconds: 30,
            };
            const bout = make(options);
            settled(bout);
            assert.equal(bout.phase, "over");
            const again = make(options);
            settled(again);
            assert.deepEqual(again.wins, bout.wins);
        }
});

test("a better CPU wins more", () => {
    let won = 0;
    for (let seed = 0; seed < 30; seed++) {
        const bout = make({ seed: seed * 977 });
        while (bout.phase !== "over")
            stepBout(bout, [cpuMask(bout, 0, 9), cpuMask(bout, 1, 0)]);
        if (bout.winner === 0) won++;
    }
    assert.ok(won >= 22, `level 9 won ${won} of 30 against level 0`);
});

test("a relay sends in the next in line until a side has nobody left", () => {
    const bout = make({
        format: "relay",
        teams: [["a", "c", "e"], ["b", "d"]],
        seconds: 20,
    });
    assert.equal(bout.need, 3);
    const seen = [new Set(), new Set()];
    while (bout.phase !== "over") {
        seen[0].add(active(bout, 0));
        seen[1].add(active(bout, 1));
        stepBout(bout, [cpuMask(bout, 0, 1), cpuMask(bout, 1, 8)]);
    }
    assert.ok(Math.max(...bout.wins) >= 3);
    assert.ok(seen[0].size + seen[1].size >= 4);
});

test("a snapshot carries the bout on, and fits a packet", () => {
    const ids = Array.from({ length: 8 }, (_, i) => `member-${i}-abcdefghijklmnopqrst`);
    const bout = make({
        format: "relay",
        teams: [ids.filter((_, i) => i % 2 === 0), ids.filter((_, i) => i % 2)],
    });
    for (let i = 0; i < 700; i++)
        stepBout(bout, [cpuMask(bout, 0, 6), cpuMask(bout, 1, 6)]);
    const text = JSON.stringify(["s", snapshot(bout)]);
    assert.ok(text.length < 1150, `${text.length} characters`);
    const copy = readSnapshot(JSON.parse(text)[1]);
    assert.deepEqual(snapshot(copy), snapshot(bout));
    for (let i = 0; i < 30; i++) stepBout(copy, [0, 0]);
});

test("a snapshot that makes no sense is refused or clamped", () => {
    assert.equal(readSnapshot(null), null);
    assert.equal(readSnapshot([]), null);
    const wild = snapshot(make());
    wild[18][0][1] = 1e12;
    wild[18][0][6] = -50;
    wild[18][1][8] = 999;
    const read = readSnapshot(wild);
    assert.ok(read.f[0].x <= 7);
    assert.equal(read.f[0].hp, 0);
    assert.equal(read.f[1].act, "idle");
    const bad = snapshot(make());
    bad[15] = [["x"], [42]];
    assert.equal(readSnapshot(bad), null);
});

test("one result, from the visitor's side; none for a watcher", () => {
    const bout = make({ seconds: 10 });
    settled(bout);
    const report = boutResult(bout, { self: "me", name: () => "Ada" });
    assert.equal(report.teams.length, 2);
    assert.equal(report.teams[0].players[0].kind, "self");
    assert.equal(report.teams[1].players[0].kind, "cpu");
    assert.equal(report.winner, bout.winner);
    assert.equal(boutResult(bout, { self: "x", name: () => "" }), null);
});

test("rivals are never yourself, and the bear comes every fourth fight", () => {
    for (let mine = 0; mine < FROGS.length; mine++)
        for (let streak = 0; streak < 12; streak++)
            assert.notEqual(rivalFor(streak, mine), mine);
    assert.equal(FROGS[rivalFor(3, 0)].id, "bear");
});

test("a streak meets all five rivals, never the same one twice running", () => {
    for (const mine of [YOU, 0]) {
        const met = Array.from({ length: 40 }, (_, streak) => rivalFor(streak, mine));
        met.forEach((rival, i) => assert.notEqual(rival, met[i - 1]));
        assert.equal(new Set(met.slice(0, 8)).size, mine === YOU ? 5 : 4);
    }
});

test("a saved best is input", () => {
    assert.deepEqual(savedBest({ value: { streak: 4 }, outcome: "found" }), { streak: 4, read: true });
    assert.equal(savedBest({ value: { streak: "x" } }).streak, 0);
    assert.equal(savedBest({ value: null, outcome: "unavailable" }).read, false);
    assert.equal(savedBest(null).read, false);
});

// ------------------------------------------------------------------- combos

const PRESS = { j: BITS.hit, k: BITS.kick, d: BITS.down | BITS.kick, u: BITS.down | BITS.hit };
/** Press each key of `keys` as the blow before it lands. */
function string(bout, keys, held = 0) {
    const called = [],
        acts = [];
    let seen = bout.n;
    const step = (mask) => {
        stepBout(bout, [mask, held]);
        if (acts.at(-1) !== bout.f[0].act) acts.push(bout.f[0].act);
        for (const news of newsSince(bout, seen)) {
            seen = news.n;
            if (news.kind === "combo") called.push(COMBOS[news.x].name);
        }
    };
    for (const [at, key] of [...keys].entries()) {
        step(PRESS[key]);
        // Until this press has become its blow, and that has landed.
        const chain = keys.slice(0, at + 1);
        for (let i = 0; i < 40; i++) {
            step(0);
            if (bout.f[0].chain === chain && bout.f[0].landed) break;
        }
    }
    for (let i = 0; i < 12; i++) step(0);
    return { called, acts };
}

for (const { name, keys, moves } of COMBOS)
    for (const gap of [1, 1.4])
        test(`${name} (${keys}) connects from ${gap} m and is called once`, () => {
            const bout = ready(gap);
            const { called, acts } = string(bout, keys);
            assert.deepEqual(called, [name]);
            assert.deepEqual(acts.filter((a) => moves.includes(a)), moves);
            const lost = 100 - bout.f[1].hp;
            // A longer string is worth more, but never a round on its own.
            assert.ok(lost >= 15 && lost <= (keys.length > 3 ? 32 : 26), `${name} took ${lost}`);
            assert.ok(["fall", "down"].includes(bout.f[1].act));
        });

test("a blocked string is not a combo, and pressing on in thin air is not", () => {
    const blocked = ready(1);
    assert.deepEqual(string(blocked, "kkk", BITS.right).called, []);
    assert.equal(blocked.f[1].hp, 100);
    const far = ready(5);
    const { called, acts } = string(far, "jjj");
    assert.deepEqual(called, []);
    assert.ok(!acts.includes("cross"));
});

test("mashing one button lands its combo", () => {
    for (const [bit, name] of [[BITS.hit, "Pump it"], [BITS.kick, "Triple top"]]) {
        const bout = ready(1);
        let seen = bout.n;
        const called = [];
        for (let i = 0; i < 110; i++) {
            stepBout(bout, [i % 8 < 4 ? bit : 0, 0]);
            for (const news of newsSince(bout, seen)) {
                seen = news.n;
                if (news.kind === "combo") called.push(COMBOS[news.x].name);
            }
        }
        assert.equal(called[0], name);
    }
});

test("the super follows Pump it into the sky", () => {
    const bout = ready(1);
    bout.f[0].hype = FULL;
    let most = 0,
        moon = false;
    for (let i = 0; i < 150; i++) {
        const { act, landed } = bout.f[0];
        const mask = act === "pump" && landed ? BITS.super : BITS.hit;
        stepBout(bout, [i % 6 < 3 ? mask : 0, 0]);
        moon ||= bout.f[0].act === "super";
        most = Math.max(most, bout.f[1].combo);
        if (moon && bout.f[0].act === "idle") break;
    }
    assert.ok(moon, "the super never came");
    assert.equal(most, 4);
});

test("no string goes on for ever", () => {
    // Whatever is mashed, a fighter who does nothing gets to stand up.
    for (let seed = 0; seed < 12; seed++) {
        const bout = ready(1, { seed });
        bout.f[1].hp = 1e6;
        let worst = 0;
        for (let i = 0; i < 1500; i++) {
            const keys = [BITS.hit, BITS.kick, BITS.kick | BITS.down, BITS.special, BITS.hit | BITS.down];
            const mask = i % 6 < 3 ? keys[(i * (seed + 3) >> 3) % keys.length] : 0;
            stepBout(bout, [mask | (i % 50 > 40 ? BITS.right : 0), 0]);
            worst = Math.max(worst, bout.f[1].combo);
        }
        assert.ok(worst <= 8, `${worst} in a row`);
    }
});

test("the visitor's own avatar is a fighter, never a rival", () => {
    assert.equal(FROGS[YOU].id, "you");
    for (let streak = 0; streak < 24; streak++)
        for (let mine = 0; mine < FROGS.length; mine++) {
            const rival = rivalFor(streak, mine);
            assert.notEqual(rival, YOU);
            assert.notEqual(rival, mine);
        }
});

test("a snapshot carries the string, and a made-up one is dropped", () => {
    const bout = ready(1);
    string(bout, "jj");
    bout.f[0].chain = "jj";
    const sent = JSON.parse(JSON.stringify(snapshot(bout)));
    assert.equal(readSnapshot(sent).f[0].chain, "jj");
    for (const bad of ["constructor", "zzz", 7, null]) {
        sent[18][0][15] = bad;
        assert.equal(readSnapshot(sent).f[0].chain, "");
    }
});

// ------------------------------------------------------------------- styles

test("no combo is the start of another, and one press leads to one move", () => {
    const routes = {};
    for (const { name, keys, moves } of COMBOS) {
        assert.equal(keys.length, moves.length, name);
        for (const other of COMBOS)
            assert.ok(other.keys === keys || !other.keys.startsWith(keys), `${name} hides ${other.name}`);
        moves.forEach((move, i) => {
            const start = keys.slice(0, i + 1);
            assert.equal((routes[start] ??= move), move, `${start} is two moves`);
        });
    }
});

test("a crouching jab that is no combo's next press is still an uppercut", () => {
    const bout = ready(1);
    const { acts } = string(bout, "ju");
    assert.ok(acts.includes("upper"));
});

test("every fighter has a style, and its favourite combos exist", () => {
    for (const { id } of FROGS) {
        assert.ok(STYLES[id], id);
        for (const name of STYLES[id].combos)
            assert.ok(COMBOS.some((combo) => combo.name === name), name);
    }
});

/** What the CPU does as `id` in thirty bouts against an average fighter. */
function habits(id, level = 5) {
    const frog = FROGS.findIndex((f) => f.id === id);
    const seen = { frames: 0, gap: 0, shot: 0, block: 0, sweep: 0, air: 0, attack: 0, super: 0, combos: {}, won: 0 };
    for (let seed = 0; seed < 30; seed++) {
        const bout = make({ seed: seed * 977, frogs: { me: YOU, cpu: frog } });
        let last = "",
            n = bout.n;
        while (bout.phase !== "over") {
            stepBout(bout, [cpuMask(bout, 0, 5), cpuMask(bout, 1, level)]);
            const f = bout.f[1];
            for (const news of newsSince(bout, n)) {
                n = news.n;
                if (news.kind !== "combo" || news.side !== 1) continue;
                const { name } = COMBOS[news.x];
                seen.combos[name] = (seen.combos[name] ?? 0) + 1;
            }
            if (bout.phase !== "fight") continue;
            seen.frames++;
            seen.gap += Math.abs(bout.f[0].x - f.x);
            if (f.act !== last) {
                last = f.act;
                if (f.act === "special") seen.shot++;
                if (f.act === "block") seen.block++;
                if (f.act === "sweep") seen.sweep++;
                if (f.act === "flying") seen.air++;
                if (f.act === "super") seen.super++;
                if (["jab", "kick"].includes(f.act)) seen.attack++;
            }
        }
        if (bout.winner === 1) seen.won++;
    }
    for (const key of ["shot", "block", "sweep", "air", "attack", "super"])
        seen[key] /= seen.frames / 3600;
    seen.gap /= seen.frames;
    return seen;
}

test("each rival fights in their own way", () => {
    const of = Object.fromEntries(["pepe", "diamond", "rug", "moon", "bear"].map((id) => [id, habits(id)]));
    const most = (key) => Object.keys(of).reduce((a, b) => (of[a][key] >= of[b][key] ? a : b));
    assert.equal(most("block"), "diamond");
    assert.equal(most("sweep"), "rug");
    assert.equal(most("air"), "moon");
    assert.equal(most("shot"), "moon");
    assert.equal(most("attack"), "bear");
    assert.ok(of.diamond.super < of.pepe.super, "diamond hands hold");
    for (const id of ["diamond", "rug", "moon", "bear"]) {
        const [first] = Object.entries(of[id].combos).sort((a, b) => b[1] - a[1]);
        assert.ok(STYLES[id].combos.includes(first[0]), `${id} mostly lands ${first[0]}`);
    }
});

test("whatever their style, a rival gets harder with the streak", () => {
    for (const id of ["pepe", "diamond", "rug", "moon", "bear"]) {
        const easy = habits(id, 0).won,
            hard = habits(id, 9).won;
        assert.ok(hard >= easy + 8, `${id}: ${easy} then ${hard} of 30`);
    }
});
