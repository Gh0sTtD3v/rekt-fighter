// How a frame is made. The scene is drawn once, in linear HDR, together with
// its normals and how far every pixel moved. From that:
//
//   ambient occlusion + contact shadows + screen-space reflections
//   -> temporal anti-aliasing -> depth of field -> motion blur
//   -> bloom -> ACES film curve -> grade, vignette, grain
//
// A phone draws `lite`: the same materials, light, shadow map, anti-aliasing,
// motion blur, bloom and film curve, without the passes that read the screen
// again and again. A computer that cannot keep up gets fewer pixels first,
// then `lite`.
import * as THREE from "three";
import { NodeUpdateType, PMREMGenerator, PostProcessing, RenderTarget } from "three/webgpu";
import {
    ACESFilmicToneMapping, HalfFloatType, SRGBColorSpace,
} from "three";
import {
    Break, Fn, If, Loop, clamp, colorToDirection, directionToColor, dot, float, getScreenPosition, getViewPosition, int, length,
    luminance, max, metalness, min, mix, mrt, normalView, normalize, output, pass, perspectiveDepthToViewZ, pow,
    reflect, roughness, rtt, sample, smoothstep, texture, toneMapping, uniform, uv, vec2, vec3, vec4,
    velocity, workingToColorSpace,
} from "three/tsl";
import { ao } from "three/addons/tsl/display/GTAONode.js";
import { bloom } from "three/addons/tsl/display/BloomNode.js";
import { gaussianBlur } from "three/addons/tsl/display/GaussianBlurNode.js";
import { traa } from "three/addons/tsl/display/TRAANode.js";
import { HDRLoader } from "three/addons/loaders/HDRLoader.js";
import { speckle as noise, tick, views } from "./materials.js";

const RAYS = 16;
/** Slower than this and the picture gives way: a fight is played on timing. */
const SLOW = 1 / 54;
/** One frame in ten later than this is a stutter, however quick the rest are. */
const LATE = 1 / 38;
/** Milliseconds a frame may keep the graphics card busy, of the 16.7 there are. */
const ROOM = 13.5;
/** A card that needs longer than this for a frame gets a rest on a fast screen.
 * A strong one takes 7 or so, nearly all of it waiting for the answer. */
const EASY = 11;
/** Pixels, once a card has shown that it cannot draw them all: 1920 by 1080. */
const PLENTY = 1920 * 1080;

/** Bloom sizes itself by the canvas; here it works from a picture half that. */
const shrink = (node) => {
    const own = node.setSize;
    return (w, h) => own.call(node, w / 2, h / 2);
};

/** The photographed night the scene is lit by, as a texture. */
export function readNight(bytes) {
    const { data: read, width, height } = new HDRLoader().parse(bytes);
    // The file starts at the top, a texture at the bottom.
    const data = new Uint16Array(read.length),
        row = width * 4;
    for (let y = 0; y < height; y++) data.set(read.subarray(y * row, (y + 1) * row), (height - 1 - y) * row);
    // One street lamp in it is brighter than the rest together: held back,
    // or it sparkles in everything that shines.
    const limit = THREE.DataUtils.toHalfFloat(40);
    for (let i = 0; i < data.length; i++) if (i % 4 < 3 && data[i] > limit) data[i] = limit;
    const night = new THREE.DataTexture(data, width, height, THREE.RGBAFormat, HalfFloatType);
    night.mapping = THREE.EquirectangularReflectionMapping;
    night.minFilter = night.magFilter = THREE.LinearFilter;
    night.wrapS = THREE.RepeatWrapping;
    night.needsUpdate = true;
    return night;
}

/** `surroundings` (a scene: the night and the arena's own lights) as image-based light. */
export function lightFrom(renderer, surroundings) {
    const maker = new PMREMGenerator(renderer);
    const target = maker.fromScene(surroundings, 0, 0.1, 400);
    maker.dispose();
    return target;
}

