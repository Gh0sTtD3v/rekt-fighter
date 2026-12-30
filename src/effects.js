// What flies on the stage: the projectiles, the coins a blow knocks loose, and
// what the particle system (particles.js) does for each thing that happens.
// All of it is made once and used again.
import * as THREE from "three";
import { MeshStandardNodeMaterial } from "three/webgpu";
import { sculpt } from "./fighters.js";
import { crowdOf, surface } from "./materials.js";
import { EMBER, FLAME, FLARE, SMOKE, SPARK, WAVE, createParticles } from "./particles.js";

const BITS = 90;
const GRAVITY = 13;

/** What each special throws, at the size it flies. */
export function createShot({ kind = "green" } = {}) {
    const s = sculpt();
    if (kind === "gem") {
        s.as("gem");
        s.gem(0x7ff3ff, [0, 0, 0], [0.24, 0.3, 0.24]);
        s.gem(0xe2fdff, [0.03, 0.05, 0.07], [0.15, 0.2, 0.15], [0.4, 0.3, 0]);
    } else if (kind === "rug") {
        s.as("cloth");
        for (let i = 0; i < 5; i++)
            s.box(i % 2 ? 0xffc21a : 0xc22a4a, [(i - 2) * 0.17, Math.sin(i * 1.3) * 0.05, 0], [0.18, 0.05, 0.62], [0, 0, Math.cos(i * 1.3) * 0.3]);
        s.tube(0xc22a4a, [0.46, 0.04, 0], [0.1, 0.62, 0.1], [Math.PI / 2, 0, 0]);
    } else if (kind === "rocket") {
        s.tube(0xf4f6fa, [0, 0, 0], [0.11, 0.42, 0.11], [0, 0, Math.PI / 2]);
        s.cone(0xff3550, [0.31, 0, 0], [0.11, 0.22, 0.11], [0, 0, -Math.PI / 2]);
        for (const t of [0, 1, 2, 3])
            s.box(0xff8a1c, [-0.19, Math.sin((t * Math.PI) / 2) * 0.13, Math.cos((t * Math.PI) / 2) * 0.13], [0.14, 0.09, 0.09]);
        s.as("neon").cone(0xffc21a, [-0.35, 0, 0], [0.08, 0.26, 0.08], [0, 0, Math.PI / 2]);
    } else {
        // A candle off the chart, lying on its side.
        const color = kind === "red" ? 0xff3550 : 0x18f08c;
        s.as("neon");
        s.box(color, [0, 0, 0], [0.52, 0.27, 0.27]);
        s.box(kind === "red" ? 0xffa0ac : 0xc4ffe2, [0, 0, 0], [0.98, 0.055, 0.055]);
    }
    const root = new THREE.Group();
    const geometry = s.done();
    const paint = surface();
    paint.flash.value = 0.04;
    const body = new THREE.Mesh(geometry, paint);
    body.castShadow = true;
    root.add(body);
    root.userData.dispose = () => {
        geometry.dispose();
        paint.dispose();
    };
    return root;
}

const [GOLD, PALE, ORANGE, RED, GREEN, MINT, ICE, WHITE, DUST] = [0xffb21a, 0xffe27a, 0xff6a14, 0xff2a48, 0x18f08c, 0xc4ffe2, 0x6fe9ff, 0xffffff, 0x7d9488];
/** What each projectile leaves behind it. */
const TRAILS = {
    green: { hot: GREEN, light: MINT },
    red: { hot: RED, light: 0xffa0ac },
    gem: { hot: ICE, light: WHITE },
    rug: { hot: GOLD, light: PALE, dust: true },
    rocket: { hot: ORANGE, light: PALE, fire: true },
};

