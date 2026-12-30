// What everything is made of. One physically based material, `surface()`,
// covers every shape made in code: each corner of a shape carries its colour,
// its roughness and metalness, how much it glows, and which of eight scanned
// surfaces (public/look/surfaces.webp: normal and roughness maps) it wears.
// The maps are laid on from three sides, so no shape needs texture
// coordinates, and a whole fighter is still one draw call a limb.
import * as THREE from "three";
import { MeshBasicNodeMaterial, MeshStandardNodeMaterial } from "three/webgpu";
import {
    Fn, abs, attribute, cameraViewMatrix, clamp, diffuseColor, float, floor, fract, fwidth, int, max, metalness, min, mix,
    mrt, normalGeometry, normalViewGeometry, normalize, positionGeometry, positionWorld,
    pow, screenCoordinate, select, smoothstep, step, texture, transformNormalToView, uniform, vec2, vec3, vec4,
} from "three/tsl";

// The rows of surfaces.webp, top to bottom.
const [SKIN, LEATHER, JERSEY, DENIM, METAL, ASPHALT, CONCRETE, WOOD] = [0, 1, 2, 3, 4, 5, 6, 7];
const TILE = 256,
    LAYERS = 8;

/** map, repeats a metre, depth of the map, roughness, metalness, glow. */
const KINDS = {
    skin: [SKIN, 4, 0.3, 0.42, 0, 0],
    leather: [LEATHER, 3.4, 0.55, 0.3, 0, 0],
    cloth: [JERSEY, 6, 0.6, 0.86, 0, 0],
    denim: [DENIM, 5, 0.7, 0.8, 0, 0],
    fur: [DENIM, 7, 1.1, 0.88, 0, 0],
    canvas: [DENIM, 1.6, 0.45, 0.62, 0, 0],
    deck: [DENIM, 1.3, 0.16, 0.24, 0, 0],
    rubber: [CONCRETE, 3, 0.3, 0.6, 0, 0],
    gloss: [SKIN, 3, 0.05, 0.14, 0, 0],
    gem: [SKIN, 1, 0, 0.05, 0.1, 0.3],
    gold: [METAL, 1.6, 0.2, 0.24, 1, 0],
    steel: [METAL, 1.2, 0.35, 0.36, 1, 0],
    paint: [METAL, 0.8, 0.22, 0.42, 0.15, 0],
    concrete: [CONCRETE, 0.5, 0.6, 0.72, 0, 0],
    wood: [WOOD, 0.9, 0.5, 0.5, 0, 0],
    neon: [SKIN, 1, 0, 0.3, 0, 3.2],
};

/** The two attributes that say what `count` corners are made of. */
export function dress(geometry, kind) {
    const [map, repeat, depth, rough, metal, glow] = KINDS[kind];
    const { count } = geometry.attributes.position;
    const finish = new Float32Array(count * 4),
        wear = new Float32Array(count * 2);
    for (let i = 0; i < count; i++) {
        finish.set([map, repeat, rough, metal], i * 4);
        wear.set([depth, glow], i * 2);
    }
    geometry.setAttribute("finish", new THREE.BufferAttribute(finish, 4));
    geometry.setAttribute("wear", new THREE.BufferAttribute(wear, 2));
    return geometry;
}

// ------------------------------------------------------------ scanned maps

const maps = new THREE.DataArrayTexture(new Uint8Array(TILE * TILE * 4 * LAYERS).fill(128), TILE, TILE, LAYERS);
maps.wrapS = maps.wrapT = THREE.RepeatWrapping;
maps.minFilter = THREE.LinearMipmapLinearFilter;
maps.magFilter = THREE.LinearFilter;
maps.generateMipmaps = true;
maps.anisotropy = 4;
maps.needsUpdate = true;

/**
 * Unpack the picture surfaces.webp (its pixels, from renderer.js): normal x,
 * normal y and roughness side by side, a surface a row.
 */
export function loadSurfaces({ data: from, width }) {
    const to = maps.image.data;
    for (let row = 0; row < TILE * LAYERS; row++)
        for (let x = 0; x < TILE; x++)
            for (let part = 0; part < 3; part++)
                to[(row * TILE + x) * 4 + part] = from[(row * width + part * TILE + x) * 4];
    maps.needsUpdate = true;
}

