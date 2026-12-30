// Every sound in Rekt Fighter is made here: the plaza's hum, the beat of a
// bout, blows, blocks, the bell and the crowd. All of it goes into the
// runtime's one output (docs/games/sound.md): the page owns volume and mute.

const NAMES = ["press", "move", "round", "fight", "swing", "hit", "heavy", "block", "shot", "clash", "super", "bell", "ko", "time", "jump", "land", "win", "lose", "count", "best", "combo"];

/** `audio` is the session's sound output (`context.audio`); it may have no Web Audio. */
export function createSound(audio) {
    const ctx = audio?.context ?? null;
    const out = audio?.output ?? null;
    if (!ctx || !out) {
        const none = () => {};
        return { ...Object.fromEntries(NAMES.map((n) => [n, none])), beat: none, dispose: none };
    }
    const effects = ctx.createGain();
    effects.gain.value = 0.5;
    effects.connect(out);
    const bed = ctx.createGain();
    bed.gain.value = 0.14;
    bed.connect(out);
    const music = ctx.createGain();
    music.gain.value = 0.2;
    music.connect(out);

    const noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const data = noise.getChannelData(0);
    let seed = 1234567;
    for (let i = 0; i < data.length; i++) {
        seed = (seed * 1664525 + 1013904223) >>> 0;
        data[i] = (seed / 4294967296) * 2 - 1;
    }

    // The plaza: a crowd's murmur and the hum of a great many screens.
    const murmur = ctx.createBufferSource();
    murmur.buffer = noise;
    murmur.loop = true;
    const throat = ctx.createBiquadFilter();
    throat.type = "bandpass";
    throat.frequency.value = 520;
    throat.Q.value = 0.8;
    const sway = ctx.createOscillator();
    sway.frequency.value = 0.21;
    const depth = ctx.createGain();
    depth.gain.value = 140;
    sway.connect(depth).connect(throat.frequency);
    murmur.connect(throat).connect(bed);
    const hum = ctx.createOscillator();
    hum.type = "triangle";
    hum.frequency.value = 55;
    const humGain = ctx.createGain();
    humGain.gain.value = 0.5;
    hum.connect(humGain).connect(bed);
    const sources = [murmur, sway, hum];
    sources.forEach((s) => s.start());

    function tone(from, to, { at = 0, length = 0.2, level = 0.4, type = "square", into = effects } = {}) {
        if (!audio.audible) return;
        const start = ctx.currentTime + at;
        const osc = ctx.createOscillator();
        osc.type = type;
        osc.frequency.setValueAtTime(from, start);
        osc.frequency.exponentialRampToValueAtTime(Math.max(20, to), start + length);
        const gain = ctx.createGain();
        gain.gain.setValueAtTime(0.0001, start);
        gain.gain.exponentialRampToValueAtTime(level, start + 0.006);
        gain.gain.exponentialRampToValueAtTime(0.0001, start + length);
        osc.connect(gain).connect(into);
        osc.start(start);
        osc.stop(start + length + 0.03);
    }
    function rush(frequency, { at = 0, length = 0.12, level = 0.5, type = "bandpass", to = frequency, q = 1, into = effects } = {}) {
        if (!audio.audible) return;
        const start = ctx.currentTime + at;
        const src = ctx.createBufferSource();
        src.buffer = noise;
        const filter = ctx.createBiquadFilter();
        filter.type = type;
        filter.Q.value = q;
        filter.frequency.setValueAtTime(frequency, start);
        filter.frequency.exponentialRampToValueAtTime(Math.max(30, to), start + length);
        const gain = ctx.createGain();
        gain.gain.setValueAtTime(level, start);
        gain.gain.exponentialRampToValueAtTime(0.0001, start + length);
        src.connect(filter).connect(gain).connect(into);
        src.start(start, (start * 7.3) % 1.5);
        src.stop(start + length + 0.03);
    }
    function gong(at = 0, level = 0.4) {
        for (const [ratio, share] of [[1, 1], [2.01, 0.6], [2.98, 0.4], [4.2, 0.24]])
            tone(620 * ratio, 612 * ratio, { at, length: 1.5 / ratio + 0.3, level: level * share, type: "sine" });
    }
    const roar = (level, length = 1.3) => {
        rush(700, { length, level, to: 1100, q: 0.6 });
        rush(1500, { at: 0.05, length: length * 0.8, level: level * 0.5, to: 1000, q: 0.8 });
    };

    // The bout's beat: a bass line and a drum, one bar at a time.
    const BASS = [55, 55, 65.4, 55, 73.4, 55, 82.4, 73.4];
    let nextStep = 0,
        step = 0;

    return {
        press: () => tone(300, 420, { length: 0.06, level: 0.14 }),
        move: () => tone(520, 620, { length: 0.05, level: 0.1 }),
        round() {
            gong();
        },
        fight() {
            tone(392, 392, { length: 0.14, level: 0.2 });
            tone(784, 784, { at: 0.12, length: 0.34, level: 0.24 });
            roar(0.22, 0.8);
        },
        swing: () => rush(900, { length: 0.09, level: 0.16, to: 2200 }),
        hit() {
            rush(1300, { length: 0.08, level: 0.55, to: 500 });
            tone(210, 80, { length: 0.11, level: 0.42 });
        },
        heavy() {
            rush(900, { length: 0.17, level: 0.8, to: 220 });
            tone(170, 42, { length: 0.24, level: 0.65 });
        },
        /** A named combo: a run up the scale over the last blow. */
        combo() {
            [523.3, 659.3, 784, 1046.5].forEach((f, i) => tone(f, f * 1.01, { at: i * 0.045, length: 0.16, level: 0.2 }));
            roar(0.26, 0.9);
        },
        block() {
            rush(2600, { length: 0.05, level: 0.3 });
            tone(420, 300, { length: 0.07, level: 0.2, type: "triangle" });
        },
        shot() {
            tone(300, 1100, { length: 0.2, level: 0.22, type: "sawtooth" });
            rush(1200, { length: 0.18, level: 0.2, to: 3000 });
        },
        clash() {
            rush(3000, { length: 0.22, level: 0.45, to: 700 });
            tone(900, 200, { length: 0.2, level: 0.2 });
        },
        super() {
            tone(110, 1500, { length: 0.62, level: 0.34, type: "sawtooth" });
            rush(400, { length: 0.7, level: 0.55, to: 4200 });
            roar(0.3);
        },
        /** They didnt hear no bell. Everyone else did. */
        bell() {
            gong(0, 0.5);
            gong(0.22, 0.45);
            [392, 523.3, 659.3, 784].forEach((f, i) => tone(f, f, { at: 0.3 + i * 0.09, length: 0.3, level: 0.2 }));
            roar(0.5, 2);
        },
        ko() {
            rush(700, { length: 0.5, level: 0.95, to: 90, type: "lowpass" });
            tone(240, 30, { length: 0.8, level: 0.7, type: "sawtooth" });
            roar(0.45, 2);
        },
        time: () => gong(0, 0.4),
        jump: () => tone(190, 380, { length: 0.1, level: 0.12, type: "triangle" }),
        land: () => rush(260, { length: 0.07, level: 0.26, type: "lowpass" }),
        win() {
            [523.3, 659.3, 784, 1046.5, 1318.5].forEach((f, i) => tone(f, f, { at: i * 0.1, length: 0.34, level: 0.24 }));
            roar(0.4, 2);
        },
        lose: () => [392, 349.2, 311.1, 233.1].forEach((f, i) => tone(f, f * 0.98, { at: i * 0.17, length: 0.34, level: 0.24, type: "sawtooth" })),
        count: (n = 0) => tone(520 * Math.pow(2, Math.min(n, 14) / 12), 560 * Math.pow(2, Math.min(n, 14) / 12), { length: 0.07, level: 0.16 }),
        best: () => [784, 1046.5, 1568].forEach((f, i) => tone(f, f, { at: i * 0.08, length: 0.5, level: 0.22 })),
        /**
         * Keep the bout's beat going: call it every frame while one is on.
         * `heat` 0 to 1 opens it up as somebody runs out of health.
         */
        beat(heat = 0) {
            if (!audio.audible) return;
            const now = ctx.currentTime;
            if (nextStep < now - 0.4) nextStep = now + 0.05;
            while (nextStep < now + 0.16) {
                const at = nextStep - now;
                const i = step % 16;
                if (i % 2 === 0) {
                    const f = BASS[(step >> 1) % 8];
                    tone(f, f * 0.99, { at, length: 0.15, level: 0.5, type: "sawtooth", into: music });
                }
                if (i % 4 === 0) tone(130, 40, { at, length: 0.13, level: 0.9, type: "sine", into: music });
                if (i % 8 === 4) rush(1700, { at, length: 0.11, level: 0.45, into: music });
                if (i % 2 === 1 || heat > 0.5) rush(7000, { at, length: 0.03, level: 0.2 + heat * 0.15, type: "highpass", into: music });
                if (heat > 0.3 && i % 4 === 2) {
                    const lead = [440, 523.3, 587.3, 659.3][(step >> 2) % 4];
                    tone(lead, lead, { at, length: 0.1, level: 0.2 * heat, into: music });
                }
                step++;
                nextStep += 60 / (132 + heat * 14) / 4;
            }
        },
        dispose() {
            sources.forEach((s) => {
                try {
                    s.stop();
                } catch {
                    /* already stopped */
                }
            });
            [effects, bed, music].forEach((g) => g.disconnect());
        },
    };
}
