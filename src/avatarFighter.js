// The visitor's own Oncyber avatar as a fighter. It borrows the body the
// avatar kit loaded, puts gloves on it, bends its bones into the same poses
// the frogs fight in, and gives it back to the plaza afterwards.
//
// The frogs' poses are worked out in the plane of the fight (src/fighters.js,
// `createPoser`). An avatar takes the angles, not the places: a tall one and
// a short one both punch straight, and the hips sit wherever keeps the
// standing foot on the ground.
import * as THREE from "three";
import { createPoser, sculpt } from "./fighters.js";
import { surface } from "./materials.js";

const X = new THREE.Vector3(1, 0, 0),
    Y = new THREE.Vector3(0, 1, 0),
    Z = new THREE.Vector3(0, 0, 1),
    DOWN = new THREE.Vector3(0, -1, 0);
const clamp = (v, min, max) => Math.max(min, Math.min(max, v));

/** A boxing glove hanging from its wrist, thumb to the front. */
function gloveShape(color) {
    return sculpt(1.2)
        .as("leather")
        .ball(color, [0, -0.075, 0], [0.1, 0.115, 0.095])
        .ball(color, [0.075, -0.05, 0.03], [0.04, 0.065, 0.04])
        .tube(0xf4f4f4, [0, 0.035, 0], [0.068, 0.07, 0.068])
        .done();
}

/** Everything about a body that does not change: its bones and its lengths. */
function measure(avatar) {
    const { vrm, holder } = avatar;
    const bone = (name) => vrm.humanoid.getNormalizedBoneNode(name);
    avatar.rest();
    vrm.update(0);
    holder.updateWorldMatrix(true, true);
    const inverse = new THREE.Matrix4().copy(holder.matrixWorld).invert();
    const base = holder.position.y;
    // Metres over the soles, whatever the avatar's own units are.
    const at = (name) => {
        const node = bone(name);
        if (!node) return null;
        const p = node.getWorldPosition(new THREE.Vector3()).applyMatrix4(inverse);
        return p.multiplyScalar(holder.scale.y).setY(p.y + base);
    };
    const hips = at("hips"),
        leg = at("leftUpperLeg") ?? hips,
        knee = at("leftLowerLeg") ?? leg,
        ankle = at("leftFoot") ?? knee;
    // A model with its hips on the ground still bends at the legs.
    return {
        hip: leg.y,
        thigh: leg.distanceTo(knee),
        shin: knee.distanceTo(ankle),
        ankle: ankle.y,
    };
}

/**
 * `avatar` is the kit's (`kit.self`, or one of `kit.others`) and has to be a
 * loaded one. `glove` is the colour of its corner. Call `release()` before
 * the avatar is needed anywhere else, and before the kit is disposed.
 */
