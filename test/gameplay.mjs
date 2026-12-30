// Start toe to toe, past the call: one press of Hit throws a jab.
import { INTRO, createBout, maskOf, stepBout } from "../src/round.js";

export const action = "hit";

function toeToToe() {
    const bout = createBout({
        id: "bout-0001",
        seed: 7,
        teams: [["self"], ["cpu"]],
    });
    for (let i = 0; i < INTRO; i++) stepBout(bout, [0, 0]);
    bout.f[0].x = -0.5;
    bout.f[1].x = 0.5;
    return bout;
}

export default function step(state = toeToToe(), input, seconds) {
    const frames = Math.max(1, Math.round(seconds * 60));
    for (let i = 0; i < frames; i++) stepBout(state, [maskOf(input), 0]);
    return state;
}
