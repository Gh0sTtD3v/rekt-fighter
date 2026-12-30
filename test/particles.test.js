import test from "node:test";
import assert from "node:assert/strict";
import { createEffects } from "../src/effects.js";
import { EMBER, SPARK, createParticles } from "../src/particles.js";

test("particles live as long as they were given, and no longer", () => {
    const particles = createParticles(50);
    particles.emit({ kind: SPARK, count: 10, colors: [0xffffff], life: 0.5 });
    assert.equal(particles.alive, 10);
    particles.update(0.4);
    assert.equal(particles.alive, 10);
    particles.update(0.2);
    assert.equal(particles.alive, 0);
    particles.dispose();
});

test("more particles than there is room for take the oldest one's place", () => {
    const particles = createParticles(20);
    particles.emit({ kind: EMBER, count: 75, colors: [0xff0000, 0x00ff00], life: 1 });
    assert.equal(particles.alive, 20);
    particles.dispose();
});

test("everything that happens in a bout can be shown, trails included", () => {
    for (const options of [{}, { few: true }, { calm: true }]) {
        const effects = createEffects(options);
        for (const kind of ["hit", "heavy", "ko", "block", "clash", "super", "bell", "land", "jump", "round", "time", "combo"])
            effects.show({ kind, side: 1, x: 0.5, y: 1 });
        const shots = ["green", "red", "gem", "rug", "rocket"].map((kind, i) => ({ side: i % 2, kind, dir: i % 2 ? -1 : 1, x: i, t: 3 }));
        const f = [{ act: "super", t: 12, x: 0, y: 0, face: 1 }, { act: "idle", t: 1, x: 1, y: 0, face: -1 }];
        for (let i = 0; i < 30; i++) effects.update(1 / 60, { shots, f });
        const { array } = effects.group.getObjectByName("particles").geometry.attributes.born.data;
        assert.ok(array.every(Number.isFinite));
        effects.dispose();
    }
});