export function createPipeline({ renderer, scene, camera, layer, sun, phone = false, calm = false }) {
    // The anti-aliasing starts its history from a picture that may not have
    // been drawn yet. WebGPU copies nothing then; three's WebGL throws, and a
    // browser without WebGPU would never get past loading.
    const { backend } = renderer;
    if (backend.isWebGLBackend) {
        const copy = renderer.copyTextureToTexture;
        renderer.copyTextureToTexture = function (from, to, ...rest) {
            if (backend.get(from).renderTarget && backend.get(to).renderTarget) copy.call(this, from, to, ...rest);
        };
    }
    const shutter = uniform(0),
        focus = uniform(10),
        depthOfField = uniform(0),
        exposure = uniform(1.0),
        fade = uniform(0),
        light = uniform(new THREE.Vector3(0, 1, 0)),
        project = uniform(camera.projectionMatrix),
        unproject = uniform(camera.projectionMatrixInverse),
        near = uniform(camera.near),
        far = uniform(camera.far);
    // The lens without the anti-aliasing's jitter. Motion is measured against
    // it, and a material keeps the one it was first made with: so there is
    // one, set before the first frame, or the jitter itself counts as motion.
    const straight = new THREE.Matrix4();
    const size = { w: 1, h: 1, ratio: 1 };
    /** Scene light to what a screen shows: film curve, then a cool shadow and a warm light. */
    const develop = (rgb) => {
        const film = toneMapping(ACESFilmicToneMapping, exposure, vec4(rgb, 1)).rgb;
        const screen = workingToColorSpace(vec4(film, 1), SRGBColorSpace).rgb.toVar();
        const l = luminance(screen);
        const tint = mix(vec3(0.985, 1.012, 1.02), vec3(1.018, 1.0, 0.975), smoothstep(0.1, 0.8, l));
        return clamp(mix(vec3(l), screen, 1.08).mul(tint), 0, 1);
    };

    let graph = null;
    function build(lite) {
        const owned = [];
        const keep = (node) => (owned.push(node), node);
        const drawn = keep(pass(scene, camera, { samples: 0 }));
        drawn.setMRT(
            mrt({
                output,
                // How mirror-like a pixel is goes with its normal. The light
                // picture has no use for it but draws it all the same: three
                // keeps its shaders when the picture changes, and they only
                // fit the same set of buffers.
                normal: vec4(directionToColor(normalView), smoothstep(0.08, 0.55, roughness).oneMinus()),
                // Three looks for this very name: without it, it leaves the matrices
                // of whatever seems to stand still out of date.
                velocity: vec4(velocity, metalness, 1),
            })
        );
        const color = drawn.getTextureNode("output"),
            normal = drawn.getTextureNode("normal"),
            motion = drawn.getTextureNode("velocity"),
            depth = drawn.getTextureNode("depth");
        // A byte a channel is plenty for a direction, and half the traffic.
        drawn.getTexture("normal").type = THREE.UnsignedByteType;
        const faces = (at) => colorToDirection(normal.sample(at).rgb);
        const eye = (at) => getViewPosition(at, depth.sample(at).r, unproject);
        const away = (at) => perspectiveDepthToViewZ(depth.sample(at).r, near, far).negate();
        // Sparks and smoke mark their pixels (particles.js): they are in front
        // of the depth that is known there.
        const apart = (at) => smoothstep(1, 1.9, motion.sample(at).z).oneMinus();
        const half = [];
        // Once a frame, however many passes read it.
        const once = (node) => {
            node.updateBeforeType = NodeUpdateType.FRAME;
            return keep(node);
        };

        let lit = color;
        if (!lite) {
            const corners = keep(ao(depth, sample((at) => faces(at)), camera));
            corners.resolutionScale = 0.5;
            corners.radius.value = 0.42;
            corners.thickness.value = 0.7;
            corners.scale.value = 1.15;
            corners.samples.value = 5;
            const shut = corners.getTextureNode();

            /** Follow the mirrored ray through what is on the screen. */
            const mirrored = once(
                rtt(
                    Fn(() => {
                        const at = uv();
                        const n = normal.sample(at).toVar();
                        const found = vec4(0).toVar();
                        If(n.a.greaterThan(0.02), () => {
                            const from = eye(at).toVar();
                            const way = reflect(normalize(from), normalize(colorToDirection(n.rgb))).toVar();
                            const reach = float(16);
                            const start = noise().toVar();
                            const last = float(0).toVar(),
                                hit = float(0).toVar();
                            Loop({ start: int(0), end: int(RAYS), type: "int", condition: "<" }, ({ i }) => {
                                const t = float(i).add(start).add(0.35).div(RAYS).toVar();
                                const along = t.mul(t).mul(reach).toVar();
                                const point = from.add(way.mul(along)).toVar();
                                If(point.z.greaterThan(-0.1), () => { Break(); });
                                const place = getScreenPosition(point, project).toVar();
                                If(place.x.lessThan(0).or(place.x.greaterThan(1)).or(place.y.lessThan(0)).or(place.y.greaterThan(1)), () => { Break(); });
                                const behind = point.z.negate().sub(away(place)).toVar();
                                If(behind.greaterThan(0.02).and(behind.lessThan(along.sub(last).mul(1.6).add(0.25))), () => {
                                    hit.assign(along);
                                    Break();
                                });
                                last.assign(along);
                            });
                            If(hit.greaterThan(0), () => {
                                // Halve the last step until the spot is found.
                                const a = last.toVar(),
                                    b = hit.toVar();
                                Loop(4, () => {
                                    const mid = a.add(b).mul(0.5).toVar();
                                    const point = from.add(way.mul(mid)).toVar();
                                    const place = getScreenPosition(point, project);
                                    If(point.z.negate().greaterThan(away(place).add(0.02)), () => { b.assign(mid); }).Else(() => { a.assign(mid); });
                                });
                                const place = getScreenPosition(from.add(way.mul(b)), project).toVar();
                                const rim = min(min(place.x, place.x.oneMinus()), min(place.y, place.y.oneMinus()));
                                found.assign(vec4(min(color.sample(place).rgb, vec3(6)), smoothstep(0, 0.08, rim).mul(smoothstep(reach, reach.mul(0.5), b))));
                            });
                        });
                        return found;
                    })(),
                    1, 1, { type: HalfFloatType, depthBuffer: false }
                )
            );
            half.push(mirrored);

            lit = once(
                rtt(
                    Fn(() => {
                        const at = uv();
                        const base = color.sample(at).toVar();
                        const n = normal.sample(at).toVar();
                        const from = eye(at).toVar();
                        const facing = normalize(colorToDirection(n.rgb)).toVar();
                        // What glows is not darkened by the corner it is in.
                        const own = smoothstep(0.9, 2.5, luminance(base.rgb));
                        const closed = pow(clamp(shut.sample(at).r, 0, 1), 1.35);
                        // Far away the depth is too coarse to find corners in.
                        base.rgb.mulAssign(mix(closed, float(1), max(own, smoothstep(16, 34, from.z.negate()))));
                        // The last centimetres before a foot meets the floor,
                        // finer than a shadow map can hold.
                        If(dot(facing, light).greaterThan(0.05).and(from.z.greaterThan(-24)), () => {
                            const dark = float(0).toVar();
                            const start = noise(17).toVar();
                            Loop({ start: int(0), end: int(6), type: "int", condition: "<" }, ({ i }) => {
                                const along = float(i).add(start).add(0.2).div(6).mul(0.26).toVar();
                                const point = from.add(facing.mul(0.012)).add(light.mul(along)).toVar();
                                const behind = point.z.negate().sub(away(getScreenPosition(point, project)));
                                If(behind.greaterThan(0.012).and(behind.lessThan(0.2)), () => {
                                    dark.assign(along.div(0.26).oneMinus());
                                    Break();
                                });
                            });
                            base.rgb.mulAssign(dark.mul(0.55).mul(own.oneMinus()).oneMinus());
                        });
                        // Fresnel: a wet floor is a mirror at a low angle only.
                        const metal = clamp(motion.sample(at).z, 0, 1);
                        const front = clamp(dot(normalize(from).negate(), facing), 0, 1);
                        const shine = mix(float(0.04), float(0.65), metal);
                        const share = shine.add(shine.oneMinus().mul(pow(front.oneMinus(), 5))).mul(n.a).mul(apart(at));
                        const seen = mirrored.sample(at);
                        base.rgb.assign(mix(base.rgb, seen.rgb, share.mul(seen.a)));
                        return vec4(base.rgb, 1);
                    })()
                )
            );
        }

        const steady = keep(traa(lit, depth, motion, camera));
        steady._originalProjectionMatrix = straight;
        const still = steady.getTextureNode();

        let soft = null;
        const blurOf = (at) => smoothstep(focus.add(2.2), focus.add(9), away(at)).mul(depthOfField).mul(apart(at));
        if (!lite) {
            // Only what is behind the fighters goes soft, and they do not
            // smear into it: every pixel brings its own share along.
            const behind = once(rtt(Fn(() => {
                const share = blurOf(uv());
                return vec4(min(still.sample(uv()).rgb, vec3(8)).mul(share), share);
            })(), 1, 1, { type: HalfFloatType, depthBuffer: false }));
            half.push(behind);
            soft = keep(gaussianBlur(behind, null, 3)).getTextureNode();
        }
        // Light that spreads this wide needs few pixels.
        const bright = once(rtt(Fn(() => vec4(min(still.sample(uv()).rgb, vec3(20)), 1))(), 1, 1, { type: HalfFloatType, depthBuffer: false }));
        half.push(bright);
        const glow = keep(bloom(bright, 0.32, 0.55, 1.05));
        glow.setSize = shrink(glow);

        const finished = Fn(() => {
            const at = uv();
            const texel = vec2(1).div(vec2(still.size(int(0))));
            const now = still.sample(at).rgb.toVar();
            // Give back the edge that averaging frames takes off.
            const around = still.sample(at.add(vec2(texel.x, 0))).rgb
                .add(still.sample(at.sub(vec2(texel.x, 0))).rgb)
                .add(still.sample(at.add(vec2(0, texel.y))).rgb)
                .add(still.sample(at.sub(vec2(0, texel.y))).rgb).mul(0.25);
            now.assign(max(now.add(clamp(now.sub(around), -0.25, 0.25).mul(0.45)), vec3(0)));

            // Motion blur takes the fastest motion close by, so a fist blurs
            // past its own edge.
            const pace = motion.sample(at).xy.toVar();
            for (const [x, y] of lite ? [[0.008, 0], [-0.008, 0]] : [[0.007, 0], [-0.007, 0], [0, 0.012], [0, -0.012], [0.014, 0.01], [-0.014, -0.01]]) {
                const other = motion.sample(at.add(vec2(x, y))).xy.toVar();
                If(dot(other, other).greaterThan(dot(pace, pace)), () => { pace.assign(other); });
            }
            const streak = pace.mul(vec2(0.5, -0.5)).mul(shutter).toVar();
            const long = length(streak).toVar();
            streak.mulAssign(min(float(1), float(0.028).div(max(long, 1e-5))));
            If(long.greaterThan(0.0012), () => {
                const steps = lite ? 5 : 9;
                const sum = vec3(0).toVar();
                const start = noise(41);
                for (let i = 0; i < steps; i++)
                    sum.addAssign(min(still.sample(at.add(streak.mul(start.add(i).div(steps).sub(0.5)))).rgb, vec3(12)));
                now.assign(mix(now, sum.div(steps), smoothstep(0.0012, 0.004, long)));
            });
            if (soft) {
                const behind = soft.sample(at);
                now.assign(mix(now, behind.rgb.div(max(behind.a, 1e-3)), smoothstep(0, 0.6, blurOf(at)).mul(smoothstep(0, 0.05, behind.a))));
            }
            now.addAssign(glow.rgb);
            const shown = develop(now).toVar();
            const out = at.sub(0.5);
            shown.mulAssign(smoothstep(0.95, 0.35, length(out)).mul(0.3).add(0.7));
            shown.addAssign(noise(97).sub(0.5).mul(lite ? 0.008 : 0.016));
            return vec4(clamp(shown, 0, 1), 1);
        })();

        const post = new PostProcessing(renderer, finished);
        post.outputColorTransform = false;
        return {
            lite,
            post,
            resize() {
                const w = Math.max(1, Math.round((size.w * size.ratio) / 2)),
                    h = Math.max(1, Math.round((size.h * size.ratio) / 2));
                for (const target of half) target.setSize(w, h);
            },
            dispose() {
                post.dispose();
                for (const node of owned) {
                    node.renderTarget?.dispose();
                    node.dispose?.();
                }
            },
        };
    }

    // ---------------------------------------------------------- keeping pace

    // The steps down: a share of the pixels, and which graph.
    const steps = phone ? [[1, true], [0.82, true], [0.68, true]] : [[1, false], [0.82, false], [0.68, false], [0.82, true], [0.65, true]];
    const pace = { step: 0, took: [], first: 0, wait: 90, late: 0, rest: false, fixed: false };
    /** The share of the screen's pixels, each way, that a step draws. */
    const shareOf = (step) =>
        steps[step][0] * (step ? Math.min(1, Math.sqrt(PLENTY / (size.w * size.h * size.full * size.full || 1))) : 1);
    function setStep(step) {
        pace.step = step;
        const [, lite] = steps[step];
        if (!graph || graph.lite !== lite) {
            graph?.dispose();
            graph = build(lite);
        }
        fit();
    }
    function fit() {
        size.ratio = size.full * shareOf(pace.step);
        renderer.setPixelRatio(size.ratio);
        renderer.setSize(size.w, size.h, false);
        graph.resize();
    }
    /** Count frames that come late. First the card gets a rest, then less to draw. */
    function watch(seconds) {
        if (pace.fixed || seconds > 0.2 || seconds <= 0) return;
        if (pace.wait > 0) return void pace.wait--;
        pace.took.push(seconds);
        if (pace.took.length < 50) return;
        // The one in the middle, and the one that nine in ten are quicker than.
        pace.took.sort((a, b) => a - b);
        const usual = pace.took[25],
            slowest = pace.took[45];
        pace.took.length = 0;
        // Some other program can be the cause of one bad second, not of two.
        pace.late = slowest > LATE ? pace.late + 1 : 0;
        if (usual < SLOW && pace.late < 2) return;
        pace.late = 0;
        if (!pace.rest) {
            pace.rest = true;
            pace.wait = 30;
            return;
        }
        if (pace.step === steps.length - 1) {
            // All the way down and no faster: it is not the drawing that is
            // slow, or the screen is. Put the picture back and leave it.
            pace.fixed = true;
            if (usual > pace.first * 0.94) setStep(0);
            return;
        }
        pace.first ||= usual;
        pace.wait = 30;
        setStep(Math.min(steps.length - 1, pace.step + (usual > 1 / 32 ? 2 : 1)));
    }

    // ------------------------------------------------------------- a frame

    const eyeNow = new THREE.Matrix4(),
        eyeAt = new THREE.Vector3(),
        toLight = new THREE.Vector3();
    let cut = 3;
    let drawnAt;
    function draw(seconds) {
        camera.updateMatrixWorld();
        straight.copy(camera.projectionMatrix);
        velocity.setProjectionMatrix(straight);
        eyeNow.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
        // A new shot is not a fast camera.
        if (eyeAt.distanceTo(camera.position) > 1.2) cut = 2;
        eyeAt.copy(camera.position);
        views.last.value.copy(cut === 2 ? eyeNow : views.now.value);
        views.now.value.copy(eyeNow);
        toLight.copy(sun.position).sub(sun.target.position).normalize().transformDirection(camera.matrixWorldInverse);
        light.value.copy(toLight);
        // Half the frame is open shutter, whatever the frame rate.
        shutter.value = calm || cut > 0 || !(seconds > 0) ? 0 : Math.min(1.2, (0.5 / 60) / seconds) ;
        cut = Math.max(0, cut - 1);
        tick.value = (tick.value + 1) % 64;
        // three draws the scene once per screen refresh, and would show the
        // last picture to anyone who asks for a second one in between.
        const { nodeFrame } = renderer._nodes ?? {};
        if (nodeFrame && nodeFrame.frameId === drawnAt) nodeFrame.update();
        graph.post.render();
        drawnAt = nodeFrame?.frameId;
    }

    /** One frame, and wait until the card is done with it: 0 if that is not known. */
    async function whole() {
        const queue = renderer.backend.device?.queue;
        const from = performance.now();
        draw(1 / 60);
        if (!queue) return 0;
        const done = await Promise.race([
            queue.onSubmittedWorkDone().then(() => true),
            new Promise((r) => setTimeout(r, 400, false)),
        ]);
        return done ? performance.now() - from : 0;
    }
    /** Make every shader of the view there is now, while nobody is looking. */
    async function warm() {
        await whole();
    }
    /**
     * As `warm`, and choose the picture this machine can keep up with. The
     * camera has to be on the busiest view there is: a bout. It is one guess
     * from a few frames, so that loading stays short; `watch` corrects it.
     */
    async function settle() {
        // The first frames still make shaders: go on until two in a row take
        // as long, but not for longer than a visitor would wait. No answer by
        // then is no reason to take anything away.
        const until = performance.now() + 1800;
        let took = 0,
            before = 0;
        do {
            before = took;
            took = await whole();
        } while (!(took && before && Math.abs(took - before) < took * 0.15) && performance.now() < until);
        if (!took || !before) return;
        took = Math.min(took, before);
        pace.rest = took > EASY;
        // About two milliseconds stay whatever the size; the light picture
        // saves a fifth.
        const needs = (step) => 2 + (took - 2) * shareOf(step) ** 2 * (steps[step][1] && !phone ? 0.8 : 1);
        let step = 0;
        while (step < steps.length - 1 && needs(step) > ROOM) step++;
        if (step <= pace.step) return;
        setStep(step);
        await warm();
    }

    // Leaving: the last picture sinks into the dark, the avatar stays.
    let going = null;
    function leave(amount) {
        const { w, h, ratio } = size;
        if (!going) {
            const kept = new RenderTarget(Math.round(w * ratio), Math.round(h * ratio), { type: HalfFloatType, depthBuffer: false });
            // A few frames, for the anti-aliasing to settle on the new view.
            for (let i = 0; i < 4; i++) {
                if (i === 3) renderer.setRenderTarget(kept);
                // The passes draw once per tick of three's own clock.
                renderer._nodes?.nodeFrame.update();
                draw(0);
            }
            renderer.setRenderTarget(null);
            const alone = pass(scene, camera, { samples: 4 });
            const only = new THREE.Layers();
            only.set(layer);
            alone.setLayers(only);
            const shot = alone.getTextureNode();
            const post = new PostProcessing(renderer, Fn(() => {
                const one = shot.sample(uv()).toVar();
                const body = develop(one.rgb.div(max(one.a, 1e-3)));
                return vec4(mix(texture(kept.texture, uv()).rgb.mul(fade.oneMinus()), body, clamp(one.a, 0, 1)), 1);
            })());
            post.outputColorTransform = false;
            going = { kept, alone, post };
        }
        fade.value = amount;
        going.post.render();
    }

    return {
        /** The canvas, in CSS pixels, and the pixels a point the page allows. */
        resize(w, h, ratio) {
            size.w = w;
            size.h = h;
            size.full = ratio;
            if (!graph) setStep(0);
            else fit();
        },
        /** `blur` 0 to 1: how much of what is behind `distance` metres is out of focus. */
        aim(distance, blur) {
            focus.value = distance;
            depthOfField.value = blur;
        },
        render(seconds) {
            watch(seconds);
            draw(seconds);
        },
        leave,
        warm,
        settle,
        facts: () => ({ quality: steps[pace.step][1] ? "lite" : "full", scale: shareOf(pace.step), rest: pace.rest }),
        dispose() {
            graph?.dispose();
            going?.kept.dispose();
            going?.alone.dispose();
            going?.post.dispose();
        },
    };
}