/** `few`: a small graphics card. `calm`: a visitor who asked for less motion. */
export function createEffects({ few = false, calm = false } = {}) {
    const group = new THREE.Group();
    group.name = "effects";
    const shots = new Map();

    // Coins and chips of candle.
    const bitShape = new THREE.CylinderGeometry(0.07, 0.07, 0.025, 14);
    // How far each flew since the last frame, for the blur behind it.
    const flown = new THREE.InstancedBufferAttribute(new Float32Array(BITS * 3), 3);
    flown.setUsage(THREE.DynamicDrawUsage);
    bitShape.setAttribute("flown", flown);
    const bitPaint = crowdOf(new MeshStandardNodeMaterial({ roughness: 0.22, metalness: 0.8, emissive: 0x1c1608 }), "flown");
    const bits = new THREE.InstancedMesh(bitShape, bitPaint, BITS);
    bits.frustumCulled = false;
    bits.castShadow = true;
    const loose = Array.from({ length: BITS }, () => ({ life: 0, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, turn: 0, size: 1 }));
    const tint = new THREE.Color();
    for (let i = 0; i < BITS; i++) bits.setColorAt(i, tint.setHex(0xffc21a));
    let nextBit = 0;
    const particles = createParticles(few || calm ? 500 : 1200);
    group.add(bits, particles.mesh);
    const share = few || calm ? 0.5 : 1;
    // Flashes are not for everyone.
    const flash = calm ? 0.25 : 1;
    /** A burst of one kind; fewer of them where they cost too much. */
    const burst = (count, kind, x, y, colors, how) =>
        count > 0 && particles.emit({ kind, count: Math.max(1, Math.round(count * share)), x, y, colors, ...how });
    const sparks = (count, x, y, colors, angle, spread, fast, how) =>
        burst(count, SPARK, x, y, colors, {
            angle, spread, speed: [fast * 0.25, fast], life: [0.16, 0.5], size: [0.012, 0.024], grow: 0.5,
            drag: [2.5, 5], fall: 9, stretch: 0.045, strength: [5, 11], ...how,
        });
    const embers = (count, x, y, colors, how) =>
        burst(count, EMBER, x, y, colors, {
            angle: Math.PI / 2, spread: 1.6, speed: [0.4, 2.2], life: [0.5, 1.3], size: [0.018, 0.045], grow: 0.4,
            drag: 2.2, fall: [-0.7, 0.6], strength: [3, 7], ...how,
        });
    const smoke = (count, x, y, how) =>
        burst(count, SMOKE, x, y, [DUST], {
            z: [-0.25, 0.3], wide: 0.1, angle: Math.PI / 2, spread: 1.4, speed: [0.3, 1.1], life: [0.5, 1], size: [0.14, 0.24],
            grow: 2.4, drag: 3, spin: [-0.7, 0.7], strength: [0.25, 0.45], ...how,
        });
    const wave = (x, y, color, to, life, strength = 1.1) =>
        particles.emit({ kind: WAVE, x, y, z: 0.45, colors: [color], size: to * 0.12, grow: 1 / 0.12, life, strength: strength * flash });
    const flare = (x, y, color, size, life, strength = 2.2) =>
        particles.emit({ kind: FLARE, x, y, z: 0.5, colors: [color], size: size * 0.7, grow: 1.5, life, strength: strength * flash });
    // What a trail still owes since the last frame, by who leaves it.
    const owed = new Map();
    const due = (name, rate, seconds) => {
        const total = (owed.get(name) ?? 0) + rate * share * seconds;
        owed.set(name, total % 1);
        return Math.floor(total);
    };

    const random = (from, to) => from + Math.random() * (to - from);
    function spill(x, y, count, colors, force = 1, way = 0) {
        for (let n = 0; n < count; n++) {
            const i = nextBit++ % BITS;
            Object.assign(loose[i], {
                life: random(0.45, 0.95),
                x, y,
                z: random(0, 0.35),
                vx: random(-2.4, 2.4) * force + way * 2.2,
                vy: random(1.2, 5) * force,
                vz: random(-0.8, 1.8),
                turn: random(0, 6),
                size: random(0.7, 1.35),
            });
            bits.setColorAt(i, tint.setHex(colors[n % colors.length]));
        }
        if (bits.instanceColor) bits.instanceColor.needsUpdate = true;
    }
    const at = new THREE.Object3D();
    return {
        group,
        /** Something in the bout happened (round.js `newsSince`). */
        show({ kind, side, x, y }) {
            const way = side ? 1 : -1;
            const ahead = way > 0 ? 0 : Math.PI;
            if (kind === "hit") {
                flare(x, y, PALE, 0.42, 0.13);
                sparks(16, x, y, [GOLD, PALE, ORANGE], ahead, 0.95, 7);
                embers(4, x, y, [GOLD, ORANGE]);
                spill(x, y, 3, [0xffc21a, 0xffe27a], 0.8, way);
            } else if (kind === "heavy") {
                flare(x, y, PALE, 0.72, 0.18, 2.6);
                wave(x, y, GOLD, 0.95, 0.3);
                sparks(38, x, y, [GOLD, PALE, ORANGE], ahead, 1.15, 10.5);
                embers(12, x, y, [GOLD, ORANGE], { speed: [0.6, 3.2] });
                smoke(3, x, y, { angle: ahead, speed: [0.6, 1.8] });
                spill(x, y, 8, [0xffc21a, 0xffe27a, 0xff8a1c], 1.1, way);
            } else if (kind === "ko") {
                flare(x, y, 0xff7a5a, 1.25, 0.26, 2.4);
                wave(x, y, 0xffc0a8, 2.4, 0.5, 0.7);
                wave(x, y, RED, 1.6, 0.42, 1.5);
                sparks(90, x, y, [GOLD, RED, PALE, RED], ahead, 1.9, 14, { life: [0.3, 0.9] });
                embers(44, x, y, [RED, GOLD, ORANGE], { speed: [0.8, 4.5], life: [0.8, 1.9] });
                burst(10, FLAME, x, y, [ORANGE, RED], { wide: 0.15, speed: [0.6, 2.4], life: [0.25, 0.5], size: [0.2, 0.36], grow: 1.7, drag: 3, strength: [0.7, 1.3] });
                smoke(8, x, y, { speed: [0.6, 2.2], life: [0.8, 1.5], size: [0.2, 0.34] });
                spill(x, y, 26, [0xffc21a, 0xff3550, 0xffe27a, 0xff3550], 1.7, way);
            } else if (kind === "block") {
                // Off a shield, back at whoever threw it.
                wave(x, y, ICE, 0.55, 0.22, 1.8);
                sparks(12, x, y, [ICE, WHITE], Math.PI - ahead, 1.25, 4.5, { life: [0.1, 0.28] });
            } else if (kind === "clash") {
                flare(x, y, MINT, 0.8, 0.2, 2.2);
                wave(x, y, MINT, 1.1, 0.32);
                sparks(26, x, y, [GREEN, MINT], 0, 1, 9);
                sparks(26, x, y, [RED, 0xffa0ac], Math.PI, 1, 9);
                embers(14, x, y, [GREEN, RED], { speed: [0.6, 3] });
            } else if (kind === "super") {
                wave(x, 1, GREEN, 2.1, 0.45, 1.3);
                flare(x, 1, GREEN, 0.95, 0.24, 2);
                sparks(40, x, 0.15, [GREEN, MINT, GOLD], Math.PI / 2, 0.55, 9, { wide: 0.3, fall: 2, life: [0.3, 0.7] });
                embers(26, x, 0.4, [GREEN, GOLD], { wide: 0.35, fall: -2.2 });
                smoke(6, x, 0.1, { wide: 0.3, spread: Math.PI / 2, speed: [0.8, 2.2] });
            } else if (kind === "bell") {
                // Back on your feet: a pillar of gold.
                wave(x, y, GOLD, 2.6, 0.75, 1.1);
                wave(x, y, PALE, 1.6, 0.5, 0.6);
                flare(x, y, GOLD, 1.1, 0.4, 1.8);
                sparks(60, x, 0.1, [GOLD, PALE], Math.PI / 2, 0.5, 11, { wide: 0.3, fall: 3, life: [0.4, 0.9] });
                embers(40, x, 0.5, [GOLD, PALE], { wide: 0.5, fall: -1.6, life: [0.9, 1.9] });
                spill(x, y, 20, [0xffc21a, 0xffe27a], 1.5);
            } else if (kind === "land" || kind === "jump") {
                const much = kind === "land" ? 4 : 2;
                for (const angle of [0.18, Math.PI - 0.18])
                    smoke(much, x, 0.1, { wide: 0.05, angle, spread: 0.2, speed: [0.9, 2.2], drag: 4.5, size: [0.1, 0.17], life: [0.4, 0.75], strength: [0.35, 0.6] });
            }
        },
        /** The projectiles and the sparks as they are this frame. */
        update(seconds, bout) {
            const flying = new Set();
            for (const shot of bout?.shots ?? []) {
                const name = `${shot.side}:${shot.kind}`;
                flying.add(name);
                let mesh = shots.get(name);
                if (!mesh) {
                    mesh = createShot({ kind: shot.kind });
                    shots.set(name, mesh);
                    group.add(mesh);
                }
                mesh.visible = true;
                const y = { rug: 0.14, rocket: 1.32 }[shot.kind] ?? 0.95;
                mesh.position.set(shot.x, y, 0.1);
                mesh.rotation.set(
                    shot.kind === "rug" ? 0 : shot.t * 0.22,
                    shot.dir > 0 ? 0 : Math.PI,
                    shot.kind === "gem" ? shot.t * 0.1 : 0
                );
                const trail = TRAILS[shot.kind] ?? TRAILS.green;
                const x = shot.x - shot.dir * 0.4,
                    back = shot.dir > 0 ? Math.PI : 0;
                const behind = { angle: back, spread: 0.5, z: [-0.05, 0.25], wide: 0.09 };
                sparks(due(name + "s", 55, seconds), x, y, [trail.hot, trail.light], back, 0.45, 4, { wide: 0.1, fall: 3, z: [-0.05, 0.25] });
                embers(due(name + "e", 34, seconds), x, y, [trail.hot, trail.light], { ...behind, speed: [0.2, 1.4], life: [0.3, 0.8] });
                if (trail.fire)
                    burst(due(name + "f", 60, seconds), FLAME, x, y, [ORANGE, GOLD], { ...behind, wide: 0.03, spread: 0.2, speed: [1.5, 3], life: [0.14, 0.3], size: [0.09, 0.15], grow: 1.6, strength: [0.9, 1.7] });
                if (trail.fire || trail.dust)
                    smoke(due(name + "d", 16, seconds), x, y, { ...behind, speed: [0.3, 1], life: [0.4, 0.9], size: [0.09, 0.15] });
            }
            for (const [name, mesh] of shots) if (!flying.has(name)) mesh.visible = false;

            (bout?.f ?? []).forEach((f, side) => {
                if (f.act !== "super" || f.t <= 8 || f.t >= 32) return;
                // A rocket of a punch: fire, light and coins behind it.
                const x = f.x - f.face * 0.4,
                    y = 0.8 + f.y,
                    angle = f.face > 0 ? Math.PI : 0;
                burst(due(side + "f", 110, seconds), FLAME, x, y, [GREEN, GREEN, GOLD], { angle, spread: 0.5, wide: 0.24, speed: [1, 3], life: [0.18, 0.4], size: [0.12, 0.22], grow: 1.6, strength: [0.35, 0.75] });
                sparks(due(side + "s", 150, seconds), x, y, [GREEN, MINT, GOLD], angle, 0.4, 8, { wide: 0.35 });
                embers(due(side + "e", 70, seconds), x, y, [GREEN, GOLD], { angle, spread: 0.8, wide: 0.35 });
                spill(x, y, due(side + "c", 25, seconds), [0xffc21a], 0.6, -f.face * 0.8);
            });
            particles.update(seconds);

            for (let i = 0; i < BITS; i++) {
                const b = loose[i];
                const live = b.life > 0;
                flown.setXYZ(i, live ? b.vx * seconds : 0, live ? b.vy * seconds : 0, live ? b.vz * seconds : 0);
                if (live) {
                    b.life -= seconds;
                    b.vy -= GRAVITY * seconds;
                    b.x += b.vx * seconds;
                    b.y += b.vy * seconds;
                    b.z += b.vz * seconds;
                    if (b.y < 0.04) {
                        b.y = 0.04;
                        b.vy *= -0.45;
                    }
                    b.turn += seconds * 14;
                }
                at.position.set(b.x, b.y, b.z);
                at.rotation.set(b.turn, b.turn * 0.7, 0);
                at.scale.setScalar(b.life > 0 ? b.size * Math.min(1, b.life * 4) : 0);
                at.updateMatrix();
                bits.setMatrixAt(i, at.matrix);
            }
            bits.instanceMatrix.needsUpdate = flown.needsUpdate = true;
        },
        dispose() {
            for (const mesh of shots.values()) mesh.userData.dispose();
            bits.dispose();
            particles.dispose();
            [bitShape, bitPaint].forEach((t) => t.dispose());
        },
    };
}
