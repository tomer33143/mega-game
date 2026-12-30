import * as THREE from 'three';

/**
 * The magician (procedural, original): a big cheerful stage figure with a top hat, a curled
 * moustache, a cape with a gold lining and white gloves at the end of long sleeves. The
 * scene tells the gloves where to be; elbows and sleeves follow.
 */
export interface Magician {
  root: THREE.Group;
  /** Call every frame. `hands`: where the two gloves should be, in the scene's units. */
  pose: (
    time: number,
    dt: number,
    p: {
      hands: [THREE.Vector3, THREE.Vector3];
      /** Where he looks. */
      look: THREE.Vector3;
      wand: boolean;
      /** 0 calm … 1 delighted. */
      joy: number;
      /** How quickly the hands go to their place (per second). */
      speed: number;
    },
  ) => void;
  wandTip: (out: THREE.Vector3) => THREE.Vector3;
}

const std = (
  color: number,
  roughness = 0.6,
  extra: Partial<THREE.MeshStandardMaterialParameters> = {},
) => new THREE.MeshStandardMaterial({ color, roughness, ...extra });

const UP = new THREE.Vector3(0, 1, 0);

export function buildMagician(): Magician {
  const root = new THREE.Group();
  const skin = std(0xe0a47e, 0.55);
  const coat = std(0x2a1a5e, 0.5);
  const coatLight = std(0x4a31a0, 0.45);
  const capeOut = std(0x5c0f3a, 0.6, { side: THREE.DoubleSide });
  const gold = std(0xf2c14e, 0.3, { metalness: 0.55, emissive: 0x6b4300, emissiveIntensity: 0.5 });
  const shirt = std(0xf8f6ff, 0.7);
  const hair = std(0x1b1420, 0.6);
  const glove = std(0xffffff, 0.55);
  const felt = std(0x17112e, 0.45);
  const red = std(0xe0142f, 0.4);
  const add = (
    to: THREE.Object3D,
    geo: THREE.BufferGeometry,
    mat: THREE.Material,
    at: [number, number, number],
    set?: (m: THREE.Mesh) => void,
  ) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(...at);
    set?.(m);
    to.add(m);
    return m;
  };

  // The body: wide shoulders over the table, a shirt front, gold buttons.
  const profile = [
    [0.0, -1.2],
    [0.82, -1.2],
    [0.78, 0],
    [0.98, 0.9],
    [1.02, 1.25],
    [0.8, 1.55],
    [0.3, 1.72],
    [0, 1.72],
  ].map(([x, y]) => new THREE.Vector2(x, y));
  add(root, new THREE.LatheGeometry(profile, 40), coat, [0, 0, 0], (m) => (m.scale.z = 0.68));
  add(
    root,
    new THREE.CylinderGeometry(0.42, 0.18, 1.5, 24, 1, false),
    shirt,
    [0, 0.92, 0.36],
    (m) => m.scale.set(1, 1, 0.75),
  );
  for (const s of [-1, 1])
    add(root, new THREE.BoxGeometry(0.2, 1.5, 0.1), coatLight, [s * 0.36, 1, 0.62], (m) => {
      m.rotation.set(-0.12, s * 0.35, s * -0.2);
    });
  for (let i = 0; i < 3; i++)
    add(root, new THREE.SphereGeometry(0.045, 12, 10), gold, [0, 1.12 - i * 0.28, 0.68 - i * 0.02]);
  // Bow tie.
  for (const s of [-1, 1])
    add(root, new THREE.ConeGeometry(0.17, 0.34, 5), red, [s * 0.18, 1.6, 0.52], (m) => {
      m.rotation.z = (s * Math.PI) / 2;
      m.scale.z = 0.55;
    });
  add(root, new THREE.SphereGeometry(0.085, 14, 12), red, [0, 1.6, 0.55]);
  // The cape: down the back, with a tall collar round the head.
  add(
    root,
    new THREE.CylinderGeometry(0.72, 1.7, 3.2, 40, 1, true, Math.PI * 0.62, Math.PI * 0.76),
    capeOut,
    [0, 0.15, -0.1],
  );
  add(
    root,
    new THREE.CylinderGeometry(0.98, 0.5, 0.85, 32, 1, true, Math.PI * 0.6, Math.PI * 0.8),
    std(0xc8902c, 0.45, { side: THREE.DoubleSide, metalness: 0.35 }),
    [0, 1.95, -0.02],
  );

  // The head.
  const head = new THREE.Group();
  head.position.set(0, 2.22, 0.08);
  root.add(head);
  add(root, new THREE.CylinderGeometry(0.2, 0.24, 0.4, 16), skin, [0, 1.76, 0.04]);
  add(head, new THREE.SphereGeometry(0.56, 40, 32), skin, [0, 0.05, 0], (m) =>
    m.scale.set(0.92, 1.06, 0.92),
  );
  add(head, new THREE.SphereGeometry(0.4, 28, 22), skin, [0, -0.28, 0.08], (m) =>
    m.scale.set(0.95, 0.75, 0.95),
  );
  add(head, new THREE.SphereGeometry(0.125, 18, 14), std(0xe8967a, 0.5), [0, -0.06, 0.55]);
  for (const s of [-1, 1]) {
    add(head, new THREE.SphereGeometry(0.13, 16, 12), skin, [s * 0.52, 0, 0], (m) =>
      m.scale.set(0.5, 1, 0.8),
    );
    add(head, new THREE.SphereGeometry(0.14, 14, 12), hair, [s * 0.47, 0.13, -0.06], (m) =>
      m.scale.set(0.5, 1.4, 1.2),
    );
    // Rosy cheeks.
    add(
      head,
      new THREE.SphereGeometry(0.12, 14, 12),
      std(0xe98d78, 0.7),
      [s * 0.29, -0.16, 0.4],
      (m) => m.scale.set(1, 0.7, 0.45),
    );
  }
  add(
    head,
    new THREE.SphereGeometry(0.55, 28, 18, 0, Math.PI * 2, 0, Math.PI * 0.55),
    hair,
    [0, 0.12, -0.12],
  );
  // Eyes that follow the cups.
  const pupils: THREE.Group[] = [];
  const lids: THREE.Mesh[] = [];
  const brows: THREE.Mesh[] = [];
  for (const s of [-1, 1]) {
    const eye = new THREE.Group();
    eye.position.set(s * 0.2, 0.1, 0.42);
    head.add(eye);
    add(eye, new THREE.SphereGeometry(0.125, 24, 18), std(0xffffff, 0.25), [0, 0, 0], (m) =>
      m.scale.set(1, 1.15, 0.75),
    );
    const pupil = new THREE.Group();
    eye.add(pupil);
    add(pupil, new THREE.SphereGeometry(0.066, 18, 14), std(0x2d6b4f, 0.3), [0, 0, 0.062], (m) =>
      m.scale.set(1, 1, 0.55),
    );
    add(pupil, new THREE.SphereGeometry(0.036, 14, 12), std(0x080510, 0.15), [0, 0, 0.09]);
    add(
      pupil,
      new THREE.SphereGeometry(0.013, 8, 8),
      new THREE.MeshBasicMaterial({ color: 0xffffff }),
      [0.018, 0.024, 0.122],
    );
    pupils.push(pupil);
    lids.push(
      add(eye, new THREE.SphereGeometry(0.135, 20, 14), skin, [0, 0, 0], (m) =>
        m.scale.set(1.02, 1.17, 0.8),
      ),
    );
    brows.push(
      add(
        head,
        new THREE.CapsuleGeometry(0.035, 0.17, 6, 10),
        hair,
        [s * 0.21, 0.31, 0.47],
        (m) => {
          m.rotation.z = Math.PI / 2 - s * 0.02;
        },
      ),
    );
  }
  // The moustache curls up at its ends; a pointed little beard.
  for (const s of [-1, 1]) {
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, -0.2, 0.53),
      new THREE.Vector3(s * 0.15, -0.25, 0.52),
      new THREE.Vector3(s * 0.32, -0.24, 0.45),
      new THREE.Vector3(s * 0.43, -0.13, 0.4),
      new THREE.Vector3(s * 0.38, -0.05, 0.42),
    ]);
    add(head, new THREE.TubeGeometry(curve, 24, 0.042, 10), hair, [0, 0, 0]);
    add(head, new THREE.SphereGeometry(0.075, 14, 10), hair, [s * 0.08, -0.22, 0.52], (m) =>
      m.scale.set(1.5, 0.9, 0.7),
    );
  }
  add(head, new THREE.ConeGeometry(0.1, 0.3, 14), hair, [0, -0.62, 0.34], (m) => {
    m.rotation.x = Math.PI + 0.25;
  });
  const mouth = add(
    head,
    new THREE.SphereGeometry(0.11, 20, 14),
    std(0x5a0c1c, 0.4),
    [0, -0.36, 0.42],
    (m) => m.scale.set(1.3, 0.4, 0.4),
  );
  // The hat, a little to one side, with a star.
  const hat = new THREE.Group();
  hat.position.set(0.05, 0.42, -0.04);
  hat.rotation.set(-0.1, 0, -0.1);
  head.add(hat);
  add(hat, new THREE.CylinderGeometry(0.88, 0.88, 0.06, 44), felt, [0, 0, 0]);
  add(hat, new THREE.TorusGeometry(0.88, 0.035, 10, 48), gold, [0, 0, 0], (m) => {
    m.rotation.x = Math.PI / 2;
  });
  add(hat, new THREE.CylinderGeometry(0.62, 0.52, 0.95, 40), felt, [0, 0.49, 0]);
  add(hat, new THREE.CylinderGeometry(0.545, 0.53, 0.18, 40), red, [0, 0.13, 0]);
  const star = new THREE.Shape();
  for (let i = 0; i < 10; i++) {
    const r = i % 2 ? 0.065 : 0.15;
    const a = Math.PI / 2 + (i * Math.PI) / 5;
    star[i ? 'lineTo' : 'moveTo'](Math.cos(a) * r, Math.sin(a) * r);
  }
  add(
    hat,
    new THREE.ExtrudeGeometry(star, { depth: 0.04, bevelEnabled: false }),
    gold,
    [0, 0.52, 0.57],
  );

  // The arms: sleeve, sleeve, cuff and glove, stretched between points every frame.
  const arms = [-1, 1].map((s) => {
    const shoulder = new THREE.Vector3(s * 0.92, 1.3, 0.05);
    const upper = add(root, new THREE.CylinderGeometry(0.25, 0.3, 1, 18), coat, [0, 0, 0]);
    const lower = add(root, new THREE.CylinderGeometry(0.3, 0.22, 1, 18), coat, [0, 0, 0]);
    const elbow = add(root, new THREE.SphereGeometry(0.25, 16, 12), coat, [0, 0, 0]);
    add(root, new THREE.SphereGeometry(0.33, 18, 14), coat, [shoulder.x, shoulder.y, shoulder.z]);
    const hand = new THREE.Group();
    root.add(hand);
    add(hand, new THREE.CylinderGeometry(0.24, 0.24, 0.13, 20), shirt, [0, 0.36, 0]);
    add(hand, new THREE.TorusGeometry(0.3, 0.035, 8, 24), gold, [0, 0.44, 0], (m) => {
      m.rotation.x = Math.PI / 2;
    });
    add(hand, new THREE.SphereGeometry(0.21, 20, 16), glove, [0, 0.14, 0], (m) =>
      m.scale.set(1, 1, 0.8),
    );
    for (let f = 0; f < 4; f++)
      add(
        hand,
        new THREE.CapsuleGeometry(0.06, 0.2, 6, 10),
        glove,
        [-0.15 + f * 0.1, -0.06, 0.1],
        (m) => {
          m.rotation.x = -0.35;
        },
      );
    add(
      hand,
      new THREE.CapsuleGeometry(0.062, 0.14, 6, 10),
      glove,
      [-s * 0.23, 0.08, 0.06],
      (m) => {
        m.rotation.z = -s * 0.7;
      },
    );
    return { s, shoulder, upper, lower, elbow, hand, at: new THREE.Vector3(s * 1.6, 1, 1) };
  });
  // The wand, in the glove on the right of the screen.
  const wand = new THREE.Group();
  add(wand, new THREE.CylinderGeometry(0.035, 0.045, 1.25, 12), std(0x100c18, 0.3), [0, -0.5, 0]);
  add(wand, new THREE.CylinderGeometry(0.04, 0.036, 0.2, 12), glove, [0, -1.18, 0]);
  wand.rotation.set(-0.5, 0, 0.35);
  arms[1].hand.add(wand);
  const tip = new THREE.Object3D();
  tip.position.y = -1.28;
  wand.add(tip);

  root.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) o.castShadow = true;
  });

  const stretch = (m: THREE.Mesh, a: THREE.Vector3, b: THREE.Vector3) => {
    const d = b.clone().sub(a);
    m.position.copy(a).addScaledVector(d, 0.5);
    m.scale.y = d.length();
    m.quaternion.setFromUnitVectors(UP, d.normalize());
  };
  let started = false;
  let nextBlink = 2;
  let joyNow = 0;
  const turn = new THREE.Vector3();
  const gaze = new THREE.Vector3(0, 0, 4);

  return {
    root,
    wandTip: (out) => tip.getWorldPosition(out),
    pose(time, dt, p) {
      // The very first picture (even of a paused game) has the hands in their place.
      const k = started ? 1 - Math.exp(-dt * p.speed) : 1;
      started = true;
      joyNow += (p.joy - joyNow) * (1 - Math.exp(-dt * 6));
      root.position.y = Math.sin(time * 1.6) * 0.025 + joyNow * Math.abs(Math.sin(time * 5)) * 0.07;
      arms.forEach((a, i) => {
        const goal = root.worldToLocal(p.hands[i].clone());
        a.at.lerp(goal, k);
        // The elbow hangs out and a little down.
        const mid = a.shoulder
          .clone()
          .lerp(a.at, 0.5)
          .add(new THREE.Vector3(a.s * 0.42, 0.1, -0.15));
        // The glove hangs from the sleeve: mostly down, a little along the arm.
        turn.copy(mid).sub(a.at).normalize().lerp(UP, 0.45).normalize();
        a.hand.quaternion.setFromUnitVectors(UP, turn);
        const wrist = a.at.clone().addScaledVector(turn, 0.44);
        a.elbow.position.copy(mid);
        stretch(a.upper, a.shoulder, mid);
        stretch(a.lower, mid, wrist);
        a.hand.position.copy(a.at);
      });
      wand.visible = p.wand;
      gaze.lerp(p.look, 1 - Math.exp(-dt * 9));
      const local = root.worldToLocal(gaze.clone()).sub(head.position);
      const yaw = Math.atan2(local.x, Math.max(0.5, local.z));
      const pitch = Math.atan2(-local.y, Math.hypot(local.x, local.z));
      head.rotation.set(0.05 + pitch * 0.28 - joyNow * 0.12, yaw * 0.45, -yaw * 0.08);
      for (const e of pupils)
        e.position.set(
          Math.max(-0.05, Math.min(0.05, yaw * 0.07)),
          Math.max(-0.05, Math.min(0.04, -pitch * 0.06)),
          0,
        );
      const since = time - nextBlink;
      const shut = since > 0 && since < 0.16 ? Math.sin((since / 0.16) * Math.PI) : 0;
      if (since >= 0.16) nextBlink = time + 2.5 + ((time * 7.3) % 2.5);
      for (const l of lids) l.position.set(0, 0.17 * (1 - shut), -0.035 * (1 - shut));
      brows.forEach((b) => (b.position.y = 0.31 + joyNow * 0.07 + Math.sin(time * 0.9) * 0.008));
      mouth.scale.y = 0.4 + joyNow * 0.75;
      mouth.position.y = -0.36 - joyNow * 0.03;
    },
  };
}