/** Counts frames, for noise that the anti-aliasing averages away. */
export const tick = uniform(0);
/** Even noise over the screen in blocks of `size` pixels, another every frame. */
export const speckle = (n = 0, size = 1) => {
    const p = (size > 1 ? floor(screenCoordinate.xy.div(size)) : screenCoordinate.xy).add(tick.mul(5.588238).add(n));
    return fract(fract(p.dot(vec2(0.06711056, 0.00583715))).mul(52.9829189));
};

/**
 * A map laid on from three sides: which way it pushes the normal, and its
 * roughness. A pixel looks at one side a frame, the likelier the more it
 * faces that way; the anti-aliasing blends them, for a third of the price.
 */
const laid = Fn(([place, facing, layer]) => {
    const share = pow(abs(facing), vec3(4)).toVar();
    share.divAssign(share.x.add(share.y).add(share.z));
    // Two by two pixels look at the same side: a graphics card tells from
    // such a block how fine a map to use.
    const pick = speckle(5, 2).toVar();
    const onX = pick.lessThan(share.x),
        onY = pick.lessThan(share.x.add(share.y));
    const side = (v) => select(onX, v.zy, select(onY, v.xz, v.xy));
    const m = texture(maps, side(place)).depth(int(layer.add(0.5))).xyz.mul(2).sub(1).toVar();
    return vec4(select(onX, vec3(0, m.y, m.x), select(onY, vec3(m.x, 0, m.y), vec3(m.x, m.y, 0))), m.z);
});

/** Soft hills that repeat, 0 to 1, made once: for puddles and drifting haze. */
const hills = (() => {
    const N = 256,
        data = new Uint8Array(N * N);
    const wave = (x, y, cells, seed) => {
        const corner = (i, j) => {
            const v = Math.sin((((i % cells) + cells) % cells) * 127.1 + (((j % cells) + cells) % cells) * 311.7 + seed) * 43758.5453;
            return v - Math.floor(v);
        };
        const u = (x / N) * cells,
            v = (y / N) * cells;
        const i = Math.floor(u),
            j = Math.floor(v);
        const ease = (t) => t * t * t * (t * (t * 6 - 15) + 10);
        const a = ease(u - i),
            b = ease(v - j);
        return (corner(i, j) * (1 - a) + corner(i + 1, j) * a) * (1 - b) + (corner(i, j + 1) * (1 - a) + corner(i + 1, j + 1) * a) * b;
    };
    for (let y = 0; y < N; y++)
        for (let x = 0; x < N; x++)
            data[y * N + x] = 255 * (wave(x, y, 9, 1) * 0.62 + wave(x, y, 23, 5) * 0.25 + wave(x, y, 57, 9) * 0.13);
    const map = new THREE.DataTexture(data, N, N, THREE.RedFormat);
    map.wrapS = map.wrapT = THREE.RepeatWrapping;
    map.minFilter = THREE.LinearMipmapLinearFilter;
    map.magFilter = THREE.LinearFilter;
    map.generateMipmaps = true;
    map.needsUpdate = true;
    return map;
})();
export const hill = (at) => texture(hills, at).r;

// --------------------------------------------------- what else a pixel says

/** The view, this frame and the last, without the anti-aliasing's jitter. */
export const views = { now: uniform(new THREE.Matrix4()), last: uniform(new THREE.Matrix4()) };

/** How far a point of the world moved on the screen; three only knows it for single meshes. */
const slid = (moved = vec3(0)) => {
    const now = views.now.mul(vec4(positionWorld, 1)),
        last = views.last.mul(vec4(positionWorld.sub(moved), 1));
    return now.xy.div(now.w).sub(last.xy.div(last.w));
};
/** For many of one shape: `moved` is an instanced vec3, metres since the last frame. */
export function crowdOf(material, moved) {
    material.mrtNode = mrt({ velocity: vec4(moved ? slid(attribute(moved, "vec3")) : slid(), metalness, 1) });
    return material;
}
/** For a picture that slides over its panel: `moved.value`, metres since the last frame. */
export function sliding(material) {
    material.moved = uniform(new THREE.Vector3());
    material.mrtNode = mrt({ velocity: vec4(slid(material.moved), metalness, 1) });
    return material;
}
/** Glass, rings, beams: what is behind them keeps its own normal and motion. */
export function seeThrough(material) {
    material.mrtNode = mrt({ normal: vec4(0), velocity: vec4(0) });
    return material;
}
/** A solid that is only a picture (the sky): nothing reflects in it. */
export function backdrop(material) {
    material.mrtNode = mrt({ normal: vec4(0.5, 0.5, 1, 0), velocity: vec4(slid(), 0, 1) });
    return material;
}

