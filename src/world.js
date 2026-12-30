// The Pit: a plaza in a city that trades all night. The skyline is a chart,
// its candles going up and down over the roofs. In front of it, a stage with
// a ticker along its edge, ropes, a bell nobody hears, a big screen and
// stands full of frogs. Behind the visitor, a golden statue of the OG.
// The shapes are made here from code; what they are made of, and the
// photographed night that lights them, is in src/materials.js and public/look.
//
//   npx oncyber look src/world.js createWorld --span 40
import * as THREE from "three";
import { MeshBasicNodeMaterial, MeshStandardNodeMaterial } from "three/webgpu";
import {
    equirectUV, float, fog, hash, instanceIndex, mix, mx_noise_float, normalView, normalize, positionLocal,
    positionView, positionViewDirection, positionWorld, pow, smoothstep, texture, time as shaderTime, uv, vec2, vec3,
} from "three/tsl";
import { createFighter, frogHead, sculpt } from "./fighters.js";
import { backdrop, crowdOf, hill, nightSky, panel, pavement, seeThrough, sliding, surface } from "./materials.js";
import { ARENA, STATUE } from "./round.js";

/** The stage: how far down the plaza, and how high its floor is. */
export const STAGE = { z: -8.2, y: 0.7, deep: 3.6 };

const UP = 0x18f08c,
    DOWN = 0xff3550,
    GOLD = 0xffc21a;
/** The haze: what every distance fades to, low over the ground and high up. */
const HAZE = new THREE.Color(0.018, 0.05, 0.052),
    ZENITH = new THREE.Color(0.0025, 0.006, 0.013);

function painted(w, h, paint) {
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const c = canvas.getContext("2d");
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = 4;
    const draw = () => {
        c.clearRect(0, 0, w, h);
        paint(c, w, h);
        texture.needsUpdate = true;
    };
    draw();
    return { texture, draw };
}
const FACE = '"Bangers", Impact, sans-serif';

function ticker() {
    const words = ["i didnt hear no bell", "GM", "WAGMI", "PEPE +420%", "NGMI", "BUY THE DIP", "REKT -99%", "HODL", "WEN MOON", "FEW UNDERSTAND"];
    return painted(4096, 64, (c, w, h) => {
        c.fillStyle = "#04120c";
        c.fillRect(0, 0, w, h);
        c.font = `46px ${FACE}`;
        c.textBaseline = "middle";
        const wide = words.map((t) => c.measureText(t).width);
        const gap = (w - wide.reduce((a, b) => a + b, 0)) / words.length;
        let x = gap / 2;
        words.forEach((text, i) => {
            c.fillStyle = /REKT|NGMI/.test(text) ? "#ff3550" : i % 3 === 0 ? "#ffc21a" : "#18f08c";
            c.fillText(text, x, h / 2 + 2);
            x += wide[i] + gap;
        });
    });
}

function bigScreen() {
    return painted(1024, 384, (c, w, h) => {
        const g = c.createLinearGradient(0, 0, 0, h);
        g.addColorStop(0, "#0b3a26");
        g.addColorStop(1, "#06150f");
        c.fillStyle = g;
        c.fillRect(0, 0, w, h);
        c.strokeStyle = "rgba(24,240,140,.16)";
        c.lineWidth = 2;
        for (let i = 1; i < 16; i++) {
            c.beginPath();
            c.moveTo((i * w) / 16, 0);
            c.lineTo((i * w) / 16, h);
            c.stroke();
        }
        for (let i = 1; i < 6; i++) {
            c.beginPath();
            c.moveTo(0, (i * h) / 6);
            c.lineTo(w, (i * h) / 6);
            c.stroke();
        }
        let y = 300,
            seed = 21;
        const next = () => ((seed = (seed * 48271) % 2147483647) % 1000) / 1000;
        for (let i = 0; i < 32; i++) {
            const to = Math.max(40, Math.min(340, y - (next() - 0.4) * 60));
            c.fillStyle = to < y ? "rgba(24,240,140,.5)" : "rgba(255,53,80,.5)";
            c.fillRect(i * 32 + 14, Math.min(y, to) - 14, 3, Math.abs(y - to) + 28);
            c.fillRect(i * 32 + 6, Math.min(y, to), 20, Math.max(4, Math.abs(y - to)));
            y = to;
        }
        c.textAlign = "center";
        c.textBaseline = "middle";
        c.lineJoin = "round";
        c.font = `190px ${FACE}`;
        c.lineWidth = 26;
        c.strokeStyle = "#04120c";
        c.strokeText("REKT FIGHTER", w / 2, 158);
        c.fillStyle = "#ffc21a";
        c.fillText("REKT FIGHTER", w / 2, 158);
        c.font = `74px ${FACE}`;
        c.lineWidth = 16;
        c.strokeText("i didnt hear no bell", w / 2, 306);
        c.fillStyle = "#f4ffe9";
        c.fillText("i didnt hear no bell", w / 2, 306);
    });
}

