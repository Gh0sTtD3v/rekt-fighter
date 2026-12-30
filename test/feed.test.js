// What spectators are sent: small enough for the room, exact enough to watch,
// and never trusted.
import assert from "node:assert/strict";
import { test } from "node:test";
import { LINE, SPAN, createRecorder, createReplay, readLine } from "../src/feed.js";
import { BITS, INTRO, cpuMask, createBout, snapshot, stepBout } from "../src/round.js";

const ids = { me: "fG7hK2mPq", you: "Zx81-_abc" };
const make = (seed = 5) =>
    createBout({ id: "bout-0001", seed, format: "duel", teams: [["me"], ["you"]], seconds: 30 });
/** Every line of a whole bout, with the busiest hands there could be. */
function record(seed, hands) {
    const lines = [],
        bout = make(seed);
    const recorder = createRecorder({ publish: (line) => lines.push(line), who: (id) => ids[id] });
    while (bout.phase !== "over") {
        const masks = hands(bout);
        recorder.step(bout, masks);
        stepBout(bout, masks);
    }
    recorder.over(bout);
    return { lines, bout };
}
const cpu = (bout) => [cpuMask(bout, 0, 7), cpuMask(bout, 1, 7)];

test("every line fits what the room takes, however fast the hands", () => {
    const wild = (bout) => [0, 1].map((side) => (bout.frame * 73 + side * 31 + (bout.frame >> 2) * 17) & 255);
    for (const hands of [cpu, wild])
        for (const line of record(9, hands).lines) {
            assert.ok(line.length <= LINE, `${line.length} characters`);
            assert.match(line, /^[ -~]+$/);
            assert.ok(readLine(line, "t1"), "reads back");
        }
});

test("a line carries the bout, who is fighting, and what they pressed", () => {
    const bout = make();
    for (let i = 0; i < INTRO + 20; i++) stepBout(bout, [BITS.right, BITS.left]);
    bout.f[0].chain = "jk";
    bout.off = ["you"];
    let line = "";
    const recorder = createRecorder({ publish: (text) => (line = text), who: (id) => ids[id] });
    const start = structuredClone(snapshot(bout));
    const masks = Array.from({ length: SPAN }, (_, i) => [i > 4 ? BITS.hit : BITS.right, i > 9 ? BITS.down | BITS.kick : 0]);
    for (const held of masks) {
        recorder.step(bout, held);
        stepBout(bout, held);
    }
    const read = readLine(line, "t1");
    assert.deepEqual(read.held, masks);
    assert.deepEqual(read.bout.teams, [[ids.me], [ids.you]]);
    assert.deepEqual(read.bout.off, [ids.you]);
    assert.equal(read.bout.f[0].chain, "jk");
    assert.deepEqual(snapshot(read.bout)[18], start[18]);
});

test("a whole bout plays out from its lines, even with some of them lost", () => {
    for (const lost of [0, 7]) {
        const { lines, bout } = record(21, cpu);
        const replay = createReplay("t1");
        let i = 0;
        for (let frame = 0; frame < 60 * 400 && replay.bout?.phase !== "over"; frame++) {
            if (frame % SPAN === 0 && i < lines.length) {
                if (!lost || i % lost !== 3 || i === lines.length - 1) replay.push(lines[i]);
                i++;
            }
            replay.update(1 / 60);
        }
        assert.equal(replay.bout.phase, "over");
        assert.equal(replay.bout.winner, bout.winner);
        assert.deepEqual(replay.bout.wins, bout.wins);
    }
});

test("what is not a line is refused, and a broken one harms nobody", () => {
    for (const bad of [null, 7, "", "1", "2" + "a".repeat(100), "1" + " ".repeat(400), "1<script>"])
        assert.equal(readLine(bad, "t1"), null);
    const { lines } = record(3, cpu);
    const line = lines[5];
    for (let at = 1; at < line.length; at++)
        for (const c of [" ", "~", "M"]) {
            const read = readLine(line.slice(0, at) + c + line.slice(at + 1), "t1");
            if (!read) continue;
            for (const held of read.held) stepBout(read.bout, held);
            for (const f of read.bout.f) assert.ok(Number.isFinite(f.x) && Number.isFinite(f.y));
        }
    const replay = createReplay("t1");
    assert.equal(replay.push("nonsense"), false);
    replay.update(1);
    assert.equal(replay.bout, null);
});
