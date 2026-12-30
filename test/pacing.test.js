import test from "node:test";
import assert from "node:assert/strict";
import { createPacer } from "../src/pacing.js";

/** Frames a second drawn on a screen of `rate`, once its rate is known. */
function drawn(rate, rest, late = () => 0) {
    const pacer = createPacer();
    let count = 0;
    for (let i = 1; i <= rate * 3; i++) {
        const due = pacer.due((i * 1000) / rate + late(i), rest);
        if (i > rate && due) count++;
    }
    return count / 2;
}

test("a card that keeps up draws at every refresh", () => {
    for (const rate of [60, 75, 144, 240]) assert.equal(drawn(rate, false), rate);
});

test("a card that needs rest gets a steady share of a fast screen's refreshes", () => {
    for (const [rate, wanted] of [[60, 60], [75, 75], [100, 100], [120, 60], [144, 72], [165, 82.5], [240, 60]])
        assert.ok(Math.abs(drawn(rate, true) - wanted) <= 1, `${rate} Hz drew ${drawn(rate, true)}`);
});

test("refreshes a little early or late do not skip a frame", () => {
    for (const rate of [60, 144, 240])
        assert.ok(drawn(rate, true, (i) => (i % 2 ? 0.4 : -0.4)) >= 58);
});