// --------------------------------------------------------------- materials

/**
 * The material of everything that comes out of `sculpt()`. `flash` lights the
 * whole of it, `glow` adds to what glows already.
 */
export function surface({ color = 0xffffff, many = false, moved = null } = {}) {
    const material = new MeshStandardNodeMaterial({ color, vertexColors: true });
    const flash = uniform(0);
    const finish = attribute("finish", "vec4"),
        wear = attribute("wear", "vec2");
    // One of a crowd is small and out of focus: the map from the front will do.
    const map = many
        ? texture(maps, positionGeometry.zy.mul(finish.y)).depth(int(finish.x.add(0.5))).yxz.mul(2).sub(1).toVar()
        : laid(positionGeometry.mul(finish.y), normalize(normalGeometry), finish.x).toVar();
    const push = (many ? vec3(map.xy, 0) : map.xyz).mul(wear.x);
    const grain = many ? map.z : map.w;
    material.normalNode = many
        ? normalize(normalViewGeometry.add(push))
        : transformNormalToView(normalize(normalGeometry.add(push)));
    material.roughnessNode = clamp(finish.z.add(grain.mul(0.22)), 0.04, 1);
    material.metalnessNode = finish.w;
    material.emissiveNode = diffuseColor.rgb.mul(wear.y).add(flash);
    material.flash = flash;
    return many ? crowdOf(material, moved) : material;
}

/** A lit panel behind glass: a screen, a neon sign, a ticker. */
export function panel(map, gain, options = {}) {
    return new MeshStandardNodeMaterial({
        color: 0x050807,
        emissive: 0xffffff,
        emissiveMap: map,
        emissiveIntensity: gain,
        roughness: 0.18,
        metalness: 0,
        ...options,
    });
}

/** Wet paving under city light: slabs with worn edges, and puddles between them. */
export function pavement() {
    const material = new MeshStandardNodeMaterial();
    const at = positionWorld.xz;
    const slab = at.div(1.6);
    // Every other row lies half a slab along, as paving does.
    const row = floor(slab.y);
    const cell = vec2(slab.x.add(row.mod(2).mul(0.5)), slab.y);
    const inside = fract(cell).sub(0.5);
    const edge = float(0.5).sub(max(abs(inside.x), abs(inside.y)));
    const far = clamp(float(1).sub(max(fwidth(slab.x), fwidth(slab.y)).mul(6)), 0, 1);
    const joint = float(1).sub(smoothstep(0.004, 0.022, edge)).mul(far);
    const tone = fract(floor(cell.x).mul(12.9898).add(row.mul(78.233)).sin().mul(43758.5453));
    const map = texture(maps, at.mul(0.55)).depth(int(ASPHALT)).xyz.mul(2).sub(1).toVar();
    // Water stands where the ground is low.
    const low = hill(at.mul(0.0215)).sub(0.53).mul(1.7);
    const wet = smoothstep(0.02, 0.3, low.add(joint.mul(0.25)).sub(map.z.mul(0.12))).toVar();
    const bevel = vec2(
        step(abs(inside.y), abs(inside.x)).mul(inside.x.sign()),
        step(abs(inside.x), abs(inside.y)).mul(inside.y.sign())
    ).mul(joint).mul(0.35);
    const push = map.xy.mul(0.5).mul(far.mul(0.75).add(0.25)).add(bevel).mul(wet.oneMinus().mul(0.95).add(0.05));
    material.normalNode = cameraViewMatrix.mul(vec4(normalize(vec3(push.x, 1, push.y)), 0)).xyz;
    const dry = mix(vec3(0.052, 0.074, 0.074), vec3(0.092, 0.118, 0.112), tone).mul(map.z.mul(0.35).add(1));
    material.colorNode = dry.mul(joint.mul(-0.6).add(1)).mul(wet.mul(-0.55).add(1));
    material.roughnessNode = mix(clamp(map.z.mul(0.2).add(0.62), 0.3, 1), float(0.05), wet);
    material.metalnessNode = float(0);
    return material;
}