function windows() {
    return painted(128, 256, (c, w, h) => {
        c.fillStyle = "#0b1f1c";
        c.fillRect(0, 0, w, h);
        let seed = 77;
        const next = () => ((seed = (seed * 16807) % 2147483647) % 1000) / 1000;
        for (let y = 0; y < 20; y++)
            for (let x = 0; x < 8; x++) {
                const r = next();
                c.fillStyle = r > 0.82 ? "#ffd77a" : r > 0.7 ? "#2fae7c" : "#12302b";
                c.fillRect(x * 16 + 4, y * 12.8 + 4, 8, 6);
            }
    });
}

/** A neon word on a dark board. */
function sign(text, color, w) {
    const art = painted(512, 128, (c, cw, ch) => {
        c.fillStyle = "#050d0b";
        c.fillRect(0, 0, cw, ch);
        c.strokeStyle = color;
        c.lineWidth = 6;
        c.strokeRect(8, 8, cw - 16, ch - 16);
        c.font = `84px ${FACE}`;
        c.textAlign = "center";
        c.textBaseline = "middle";
        c.shadowColor = color;
        c.shadowBlur = 22;
        c.fillStyle = color;
        c.fillText(text, cw / 2, ch / 2 + 5, cw - 40);
    });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, w / 4), panel(art.texture, 2.6));
    return { mesh, art };
}

/**
 * `photo` is the photographed night (src/pipeline.js `readNight`). Without
 * it, as when the look command draws this file, the sky is plain.
 */
