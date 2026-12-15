import * as THREE from 'three';

/**
 * The poker dealer (procedural, original): a casino dealer in a white shirt,
 * waistcoat and bow tie, with a sculpted face (eyes with iris and eyelids that
 * blink, brows, nose, ears, lips) and hands. Two clearly different looks drawn
 * 50/50 per poker session:
 *  - male: short side-parted dark hair, light stubble, black waistcoat, red bow tie;
 *  - female: long auburn waves over the shoulders, bangs, lashes, red lips, gold
 *    earrings, burgundy waistcoat with a gold bow tie.
 * Returns the parts the scene animates (head turns, the dealing arm, blinking).
 */
export interface DealerRig {
  root: THREE.Group;
  head: THREE.Group;
  /** [left, right] shoulder pivots. */
  arms: THREE.Group[];
  /** Call every frame with the scene time in seconds. */
  blink: (time: number) => void;
}

const std = (
  color: number,
  roughness = 0.6,
  extra: Partial<THREE.MeshStandardMaterialParameters> = {},
) => new THREE.MeshStandardMaterial({ color, roughness, ...extra });

export function buildDealer(female: boolean, low: boolean): DealerRig {
  const root = new THREE.Group();
  const skin = new THREE.MeshPhysicalMaterial({
    color: female ? 0xe3a582 : 0xc68a62,
    roughness: 0.55,
    sheen: 0.4,
    sheenColor: new THREE.Color(0xffd6c0),
  });
  const shirt = std(0xf7f7fa, 0.75);
  const vest = std(female ? 0x5a0f24 : 0x15151c, 0.45, { metalness: 0.05 });
  const tie = std(female ? 0xd9a520 : 0xc8102e, 0.35, { metalness: female ? 0.6 : 0 });
  const hair = std(female ? 0x6b2e14 : 0x1a1410, 0.7);
  const gold = std(0xf2c14e, 0.25, { metalness: 0.9 });

  // --- body: shirt torso (lathe for shoulders → waist), waistcoat, collar, buttons ----------
  const torsoProfile = [
    [0.0, -0.25],
    [0.44, -0.25],
    [0.46, 0.2],
    [0.5, 0.7],
    [0.52, 0.9],
    [0.42, 1.02],
    [0.16, 1.1],
    [0.0, 1.1],
  ].map(([x, y]) => new THREE.Vector2(x, y));
  const torso = new THREE.Mesh(new THREE.LatheGeometry(torsoProfile, 32), shirt);
  torso.scale.z = 0.72;
  const vestMesh = new THREE.Mesh(
    new THREE.LatheGeometry(
      torsoProfile.slice(0, 5).map((v) => new THREE.Vector2(v.x + 0.012, v.y)),
      32,
      Math.PI * 0.62,
      Math.PI * 1.76,
    ),
    vest,
  );
  vestMesh.scale.z = 0.74;
  vestMesh.rotation.y = Math.PI;
  for (let i = 0; i < 3; i++) {
    const b = new THREE.Mesh(new THREE.SphereGeometry(0.022, 10, 8), gold);
    b.position.set(0, 0.62 - i * 0.18, 0.355 - i * 0.004);
    root.add(b);
  }
  const collar = new THREE.Mesh(new THREE.TorusGeometry(0.15, 0.035, 8, 24), shirt);
  collar.rotation.x = Math.PI / 2;
  collar.position.y = 1.08;
  collar.scale.z = 0.8;
  const bow = new THREE.Group();
  for (const s of [-1, 1]) {
    const wing = new THREE.Mesh(new THREE.ConeGeometry(0.075, 0.16, 4), tie);
    wing.rotation.z = (s * Math.PI) / 2;
    wing.position.x = s * 0.08;
    bow.add(wing);
  }
  bow.add(new THREE.Mesh(new THREE.SphereGeometry(0.03, 10, 8), tie));
  bow.position.set(0, 1.03, 0.2);
  // Name badge.
  const badge = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.05, 0.01), gold);
  badge.position.set(female ? -0.2 : 0.2, 0.78, 0.34);
  badge.rotation.y = female ? -0.25 : 0.25;

  // --- neck & head --------------------------------------------------------------------------
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.12, 0.22, 16), skin);
  neck.position.y = 1.16;
  const head = new THREE.Group();
  head.position.y = 1.5;
  const skull = new THREE.Mesh(new THREE.SphereGeometry(0.3, 40, 32), skin);
  skull.scale.set(0.86, 1.08, 0.94);
  const jaw = new THREE.Mesh(new THREE.SphereGeometry(0.22, 32, 24), skin);
  jaw.scale.set(female ? 0.92 : 1.02, 0.85, 0.95);
  jaw.position.set(0, -0.12, 0.04);
  head.add(skull, jaw);
  if (!female) {
    // Light stubble: a slightly darker shell over the jaw.
    const stubble = new THREE.Mesh(
      new THREE.SphereGeometry(0.223, 32, 24, 0, Math.PI * 2, Math.PI * 0.45, Math.PI * 0.4),
      std(0x7b5a48, 0.9, { transparent: true, opacity: 0.35 }),
    );
    stubble.scale.copy(jaw.scale);
    stubble.position.copy(jaw.position);
    head.add(stubble);
  }
  // Nose.
  const nose = new THREE.Mesh(new THREE.ConeGeometry(0.04, 0.12, 12), skin);
  nose.rotation.x = Math.PI / 2 + 0.35;
  nose.position.set(0, -0.02, 0.285);
  const noseTip = new THREE.Mesh(new THREE.SphereGeometry(0.032, 12, 10), skin);
  noseTip.position.set(0, -0.05, 0.31);
  head.add(nose, noseTip);
  // Ears.
  for (const s of [-1, 1]) {
    const ear = new THREE.Mesh(new THREE.SphereGeometry(0.06, 14, 10), skin);
    ear.scale.set(0.45, 1, 0.75);
    ear.position.set(s * 0.26, 0, 0);
    head.add(ear);
    if (female) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.025, 0.007, 8, 16), gold);
      ring.position.set(s * 0.27, -0.08, 0.01);
      head.add(ring);
    }
  }
  // Eyes: white, iris, pupil, eyelid (blinks), brow, lashes.
  const white = std(0xfafafa, 0.2);
  const iris = std(female ? 0x2f6b3a : 0x4a2f1c, 0.3);
  const pupil = std(0x050505, 0.1);
  const lids: THREE.Mesh[] = [];
  for (const s of [-1, 1]) {
    const eye = new THREE.Group();
    eye.position.set(s * 0.095, 0.045, 0.235);
    const ball = new THREE.Mesh(new THREE.SphereGeometry(0.045, 20, 16), white);
    ball.scale.set(1, 0.8, 0.6);
    const ir = new THREE.Mesh(new THREE.CircleGeometry(0.022, 20), iris);
    ir.position.z = 0.028;
    const pu = new THREE.Mesh(new THREE.CircleGeometry(0.01, 16), pupil);
    pu.position.z = 0.0285;
    const lid = new THREE.Mesh(
      new THREE.SphereGeometry(0.048, 20, 12, 0, Math.PI * 2, 0, Math.PI / 2),
      skin,
    );
    lid.scale.set(1.02, 0.15, 0.65);
    lid.position.y = 0.015;
    lids.push(lid);
    eye.add(ball, ir, pu, lid);
    const brow = new THREE.Mesh(new THREE.CapsuleGeometry(0.012, 0.07, 4, 8), hair);
    brow.rotation.z = Math.PI / 2 + s * (female ? 0.18 : 0.08);
    brow.position.set(0, 0.06, 0.01);
    eye.add(brow);
    if (female) {
      const lash = new THREE.Mesh(
        new THREE.TorusGeometry(0.045, 0.006, 4, 16, Math.PI),
        std(0x111111, 0.5),
      );
      lash.position.set(0, 0.006, 0.02);
      lash.scale.set(1, 0.7, 1);
      eye.add(lash);
    }
    head.add(eye);
  }
  // Lips.
  const lipMat = std(female ? 0xb3122e : 0x9a5a4c, 0.35);
  const upper = new THREE.Mesh(new THREE.TorusGeometry(0.055, 0.014, 8, 20, Math.PI), lipMat);
  upper.rotation.z = Math.PI;
  upper.scale.set(1, 0.35, 1);
  upper.position.set(0, -0.135, 0.245);
  const lower = new THREE.Mesh(new THREE.TorusGeometry(0.05, 0.016, 8, 20, Math.PI), lipMat);
  lower.rotation.z = Math.PI;
  lower.scale.set(1, 0.55, 1);
  lower.position.set(0, -0.145, 0.24);
  head.add(upper, lower);

  // --- hair -----------------------------------------------------------------------------------
  const cap = new THREE.Mesh(
    new THREE.SphereGeometry(0.315, 40, 20, 0, Math.PI * 2, 0, Math.PI * 0.5),
    hair,
  );
  cap.scale.set(0.9, 1.1, 0.98);
  cap.position.set(0, 0.03, -0.01);
  cap.rotation.x = -0.22;
  head.add(cap);
  if (female) {
    // Long waves: stacked curls falling behind and over the shoulders, plus bangs.
    for (let i = 0; i < 14; i++) {
      const a = -Math.PI * 0.55 + (i / 13) * Math.PI * 1.1; // sides and back, never over the face
      const curl = new THREE.Mesh(new THREE.CapsuleGeometry(0.075, 0.5, 6, 12), hair);
      const r = 0.25;
      curl.position.set(Math.sin(a) * r, -0.3, -Math.cos(a) * r * 0.9 - 0.02);
      curl.rotation.z = Math.sin(a) * 0.25;
      curl.rotation.x = 0.12;
      curl.scale.set(1, 1 + Math.abs(Math.cos(i * 1.7)) * 0.25, 1);
      if (Math.abs(Math.sin(a)) > 0.95) curl.position.x *= 1.12; // frame the face
      head.add(curl);
    }
    const bangs = new THREE.Mesh(
      new THREE.SphereGeometry(0.3, 32, 12, -0.4, Math.PI * 0.9, Math.PI * 0.18, Math.PI * 0.2),
      hair,
    );
    bangs.position.set(0, 0.04, 0.02);
    bangs.rotation.y = 0.25;
    head.add(bangs);
  } else {
    // Short sides and a side-part quiff.
    const quiff = new THREE.Mesh(new THREE.CapsuleGeometry(0.09, 0.2, 6, 12), hair);
    quiff.rotation.z = Math.PI / 2 - 0.2;
    quiff.position.set(0.04, 0.27, 0.12);
    quiff.scale.set(1, 1, 0.8);
    head.add(quiff);
    for (const s of [-1, 1]) {
      const side = new THREE.Mesh(new THREE.SphereGeometry(0.12, 16, 12), hair);
      side.scale.set(0.35, 0.8, 1.1);
      side.position.set(s * 0.25, 0.08, -0.04);
      head.add(side);
    }
  }

  // --- arms with sleeves, cuffs and hands -----------------------------------------------------
  const arms: THREE.Group[] = [];
  for (const s of [-1, 1]) {
    const shoulder = new THREE.Group();
    shoulder.position.set(s * 0.5, 0.92, 0);
    const upperArm = new THREE.Mesh(new THREE.CapsuleGeometry(0.095, 0.48, 6, 14), shirt);
    upperArm.position.y = -0.3;
    const cuff = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.085, 0.06, 14), shirt);
    cuff.position.y = -0.6;
    const hand = new THREE.Group();
    hand.position.y = -0.7;
    const palm = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.15, 0.05, 2, 2, 1), skin);
    const thumb = new THREE.Mesh(new THREE.CapsuleGeometry(0.022, 0.05, 4, 8), skin);
    thumb.position.set(-s * 0.075, 0.01, 0.02);
    thumb.rotation.z = s * 0.6;
    hand.add(palm, thumb);
    for (let f = 0; f < 4; f++) {
      const finger = new THREE.Mesh(new THREE.CapsuleGeometry(0.016, 0.06, 4, 8), skin);
      finger.position.set(-0.045 + f * 0.03, -0.11, 0);
      hand.add(finger);
    }
    shoulder.add(upperArm, cuff, hand);
    shoulder.rotation.x = -0.9;
    shoulder.rotation.z = s * 0.2;
    arms.push(shoulder);
    root.add(shoulder);
  }

  root.add(torso, vestMesh, collar, bow, badge, neck, head);
  root.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) o.castShadow = !low;
  });

  // Natural blinking: every ~3–5 s, a quick close-open.
  let nextBlink = 2;
  const blink = (time: number) => {
    const since = time - nextBlink;
    let closed = 0;
    if (since > 0 && since < 0.16) closed = Math.sin((since / 0.16) * Math.PI);
    else if (since >= 0.16) nextBlink = time + 3 + ((time * 7.3) % 2);
    for (const lid of lids) {
      lid.scale.y = 0.15 + closed * 0.85;
      lid.position.y = 0.015 - closed * 0.015;
    }
  };
  return { root, head, arms, blink };
}