export function createAvatarFighter({ avatar, glove = 0xe8352e }) {
    const root = new THREE.Group();
    root.name = "avatar-fighter";
    const spin = new THREE.Group();
    const mount = new THREE.Group();
    // Avatars face +z, fighters +x.
    mount.rotation.y = Math.PI / 2;
    root.add(spin);
    spin.add(mount);

    const shape = gloveShape(glove);
    const paint = surface();
    const gloves = ["right", "left"].map((side) => {
        const group = new THREE.Mesh(shape, paint);
        group.castShadow = group.receiveShadow = true;
        root.add(group);
        return { side, group };
    });

    const poser = createPoser();
    let held = null,
        body = null,
        bones = {},
        flip = 1,
        lit = [],
        hands = [];

    function take() {
        const { vrm, holder } = avatar;
        if (!vrm || !holder) return false;
        if (held === holder) return true;
        letGo();
        avatar.manual = true;
        body = measure(avatar);
        held = holder;
        mount.add(holder);
        flip = vrm.meta?.metaVersion === "0" ? -1 : 1;
        bones = {};
        for (const name of [
            "hips", "spine", "chest", "upperChest", "neck", "head",
            ...["left", "right"].flatMap((side) =>
                ["Shoulder", "UpperArm", "LowerArm", "Hand", "UpperLeg", "LowerLeg", "Foot"].map(
                    (part) => side + part
                )
            ),
        ])
            bones[name] = vrm.humanoid.getNormalizedBoneNode(name);
        // Hands of every size fit the gloves: they are folded away in them.
        hands = ["left", "right"]
            .map((side) => vrm.humanoid.getRawBoneNode?.(`${side}Hand`))
            .filter(Boolean)
            .map((node) => ({ node, was: node.scale.clone() }));
        for (const { node } of hands) node.scale.multiplyScalar(0.02);
        // What glows when it is hit, and how it looks when it does not.
        const materials = new Set();
        holder.traverse((o) => {
            if (o.isMesh) for (const m of [o.material].flat()) materials.add(m);
        });
        lit = [...materials]
            .filter((m) => m?.emissive?.isColor)
            .map((material) => ({ material, was: material.emissive.clone() }));
        vrm.springBoneManager?.reset?.();
        return true;
    }

    /** Forget a body, giving it back when the avatar still wears it. */
    function letGo() {
        for (const { material, was } of lit) material.emissive.copy(was);
        lit = [];
        for (const { node, was } of hands) node.scale.copy(was);
        hands = [];
        if (!held) return;
        mount.remove(held);
        if (avatar.holder === held) {
            avatar.root.add(held);
            avatar.rest();
            avatar.manual = false;
            avatar.vrm.update(0);
            avatar.vrm.springBoneManager?.reset?.();
        }
        held = null;
    }

    // Every turn below is in the body's own frame: +z ahead, +y up, its left
    // at +x. A bone is told how it should lie there; what its parent already
    // did is taken off.
    const lies = {};
    const q = new THREE.Quaternion(),
        r = new THREE.Quaternion();
    const turn = (axis, angle) => new THREE.Quaternion().setFromAxisAngle(axis, angle);
    function lay(name, parent, lie) {
        lies[name] = lie;
        const node = bones[name];
        // A body without this bone passes its parent's turn on.
        if (!node) return void (lies[name] = lies[parent] ?? lie);
        q.copy(lie);
        if (parent) q.premultiply(r.copy(lies[parent]).invert());
        node.quaternion.set(q.x * flip, q.y, q.z * flip, q.w);
    }

    function draw() {
        const j = poser.joints();
        const drop = ([, first, , second]) =>
            body.thigh * Math.cos(first) + body.shin * Math.cos(second);
        const stand =
            Math.max(j.footA + drop(j.legA), j.footB + drop(j.legB)) + body.ankle;
        // Thrown or flat on its back, the pose says where the hips are.
        const thrown = clamp(Math.abs(j.turn) / 1.1, 0, 1);
        const hip = stand + (j.low - stand) * thrown;
        spin.position.set(j.hx, hip, 0);
        spin.rotation.z = j.turn;
        mount.position.set(0, -body.hip, 0);

        // The shoulder of the hand that is out goes with it.
        const twist = clamp((j.fistA - j.fistB) * 0.75, -0.75, 0.75);
        const lean = (share) =>
            turn(Y, twist * share).multiply(turn(X, j.lean * share));
        lay("hips", "", lean(0.35));
        lay("spine", "hips", lean(0.65));
        lay("chest", "spine", lean(0.9));
        lay("upperChest", "chest", lean(1));
        lay("neck", "upperChest", turn(X, j.lean * 0.6 + j.nod * 0.4));
        lay("head", "neck", turn(X, j.lean * 0.3 + j.nod));

        for (const [side, way, arm, leg, foot] of [
            ["right", 1, j.armA, j.legA, j.footA],
            ["left", -1, j.armB, j.legB, j.footB],
        ]) {
            const [, upper, , fore] = arm;
            const [, thigh, , shin] = leg;
            lay(`${side}Shoulder`, "upperChest", lies.upperChest);
            // From straight out to hanging down, then round in the plane.
            const hang = (angle, out) =>
                turn(X, -angle).multiply(turn(Z, way * (Math.PI / 2 - out)));
            lay(`${side}UpperArm`, `${side}Shoulder`, hang(upper, 0.24));
            lay(`${side}LowerArm`, `${side}UpperArm`, hang(fore, -0.16));
            lay(`${side}Hand`, `${side}LowerArm`, lies[`${side}LowerArm`]);
            const wide = turn(Z, -way * 0.07);
            lay(`${side}UpperLeg`, "hips", turn(X, -thigh).multiply(wide));
            lay(`${side}LowerLeg`, `${side}UpperLeg`, turn(X, -shin).multiply(wide));
            // On the ground a foot is flat, in the air it follows the shin.
            const up = clamp(foot / 0.3, 0, 1);
            lay(
                `${side}Foot`,
                `${side}LowerLeg`,
                turn(X, -shin * Math.max(up, thrown) + 0.35 * up * (1 - thrown))
            );
        }
    }

    const wrist = new THREE.Vector3(),
        elbow = new THREE.Vector3();
    function wearGloves() {
        const { humanoid } = avatar.vrm;
        const real = (name) =>
            humanoid.getRawBoneNode?.(name) ?? humanoid.getNormalizedBoneNode(name);
        for (const { side, group } of gloves) {
            const hand = real(`${side}Hand`),
                fore = real(`${side}LowerArm`);
            group.visible = !!hand && !!fore;
            if (!group.visible) continue;
            root.worldToLocal(hand.getWorldPosition(wrist));
            root.worldToLocal(fore.getWorldPosition(elbow));
            group.position.copy(wrist);
            group.quaternion.setFromUnitVectors(DOWN, wrist.sub(elbow).normalize());
        }
    }

    return {
        root,
        avatar,
        /** Light the whole body for a blink: it was hit. */
        flash: () => poser.flash(),
        /** As a frog's `update`; nothing is drawn while no avatar is loaded. */
        update(seconds, view, options) {
            root.visible = take();
            if (!root.visible) return;
            poser.update(seconds, view, options);
            root.rotation.y = poser.heading(view);
            draw();
            avatar.vrm.update(seconds);
            root.updateWorldMatrix(true, true);
            wearGloves();
            const glow = poser.glow * 0.75;
            for (const { material, was } of lit)
                material.emissive.setRGB(was.r + glow, was.g + glow, was.b + glow);
            paint.flash.value = glow;
        },
        /** Give the avatar back to the plaza. */
        release: letGo,
        dispose() {
            letGo();
            shape.dispose();
            paint.dispose();
        },
    };
}