export function createWorld({ photo = null, phone = false } = {}) {
    const group = new THREE.Group();
    group.name = "the pit";
    const owned = [];
    const keep = (thing) => (owned.push(thing), thing);
    const art = [];
    const paint = (made) => {
        art.push(made);
        return keep(made.texture);
    };
    const solid = keep(surface());
    // What shines by itself, for the light it throws on everything else.
    const lamps = [];
    const lit = (mesh) => (lamps.push(mesh), mesh);
    const build = (sculpted, casts = true) => {
        const mesh = new THREE.Mesh(keep(sculpted.done()), solid);
        mesh.castShadow = casts;
        mesh.receiveShadow = true;
        group.add(mesh);
        return mesh;
    };

    // Light: the photographed night and the arena's own signs light it from
    // all round (`surroundings`). On top, the key over the visitor's shoulder,
    // which throws the shadows, and the chart's green from behind.
    const key = new THREE.DirectionalLight(0xffe2bd, 3.6);
    const from = new THREE.Vector3(5, 9, 8).normalize();
    key.castShadow = true;
    key.shadow.mapSize.setScalar(phone ? 1024 : 2048);
    key.shadow.bias = -0.0006;
    key.shadow.normalBias = 0.025;
    key.shadow.radius = phone ? 1.6 : 2.4;
    const view = key.shadow.camera;
    view.near = 1;
    view.far = 44;
    const rim = new THREE.DirectionalLight(0x8dffc6, 0.75);
    rim.position.set(-6, 7, -14);
    group.add(key, key.target, rim, rim.target);

    // The sky, and the ground under it.
    if (photo) {
        const sky = new THREE.Mesh(keep(new THREE.SphereGeometry(190, 48, 24)), keep(nightSky(photo, vec3(HAZE.r, HAZE.g, HAZE.b), vec3(ZENITH.r, ZENITH.g, ZENITH.b))));
        sky.frustumCulled = false;
        sky.renderOrder = 3;
        group.add(sky);
    }
    const ground = new THREE.Mesh(keep(new THREE.CircleGeometry(80, 40)), keep(pavement()));
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    ground.renderOrder = 1;
    group.add(ground);

    // The stage, its posts and ropes, and the ticker round its edge.
    const half = ARENA + 0.9,
        front = STAGE.z + STAGE.deep / 2,
        back = STAGE.z - STAGE.deep / 2;
    const stage = sculpt();
    stage.box(0x1c3a31, [0, STAGE.y / 2 - 0.02, STAGE.z], [half * 2, STAGE.y - 0.04, STAGE.deep]);
    stage.as("canvas").box(0x2f7a55, [0, STAGE.y - 0.02, STAGE.z], [half * 2 + 0.16, 0.04, STAGE.deep + 0.16]);
    stage.as("deck");
    for (let i = 0; i < 9; i++)
        stage.box(i % 2 ? 0x348860 : 0x2b6f4e, [(i - 4) * ((half * 2) / 9), STAGE.y + 0.004, STAGE.z], [(half * 2) / 9, 0.012, STAGE.deep]);
    for (const x of [-half + 0.1, half - 0.1]) {
        stage.as("leather").box(x < 0 ? UP : DOWN, [x, STAGE.y + 0.75, back + 0.12], [0.16, 1.5, 0.16]);
        stage.as("gold").ball(GOLD, [x, STAGE.y + 1.55, back + 0.12], 0.13);
    }
    stage.as("canvas");
    for (const y of [0.5, 0.9, 1.3])
        stage.tube(y === 0.9 ? 0xf4ffe9 : GOLD, [0, STAGE.y + y, back + 0.12], [0.026, half * 2 - 0.2, 0.026], [0, 0, Math.PI / 2]);
    // Steps up, either end.
    stage.as("concrete");
    for (const x of [-half - 0.5, half + 0.5])
        for (let i = 0; i < 3; i++)
            stage.box(0x25493c, [x + Math.sign(x) * (0.8 - i * 0.4), 0.11 + i * 0.22, STAGE.z], [0.42, 0.22, 1.6]);
    build(stage);
    const tape = paint(ticker());
    tape.wrapS = THREE.RepeatWrapping;
    tape.repeat.set(0.42, 1);
    const edge = lit(new THREE.Mesh(keep(new THREE.PlaneGeometry(half * 2, 0.42)), keep(sliding(panel(tape, 1.7)))));
    edge.position.set(0, STAGE.y - 0.3, front + 0.02);
    group.add(edge);

    // The bell, by the stage. It rings for every round; some never hear it.
    const stand = sculpt().as("wood");
    stand.box(0x3a2a18, [0, 0.9, 0], [0.12, 1.8, 0.12]);
    stand.box(0x3a2a18, [0.22, 1.78, 0], [0.56, 0.1, 0.12]);
    stand.box(0x3a2a18, [0, 0.05, 0], [0.7, 0.1, 0.6]);
    const post = build(stand);
    post.position.set(-half - 0.55, 0, front + 0.9);
    const brass = keep(sculpt(1.4).as("gold").cap(GOLD, [0, -0.26, 0], [0.24, 0.3, 0.24], [0, 0, 0], 0.5).ring(0xd9960c, [0, -0.26, 0], 0.24, 0.04, [Math.PI / 2, 0, 0]).ball(0x7a4a00, [0, -0.3, 0], 0.07).done());
    const bell = new THREE.Group();
    const metalBell = new THREE.Mesh(brass, solid);
    metalBell.castShadow = metalBell.receiveShadow = true;
    bell.add(metalBell);
    bell.position.set(post.position.x + 0.42, 1.72, post.position.z);
    group.add(bell);

    // The big screen over the stands.
    const screen = lit(new THREE.Mesh(keep(new THREE.PlaneGeometry(8.2, 3.08)), keep(panel(paint(bigScreen()), 1.5))));
    screen.position.set(0, 7.6, back - 6.6);
    group.add(screen);
    const frame = sculpt();
    frame.box(0x0c1a16, [0, 7.6, back - 6.75], [8.6, 3.45, 0.2]);
    frame.as("steel");
    for (const x of [-3.9, 3.9]) frame.box(0x14302a, [x, 3.9, back - 6.9], [0.4, 8, 0.4]);
    // The stands.
    frame.as("concrete");
    for (let row = 0; row < 4; row++)
        frame.box(row % 2 ? 0x19372e : 0x1f4539, [0, 0.35 + row * 0.35, back - 1.5 - row * 1.15], [19, 0.7 + row * 0.7, 1.15]);
    const stands = build(frame, false);
    stands.receiveShadow = false;
    stands.renderOrder = 2;

    // The crowd: one frog, many times.
    const seat = sculpt(0.4).as("cloth");
    seat.ball(0xffffff, [0, 0.12, 0], [0.24, 0.34, 0.3]);
    const body = keep(seat.done());
    const faceKit = sculpt(0.36);
    frogHead(faceKit, { skin: 0x5fae3a, shade: 0x47892a }, false, true);
    const faces = keep(faceKit.done());
    const rows = 4,
        across = 17,
        many = rows * across;
    // The stands are in the dark, so the two on the stage stand out.
    const dim = keep(surface({ color: 0x6c7d84, many: true }));
    const heads = new THREE.InstancedMesh(faces, dim, many),
        shirts = new THREE.InstancedMesh(body, dim, many);
    const crowd = [];
    const SHIRTS = [0x2f62d8, 0xe0572c, 0xffc21a, 0x6a2fb5, 0xeef2f8, 0xd11b46, 0x16a37a];
    const tint = new THREE.Color();
    for (let i = 0; i < many; i++) {
        const row = Math.floor(i / across),
            seatAt = i % across;
        const r = Math.abs(Math.sin(i * 12.9898) * 43758.5453) % 1;
        crowd.push({
            x: (seatAt - (across - 1) / 2) * 1.06 + (row % 2) * 0.4 + (r - 0.5) * 0.2,
            y: 0.7 + row * 0.7 + 0.32,
            z: back - 1.5 - row * 1.15,
            phase: r * 7,
            size: 0.88 + r * 0.24,
        });
        shirts.setColorAt(i, tint.setHex(SHIRTS[Math.floor(r * 97) % SHIRTS.length]));
        heads.setColorAt(i, tint.setRGB(0.78 + r * 0.22, 0.86 + ((r * 7) % 1) * 0.14, 0.8));
    }
    heads.frustumCulled = shirts.frustumCulled = false;
    heads.renderOrder = shirts.renderOrder = 1;
    group.add(heads, shirts);

    // The city, and the chart over it: a ring of candles round the plaza.
    const COUNT = 64;
    const roofs = keep(new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0));
    const glass = paint(windows());
    glass.wrapS = glass.wrapT = THREE.RepeatWrapping;
    // Curtain walls: dark glass that mirrors the sky, some rooms lit. Every
    // tower starts at another floor, so no two are alike.
    const facade = keep(crowdOf(new MeshStandardNodeMaterial({ color: 0x0b1416, roughness: 0.22, metalness: 0.55 })));
    const rooms = texture(glass, uv().mul(vec2(1, 1.6)).add(vec2(hash(instanceIndex).mul(8).floor().div(8), hash(instanceIndex.add(99)).mul(20).floor().div(20)))).rgb;
    facade.emissiveNode = pow(rooms, vec3(1.5)).mul(2.1);
    const city = new THREE.InstancedMesh(roofs, facade, COUNT);
    const stick = keep(
        (() => {
            const s = sculpt().as("neon");
            s.box(0xffffff, [0, 0, 0], [1, 1, 1]);
            s.box(0xffffff, [0, 0, 0], [0.12, 1.7, 0.12]);
            return s.done();
        })()
    );
    const candles = new THREE.InstancedMesh(stick, keep(surface({ color: 0x999999, many: true })), COUNT);
    const chart = [];
    let price = 15,
        seed = 4242;
    const next = () => ((seed = (seed * 48271) % 2147483647) % 10000) / 10000;
    const at = new THREE.Object3D();
    for (let i = 0; i < COUNT; i++) {
        const a = (i / COUNT) * Math.PI * 2 + 0.05;
        // It climbs across the view behind the stage, as it should.
        const drift = Math.sin(a) * 6;
        const to = Math.max(9, Math.min(27, price + (next() - 0.5) * 9 + (16 + drift - price) * 0.4));
        chart.push({ a, from: price, to, phase: next() * 6 });
        price = to;
        const tall = 5 + next() * 9;
        at.position.set(Math.sin(a) * 47, -0.5, -Math.cos(a) * 47);
        at.rotation.set(0, -a, 0);
        at.scale.set(4.1, tall, 4);
        at.updateMatrix();
        city.setMatrixAt(i, at.matrix);
        candles.setColorAt(i, tint.setHex(to >= chart[i].from ? UP : DOWN));
    }
    city.frustumCulled = candles.frustumCulled = false;
    city.renderOrder = candles.renderOrder = 2;
    group.add(city, candles);

    // The moon, which is where we are going, and stars.
    const lunar = keep(new MeshBasicNodeMaterial({ fog: false }));
    const seas = smoothstep(-0.15, 0.35, mx_noise_float(positionLocal.mul(0.34)).add(mx_noise_float(positionLocal.mul(1.1)).mul(0.35)));
    lunar.colorNode = mix(vec3(1.0, 0.86, 0.58), vec3(2.1, 1.9, 1.45), seas);
    const moon = new THREE.Mesh(keep(new THREE.CircleGeometry(7.5, 48)), backdrop(lunar));
    moon.position.set(-26, 40, -72);
    moon.lookAt(0, 2, 0);
    const glowing = keep(new MeshBasicNodeMaterial({ fog: false, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    glowing.colorNode = vec3(1, 0.92, 0.7);
    glowing.opacityNode = pow(uv().sub(0.5).length().mul(2).oneMinus().clamp(0, 1), 2.6).mul(0.3);
    const halo = new THREE.Mesh(keep(new THREE.CircleGeometry(26, 40)), seeThrough(glowing));
    halo.position.copy(moon.position).multiplyScalar(1.01);
    halo.lookAt(0, 2, 0);
    group.add(moon, halo);

    // The rig over the stage: a truss, lamps, and their light in the haze.
    const rig = sculpt().as("steel");
    const high = 8.1,
        hung = front + 0.5;
    for (const y of [0, 0.34]) rig.tube(0x8b979b, [0, high + y, hung], [0.045, 13, 0.045], [0, 0, Math.PI / 2]);
    for (let i = -13; i < 13; i++)
        rig.tube(0x8b979b, [i * 0.5 + 0.25, high + 0.17, hung], [0.02, 0.6, 0.02], [0, 0, i % 2 ? 0.97 : -0.97]);
    for (const x of [-6.5, 6.5]) rig.tube(0x8b979b, [x, high / 2, hung], [0.07, high, 0.07]);
    const air = keep(new MeshBasicNodeMaterial({ fog: false, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    const rimmed = pow(normalView.dot(positionViewDirection).abs(), 2.2);
    const drift = hill(positionWorld.xy.mul(vec2(0.07, 0.045)).add(vec2(shaderTime.mul(0.012), shaderTime.mul(-0.005)))).add(0.35);
    air.colorNode = vec3(0.85, 0.97, 0.9);
    air.opacityNode = rimmed.mul(pow(uv().y, 1.7)).mul(drift).mul(0.13);
    const cone = keep(new THREE.CylinderGeometry(0.12, 1.7, 8.2, 28, 1, true).translate(0, -4.1, 0));
    for (const [x, tilt] of [[-4.4, 0.3], [-1.5, 0.1], [1.5, -0.1], [4.4, -0.3]]) {
        rig.as("paint").tube(0x10181a, [x, high - 0.16, hung], [0.15, 0.3, 0.15], [0.35, 0, tilt]);
        rig.as("neon").tube(0xfff3d6, [x + Math.sin(tilt) * 0.16, high - 0.31, hung - 0.055], [0.12, 0.02, 0.12], [0.35, 0, tilt]);
        const beam = new THREE.Mesh(cone, seeThrough(air));
        beam.position.set(x, high - 0.3, hung);
        beam.rotation.set(0.35, 0, tilt);
        beam.renderOrder = 4;
        group.add(beam);
    }
    build(rig, false);

    // Neon, either side of the plaza and behind the visitor.
    for (const [text, color, w, x, y, z, turn] of [
        ["WAGMI", "#18f08c", 5, -11.6, 3.4, -4, 0.95],
        ["BUY HIGH SELL LOW", "#ff3550", 6, 11.8, 3.6, -3.4, -0.95],
        ["WEN MOON", "#ffc21a", 4.6, -11.8, 3, 6, 2.1],
        ["FEW", "#7ff3ff", 3.6, 11.9, 2.7, 4.6, -1.9],
        ["REKT CLUB", "#18f08c", 6, -3.4, 4.2, 15.4, Math.PI],
    ]) {
        const board = sign(text, color, w);
        art.push(board.art);
        keep(board.art.texture);
        keep(board.mesh.geometry);
        keep(board.mesh.material);
        board.mesh.position.set(x, y, z);
        board.mesh.rotation.y = turn;
        group.add(lit(board.mesh));
        const legs = sculpt().as("steel");
        for (const side of [-1, 1])
            legs.box(0x14302a, [side * w * 0.4, -y / 2 - w / 16, -0.06], [0.14, y - w / 8, 0.14]);
        legs.as("paint").box(0x0a1613, [0, 0, -0.07], [w + 0.16, w / 4 + 0.16, 0.1]);
        const held = build(legs);
        held.position.copy(board.mesh.position);
        held.rotation.y = turn;
    }

    // The statue: the OG in gold, with the eyes on.
    const statue = createFighter({ frog: 0, gold: true });
    for (let i = 0; i < 90; i++)
        statue.update(1 / 30, { act: "upper", t: 8, vx: 0, vy: 0, face: 1 });
    statue.root.rotation.y = Math.PI / 2 + 0.55;
    statue.root.scale.setScalar(1.7);
    // The back foot stands on the plinth, the other kicks off from it.
    statue.root.position.set(STATUE[0], 0.6, STATUE[1]);
    group.add(statue.root);
    keep(statue);
    const plinth = sculpt(1.6).as("concrete");
    plinth.tube(0x2b5647, [0, 0.16, 0], [1.25, 0.32, 1.25]);
    plinth.tube(0x3a705c, [0, 0.55, 0], [0.98, 0.5, 0.98]);
    plinth.as("gold").ring(GOLD, [0, 0.82, 0], 0.97, 0.05, [Math.PI / 2, 0, 0]);
    build(plinth).position.set(STATUE[0], 0, STATUE[1]);

    // Nobody has the typeface at the first line of this file: the words are
    // painted again once it has arrived.
    void document.fonts
        ?.load(`40px ${FACE}`)
        .then(() => art.forEach((made) => made.draw()))
        .catch(() => {});

    let time = 0,
        cheer = 0,
        swing = 0,
        turn = 0;
    function seats() {
        for (let i = 0; i < many; i++) {
            const c = crowd[i];
            const beat = Math.abs(Math.sin(time * (2.2 + cheer * 4) + c.phase));
            const up = c.y + beat * (0.05 + cheer * 0.42);
            at.position.set(c.x, up, c.z);
            at.rotation.set(0, 0, Math.sin(time * 1.7 + c.phase) * 0.06);
            at.scale.setScalar(c.size);
            at.updateMatrix();
            shirts.setMatrixAt(i, at.matrix);
            // Frogs look along +x as they are made; these look at the stage.
            at.position.y = up + 0.55 * c.size;
            at.rotation.set(0, -Math.PI / 2, 0);
            at.updateMatrix();
            heads.setMatrixAt(i, at.matrix);
        }
        heads.instanceMatrix.needsUpdate = shirts.instanceMatrix.needsUpdate = true;
    }
    function trade() {
        for (let i = 0; i < COUNT; i++) {
            const c = chart[i];
            const wave = Math.sin(time * 0.6 + c.phase) * 0.9;
            const from = c.from + 2,
                to = c.to + 2 + wave;
            at.position.set(Math.sin(c.a) * 52, (from + to) / 2, -Math.cos(c.a) * 52);
            at.rotation.set(0, -c.a, 0);
            at.scale.set(2.7, Math.max(0.7, Math.abs(to - from)), 1.4);
            at.updateMatrix();
            candles.setMatrixAt(i, at.matrix);
        }
        candles.instanceMatrix.needsUpdate = true;
    }
    trade();

    /**
     * The haze: thin near by, thicker with distance and close to the ground,
     * lit by the signs where it is looked at from low down.
     */
    const air2 = positionView.z.negate();
    const low = pow(float(Math.E), positionWorld.y.max(0).mul(-0.045));
    const haze = fog(
        mix(vec3(HAZE.r, HAZE.g, HAZE.b), vec3(0.03, 0.075, 0.062), low.mul(smoothstep(60, 10, positionWorld.xz.length()))),
        float(1).sub(pow(float(Math.E), air2.mul(low).mul(-0.0135)))
    );

    return {
        group,
        haze,
        /** The light that throws the shadows. */
        key,
        /** The night photo and everything here that shines, as a scene to light by. */
        surroundings() {
            const all = new THREE.Scene();
            const trash = [];
            if (photo) {
                const dome = new MeshBasicNodeMaterial({ side: THREE.BackSide });
                dome.colorNode = texture(photo, equirectUV(normalize(positionLocal))).level(0).rgb.mul(vec3(0.5, 0.62, 0.68));
                const shape = new THREE.SphereGeometry(200, 32, 16);
                trash.push(dome, shape);
                all.add(new THREE.Mesh(shape, dome));
            }
            for (const lamp of lamps) {
                const { emissiveMap, emissiveIntensity } = lamp.material;
                const shine = new MeshBasicNodeMaterial({ side: THREE.DoubleSide });
                shine.colorNode = texture(emissiveMap).rgb.mul(emissiveIntensity * 1.6);
                trash.push(shine);
                const copy = new THREE.Mesh(lamp.geometry, shine);
                copy.position.copy(lamp.position);
                copy.rotation.copy(lamp.rotation);
                all.add(copy);
            }
            all.userData.dispose = () => trash.forEach((t) => t.dispose());
            return all;
        },
        /** Keep the shadows sharp round (x, z), `span` metres either way. */
        shade(x, z, span) {
            if (view.right !== span) {
                view.left = view.bottom = -span;
                view.right = view.top = span;
                view.updateProjectionMatrix();
            }
            // In whole steps, or the edges crawl as the visitor walks.
            const grid = 0.5;
            key.target.position.set(Math.round(x / grid) * grid, 0.8, Math.round(z / grid) * grid);
            key.position.copy(key.target.position).addScaledVector(from, 22);
        },
        /** The crowd goes off, 0 to 1; it calms down by itself. */
        cheer(amount) {
            cheer = Math.max(cheer, amount);
        },
        ring() {
            swing = 1;
        },
        update(seconds) {
            time += seconds;
            cheer = Math.max(0, cheer - seconds * 0.55);
            swing = Math.max(0, swing - seconds * 0.6);
            bell.rotation.z = Math.sin(time * 16) * 0.5 * swing;
            tape.offset.x = (time * 0.025) % 1;
            edge.material.moved.value.x = (-seconds * 0.025 * half * 2) / tape.repeat.x;
            seats();
            // The chart is far away: every fourth frame is plenty.
            if (turn++ % 4 === 0) trade();
        },
        dispose() {
            heads.dispose();
            shirts.dispose();
            city.dispose();
            candles.dispose();
            owned.forEach((thing) => thing.dispose());
        },
    };
}