/**
 * The night over the city: the photographed sky the scene is lit by, sunk
 * into the haze that every distance in the scene fades to, with stars above.
 */
export function nightSky(photo, low, high) {
    const material = new MeshBasicNodeMaterial({ side: THREE.BackSide, fog: false, depthWrite: true });
    const way = normalize(positionWorld);
    const up = clamp(way.y, 0, 1);
    const across = vec2(way.x.atan(way.z.negate()).div(Math.PI * 2).add(0.5), way.y.asin().div(Math.PI).add(0.5));
    const clouds = texture(photo, across).level(0).rgb;
    const base = mix(low, high, pow(up, 0.55));
    const grid = way.mul(95);
    const cell = floor(grid);
    const chance = fract(cell.dot(vec3(12.9898, 78.233, 37.719)).sin().mul(43758.5453));
    const star = smoothstep(0.02, 0.22, fract(grid).sub(0.5).length()).oneMinus().mul(step(0.988, chance)).mul(smoothstep(0.08, 0.45, up));
    material.colorNode = vec4(base.add(min(clouds, vec3(2)).mul(vec3(0.035, 0.06, 0.075)).mul(smoothstep(0.3, 0.6, up))).add(star.mul(2.4)), 1);
    return backdrop(material);
}

// ------------------------------------------------------- what visitors bring

/**
 * An avatar arrives in whatever its maker painted it with, often a cartoon
 * material that ignores the light around it. Its colours, maps and cut-outs
 * go onto the same physical material as the rest, so it stands in the scene.
 */
export function physical(vrm) {
    const made = new Map();
    const convert = (old) => {
        if (made.has(old)) return made.get(old);
        let next = old;
        if (old.isOutline) {
            next = old;
            next.visible = false;
        } else if (!old.isMeshStandardMaterial) {
            next = new MeshStandardNodeMaterial({
                name: old.name,
                color: old.color?.clone() ?? 0xffffff,
                map: old.map ?? null,
                normalMap: old.normalMap ?? null,
                emissive: old.emissive?.clone() ?? 0x000000,
                emissiveMap: old.emissiveMap ?? null,
                emissiveIntensity: old.emissiveIntensity ?? 1,
                roughness: 0.68,
                metalness: 0,
                transparent: old.transparent,
                opacity: old.opacity,
                alphaTest: old.alphaTest,
                side: old.side,
                depthWrite: old.depthWrite,
                vertexColors: old.vertexColors,
            });
            if (old.normalScale) next.normalScale.copy(old.normalScale);
        }
        if (next.transparent) seeThrough(next);
        made.set(old, next);
        return next;
    };
    vrm.scene.traverse((o) => {
        if (!o.isMesh) return;
        o.material = Array.isArray(o.material) ? o.material.map(convert) : convert(o.material);
        o.castShadow = o.receiveShadow = true;
        // Where its bones were a frame ago. Three makes this for the first of
        // two alike and then misses it on the second.
        if (o.isSkinnedMesh) o.skeleton.previousBoneMatrices ??= new Float32Array(o.skeleton.boneMatrices);
    });
    if (vrm.materials) vrm.materials = vrm.materials.map((m) => made.get(m) ?? m);
    // Expressions that tint a material go on tinting the one that is worn.
    for (const expression of vrm.expressionManager?.expressions ?? [])
        for (const bind of expression._binds ?? [])
            if (bind.material && made.has(bind.material) && bind.material.color) {
                const next = made.get(bind.material);
                if (next[bind.type]) bind.material = next;
            }
    return vrm;
}

/** Name tags and the like, made by a kit: they are lit pictures, not mirrors. */
export function adopt(root) {
    root.traverse((o) => {
        for (const material of [o.material ?? []].flat())
            if (!material.mrtNode && !material.isMeshStandardMaterial) {
                (material.transparent ? seeThrough : backdrop)(material);
                material.needsUpdate = true;
            }
    });
}
