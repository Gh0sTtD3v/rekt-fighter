// Sparks, embers, smoke, shockwaves, flames and flares: one particle system,
// one draw call. A particle is written down once, when it is born; where it is
// after that (thrown, slowed by the air, pulled down) the graphics card works
// out from its age. So a thousand of them cost the game nothing a frame.
import * as THREE from "three";
import { MeshBasicNodeMaterial } from "three/webgpu";
import {
    Fn, If, abs, atan, attribute, cameraProjectionMatrix, cameraViewMatrix, clamp, cos, exp, float, length, max, mix, modelWorldMatrix,
    mrt, normalize, positionGeometry, pow, select, sin, smoothstep, uniform, varying, vec2, vec3, vec4,
} from "three/tsl";
import { hill } from "./materials.js";

export const [SPARK, EMBER, SMOKE, WAVE, FLAME, FLARE] = [0, 1, 2, 3, 4, 5];
/** Numbers a particle: born xyz+time, speed xyz+life, colour+kind, sizes+drag+fall, stretch+spin+seed+strength. */
const EACH = 20;

export function createParticles(most = 1200) {
    const clock = uniform(0);
    const numbers = new Float32Array(most * EACH);
    const store = new THREE.InstancedInterleavedBuffer(numbers, EACH, 1);
    store.setUsage(THREE.DynamicDrawUsage);
    const shape = new THREE.InstancedBufferGeometry();
    shape.setAttribute("position", new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
    shape.setIndex([0, 1, 2, 0, 2, 3]);
    ["born", "speed", "tint", "form", "way"].forEach((name, i) =>
        shape.setAttribute(name, new THREE.InterleavedBufferAttribute(store, 4, i * 4))
    );
    shape.instanceCount = most;

    const born = attribute("born", "vec4"),
        speed = attribute("speed", "vec4"),
        tint = attribute("tint", "vec4"),
        form = attribute("form", "vec4"),
        way = attribute("way", "vec4");
    const age = clock.sub(born.w);
    const part = clamp(age.div(max(speed.w, 1e-3)), 0, 1);

    const paint = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide });
    paint.fog = false;
    // Light adds to what is behind it, smoke covers it: with the colour
    // already weighed, alpha 0 does the one and alpha 1 the other.
    paint.blending = THREE.CustomBlending;
    paint.blendSrc = THREE.OneFactor;
    paint.blendDst = THREE.OneMinusSrcAlphaFactor;

    const height = varying(float(0), "particleHeight");
    paint.vertexNode = Fn(() => {
        const slow = exp(form.z.negate().mul(age)).toVar();
        const at = born.xyz.add(speed.xyz.mul(slow.oneMinus().div(max(form.z, 1e-3)))).toVar();
        at.y.subAssign(form.w.mul(age).mul(age).mul(0.5));
        // Smoke and embers wander.
        const loose = select(tint.w.lessThan(0.5).or(tint.w.greaterThan(2.5)), float(0), float(0.16)).mul(part);
        at.x.addAssign(sin(way.z.mul(40).add(age.mul(5))).mul(loose));
        at.y.assign(max(at.y.add(sin(way.z.mul(71).add(age.mul(4))).mul(loose).mul(0.6)), 0.02));
        const going = speed.xyz.mul(slow).toVar();
        going.y.subAssign(form.w.mul(age));
        const view = cameraViewMatrix.mul(modelWorldMatrix).mul(vec4(at, 1)).toVar();
        const across = cameraViewMatrix.mul(modelWorldMatrix).mul(vec4(going, 0)).xy.toVar();
        const pace = length(across);
        const size = mix(form.x, form.y, part.oneMinus().mul(part.oneMinus()).oneMinus()).toVar();
        // A spark lies along its way, the longer the faster; the rest turns.
        const turn = way.z.mul(6.283).add(way.y.mul(age));
        const ahead = select(way.x.greaterThan(0), normalize(across.add(vec2(1e-4, 0))), vec2(cos(turn), sin(turn))).toVar();
        const long = size.add(pace.mul(way.x));
        const p = positionGeometry.xy;
        const off = ahead.mul(p.x.mul(long)).add(vec2(ahead.y.negate(), ahead.x).mul(p.y.mul(size)));
        height.assign(at.y.add(off.y));
        const alive = age.greaterThanEqual(0).and(age.lessThan(speed.w));
        // The dead are a point, which is not drawn.
        view.xy.addAssign(select(alive, off, vec2(0)));
        return cameraProjectionMatrix.mul(view);
    })();

    const p = varying(positionGeometry.xy),
        f = varying(part),
        kind = varying(tint.w),
        colour = varying(tint.rgb),
        seed = varying(way.z),
        strength = varying(way.w);
    /** Light in rgb and how much it covers; in `solid` how much of it is there at all. */
    const solid = float(0).toVar("particleSolid");
    const looks = Fn(() => {
        const out = vec4(0).toVar();
        const r = length(p).toVar();
        const left = f.oneMinus().toVar();
        const there = float(0).toVar();
        // White hot at first, then its own colour.
        const heat = mix(colour, vec3(1), left.mul(left).mul(left).mul(0.7)).toVar();
        If(kind.lessThan(0.5), () => {
            there.assign(pow(max(abs(p.y).oneMinus(), 0), 2.5).mul(smoothstep(1, 0.55, p.x)).mul(smoothstep(-1, 0.6, p.x)).mul(left));
            out.rgb.assign(heat.mul(there));
        })
            .ElseIf(kind.lessThan(1.5), () => {
                there.assign(pow(max(r.oneMinus(), 0), 2.2).mul(left).mul(sin(seed.mul(50).add(f.mul(38))).mul(0.3).add(0.7)));
                out.rgb.assign(heat.mul(there));
            })
            .ElseIf(kind.lessThan(2.5), () => {
                const puff = hill(p.mul(0.11).add(vec2(seed.mul(7.3), seed.mul(3.1).sub(f.mul(0.06))))).toVar();
                const body = smoothstep(1, 0.15, r.add(puff.sub(0.5).mul(1.5))).mul(smoothstep(1, 0.75, r));
                there.assign(body.mul(smoothstep(0, 0.1, f)).mul(left).mul(smoothstep(0, 0.16, height)));
                // Lit from above, thick below.
                out.rgb.assign(colour.mul(p.y.mul(0.25).add(0.75)).mul(puff.add(0.5)).mul(there));
            })
            .ElseIf(kind.lessThan(3.5), () => {
                const torn = hill(vec2(atan(p.y, p.x).mul(0.32), seed.add(f.mul(0.2))));
                const band = pow(smoothstep(0.15, 0, abs(r.sub(0.84))), 2);
                there.assign(band.mul(torn.mul(1.1).add(0.35)).add(smoothstep(0.85, 0.3, r).mul(0.015)).mul(left).mul(left.mul(0.5).add(0.5)));
                out.rgb.assign(mix(colour, vec3(1), band.mul(left).mul(0.2)).mul(there));
            })
            .ElseIf(kind.lessThan(4.5), () => {
                const lick = hill(p.mul(0.09).add(vec2(seed.mul(5.7), seed.mul(9.1).sub(f.mul(0.16)))));
                const body = r.oneMinus().mul(1.3).mul(lick.add(0.45));
                there.assign(smoothstep(f.mul(0.8), f.mul(0.8).add(0.4), body));
                out.rgb.assign(mix(colour, vec3(1, 0.93, 0.75), there.mul(left).mul(left).mul(0.8)).mul(there).mul(left));
            })
            .Else(() => {
                const angle = atan(p.y, p.x);
                const rays = pow(abs(cos(angle.mul(3).add(seed.mul(9)))), 18).add(pow(abs(cos(angle.mul(5).add(seed.mul(23)))), 30).mul(0.7));
                const inside = max(r.oneMinus(), 0).toVar();
                there.assign(clamp(rays.mul(pow(inside, 2.2)).mul(0.8).add(pow(inside, 8).mul(2)), 0, 2).mul(left));
                out.rgb.assign(heat.mul(there));
            });
        // Only what is small and sharp has to stay so over a soft background.
        const fine = kind.lessThan(1.5);
        solid.assign(select(fine, clamp(there, 0, 1), float(0)));
        const smoke = kind.greaterThan(1.5).and(kind.lessThan(2.5));
        // Smoke: strength is how thick. Light: how bright, and it covers next
        // to nothing: with nothing at all three would not draw it.
        out.a.assign(select(smoke, there.mul(strength), clamp(there, 0, 1).mul(0.004)));
        out.rgb.mulAssign(strength);
        return out;
    })();
    paint.colorNode = looks;
    // The picture's soft focus and its mirrors go by what is behind; more
    // than 1 where a metal's share would be says: leave this alone.
    paint.mrtNode = mrt({ normal: vec4(0), velocity: vec4(0, 0, solid.mul(3), solid) });

    const mesh = new THREE.Mesh(shape, paint);
    mesh.name = "particles";
    mesh.frustumCulled = false;
    mesh.renderOrder = 5;

    const random = (range) => (Array.isArray(range) ? range[0] + Math.random() * (range[1] - range[0]) : range);
    const tone = new THREE.Color();
    let next = 0,
        quiet = 0;
    return {
        mesh,
        /** How many are in the air. */
        get alive() {
            let count = 0;
            for (let i = 0; i < numbers.length; i += EACH)
                if (clock.value - numbers[i + 3] < numbers[i + 7]) count++;
            return count;
        },
        /**
         * Let `count` go from a place. Every number may be a range [from, to].
         * They leave at `angle` (0 is right, in the plane of the bout) within
         * `spread` to either side.
         */
        emit({
            kind, count = 1, x = 0, y = 0, z = 0.2, wide = 0, colors, angle = 0, spread = Math.PI, speed: fast = 0, deep = 0.35,
            life = 0.4, size = 0.05, grow = 1, drag = 2, fall = 0, stretch = 0, spin = 0, strength: power = 1,
        }) {
            for (let n = 0; n < count; n++) {
                const o = (next++ % most) * EACH;
                const a = angle + (Math.random() * 2 - 1) * spread,
                    v = random(fast),
                    s = random(size),
                    lasts = random(life);
                tone.setHex(colors[n % colors.length]);
                numbers.set([
                    x + (Math.random() * 2 - 1) * wide, y + (Math.random() * 2 - 1) * wide, random(z), clock.value,
                    Math.cos(a) * v, Math.sin(a) * v, (Math.random() * 2 - 1) * v * deep, lasts,
                    tone.r, tone.g, tone.b, kind,
                    s, s * grow, random(drag), random(fall),
                    stretch, random(spin), Math.random(), random(power),
                ], o);
                quiet = Math.max(quiet, clock.value + lasts);
            }
            store.needsUpdate = true;
        },
        update(seconds) {
            clock.value += seconds;
            // A clock that runs for hours loses its fractions: start again
            // when nothing is in the air.
            if (clock.value > 240 && clock.value > quiet) {
                numbers.fill(0);
                store.needsUpdate = true;
                clock.value = quiet = 0;
            }
        },
        dispose() {
            shape.dispose();
            paint.dispose();
        },
    };
}
