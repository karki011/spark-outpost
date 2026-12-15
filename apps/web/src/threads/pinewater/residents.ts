import * as THREE from 'three';

const colors = [0xff8c78, 0x80cef4, 0xd997ff, 0xffcb65, 0x9feb94] as const;
const ink = 0x1d2526;
const bark = 0x613b28;
const slots = [
  [2, 0],
  [-2, 0.5],
  [3.45, 1.2],
] as const;

function group(parent: THREE.Object3D, x = 0, y = 0, z = 0) {
  const root = new THREE.Group();
  parent.add(root);
  root.position.set(x, y, z);
  return root;
}

function makeRider(player: THREE.Group, orb: THREE.SphereGeometry) {
  const materials = new Map<number, THREE.MeshStandardMaterial>();
  const cylinder = new THREE.CylinderGeometry(1, 1, 1, 16);
  const cube = new THREE.BoxGeometry();
  const ear = new THREE.ConeGeometry(1, 1, 6);
  function part(
    parent: THREE.Group,
    color: number,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    shape: THREE.BufferGeometry = orb,
  ) {
    let material = materials.get(color);
    if (!material) {
      material = new THREE.MeshStandardMaterial({ color });
      materials.set(color, material);
    }
    const mesh = new THREE.Mesh(shape, material);
    mesh.position.set(x, y, z);
    mesh.scale.set(w, h, d);
    parent.add(mesh);
    return mesh;
  }
  const body = group(player);
  part(body, 0x47dec1, 0, 0.57, 0, 0.58, 0.55, 0.51);
  part(body, 0xc58238, 0, 1, 0, 0.74, 0.086, 0.74, cylinder);
  part(body, 0xe8a443, 0, 1.17, 0, 0.46, 0.32, 0.46, cylinder);
  part(body, 0x8a492f, 0, 1.08, 0, 0.47, 0.093, 0.47, cylinder);
  part(body, 0xcf4227, 0, 0.29, 0, 0.526, 0.135, 0.526, cylinder);
  part(body, 0x79452d, 0, 0.47, -0.47, 0.57, 0.54, 0.28, cube);
  part(body, 0xc58a52, 0, 0.59, -0.51, 0.61, 0.28, 0.31, cube);
  part(body, 0xffdd84, 0, 0.48, -0.68, 0.12, 0.16, 0.05, cube);
  const horse = group(player);
  horse.visible = false;
  part(horse, 0xa45129, 0, 0.98, 0, 0.49, 0.47, 0.92);
  part(horse, 0xb75c2c, 0, 1.39, 0.71, 0.35, 0.64, 0.35).rotation.x = 0.39;
  part(horse, 0xb75c2c, 0, 1.85, 1, 0.37, 0.4, 0.5);
  part(horse, 0xf5b881, 0, 1.73, 1.33, 0.31, 0.22, 0.27);
  part(horse, bark, 0, 1.56, 0.54, 0.22, 0.66, 0.16).rotation.x = 0.45;
  const tail = part(horse, bark, 0, 0.86, -0.96, 0.15, 0.56, 0.16);
  tail.rotation.x = 0.41;
  part(horse, 0x24636a, 0, 1.28, 0, 0.53, 0.24, 0.48);
  const sides = [-1, 1].map((side) => {
    const eye = part(body, ink, 0.18 * side, 0.61, 0.48, 0.055, 0.104, 0.047);
    const foot = part(body, bark, 0.21 * side, 0.105, 0.11, 0.166, 0.101, 0.19);
    part(horse, ink, 0.3 * side, 1.91, 1.2, 0.05, 0.065, 0.06);
    part(horse, 0x79452d, 0.21 * side, 2.26, 0.91, 0.11, 0.32, 0.12, ear).rotation.z = -0.16 * side;
    const legs = [-1, 1].map((end) => {
      const leg = group(horse, 0.27 * side, 0.98, 0.53 * end);
      part(leg, 0xa76839, 0, -0.39, 0, 0.136, 0.48, 0.135);
      part(leg, bark, 0, -0.84, 0.02, 0.144, 0.2, 0.144, cylinder);
      return { leg, end };
    });
    return { side, eye, foot, legs };
  });
  const shadow = new THREE.Mesh(
    new THREE.CircleGeometry(1, 16),
    new THREE.MeshBasicMaterial({
      color: 0x273a24,
      opacity: 0.29,
      transparent: true,
      depthWrite: false,
    }),
  );
  player.add(shadow);
  shadow.rotation.x = -Math.PI / 2;
  return (time: number, moving: boolean, riding: boolean) => {
    const step = moving ? Math.sin(time * (riding ? 16 : 12)) : 0;
    horse.visible = riding;
    body.position.y = (riding ? 1.4 : 0) + 0.085 * Math.abs(step);
    body.rotation.z = step * 0.065;
    body.scale.y = 1 + 0.018 * Math.sin(time * 2.25);
    tail.rotation.z = 0.18 * Math.sin(time * 3);
    shadow.position.y = player.position.x > -0.7 && player.position.x < 6.7 ? 0.112 : 0.036;
    shadow.scale.set(riding ? 0.66 : 0.59, riding ? 1.06 : 0.43, 1);
    for (const { side, eye, foot, legs } of sides) {
      eye.scale.y = 0.104 * blink(time);
      foot.position.z = 0.11 + (riding ? 0 : step * side * 0.15);
      foot.position.y = 0.105 + (riding ? 0 : Math.max(0, step * side) * 0.12);
      for (const { leg, end } of legs) leg.rotation.x = step * side * end * 0.54;
    }
  };
}

function blink(time: number) {
  return 1 - 0.93 * Math.max(0, 1 - Math.abs((time % 4.7) - 2.3) / 0.12);
}

export function createResidents(scene: THREE.Scene, targets: [number, number][]) {
  const player = group(scene);
  const orb = new THREE.SphereGeometry(1, 12, 8);
  const rider = makeRider(player, orb);
  const crew = targets.flatMap(([x, z], camp) =>
    slots.map(([dx, dz], index) => ({
      x: x + dx,
      z: z + dz,
      camp,
      index,
      phase: camp * 1.31 + index * 2.1,
      yaw: 0,
      near: false,
      wave: -9,
      visible: false,
    })),
  );
  const bodies = new THREE.InstancedMesh(orb, new THREE.MeshStandardMaterial(), crew.length * 7);
  bodies.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  bodies.frustumCulled = false;
  bodies.count = 0;
  scene.add(bodies);
  const transform = new THREE.Object3D();
  const part = new THREE.Object3D();
  const tint = new THREE.Color();
  let cursor = 0;
  let recolor = true;
  function sphere(color: number, x: number, y: number, z: number, w: number, h: number, d: number) {
    part.position.set(x, y, z);
    part.scale.set(w, h, d);
    part.updateMatrix();
    part.matrix.premultiply(transform.matrix);
    bodies.setMatrixAt(cursor, part.matrix);
    if (recolor) bodies.setColorAt(cursor, tint.setHex(color));
    cursor++;
  }
  function populate(counts: number[]) {
    for (const agent of crew) {
      agent.visible = (counts[agent.camp] ?? 0) > agent.index;
      if (!agent.visible) {
        agent.near = false;
        agent.wave = -9;
      }
    }
    recolor = true;
  }
  let previous = 0;
  function tick(time: number, moving: boolean, riding: boolean, reduced: boolean) {
    const t = reduced ? 0 : time;
    const blend = Math.min(1, Math.max(0, time - previous) * 6);
    previous = time;
    rider(t, moving, riding);
    cursor = 0;
    for (const agent of crew) {
      if (!agent.visible) continue;
      const { x, z, phase, camp, index } = agent;
      const dx = player.position.x - x,
        dz = player.position.z - z;
      const close = Math.hypot(dx, dz) < (agent.near ? 5.6 : 4.7);
      if (close && !agent.near && !reduced && t - agent.wave > 4) agent.wave = t;
      agent.near = close;
      const elapsed = t - agent.wave;
      const lift =
        !reduced && elapsed >= 0 && elapsed < 1.55 ? Math.sin((Math.PI * elapsed) / 1.55) : 0;
      const target = close ? Math.atan2(dx, dz) : Math.sin(t * 0.6 + phase) * 0.48;
      const delta = target - agent.yaw;
      agent.yaw = reduced ? 0 : agent.yaw + Math.atan2(Math.sin(delta), Math.cos(delta)) * blend;
      transform.position.set(x, 0, z);
      transform.rotation.set(0, agent.yaw, 0.075 * lift);
      transform.scale.y = 1 + 0.018 * Math.sin(t * 2.25 + phase);
      transform.updateMatrix();
      const color = colors[(camp + index) % colors.length] ?? colors[0];
      const eyeHeight = 0.104 * (reduced ? 1 : blink(t + phase));
      sphere(color, 0, 0.57, 0, 0.58, 0.55, 0.51);
      sphere(ink, -0.18, 0.61, 0.48, 0.055, eyeHeight, 0.047);
      sphere(ink, 0.18, 0.61, 0.48, 0.055, eyeHeight, 0.047);
      sphere(bark, -0.21, 0.105, 0.11, 0.166, 0.101, 0.19);
      sphere(bark, 0.21, 0.105, 0.11, 0.166, 0.101, 0.19);
      sphere(
        color,
        -0.535 + lift * 0.055 * Math.cos(elapsed * 15),
        0.4 + lift * (0.46 + 0.085 * Math.sin(elapsed * 15)),
        0.08,
        0.131,
        0.154,
        0.135,
      );
      sphere(color, 0.535, 0.4, 0.08, 0.131, 0.154, 0.135);
    }
    bodies.count = cursor;
    bodies.instanceMatrix.needsUpdate = true;
    if (recolor && bodies.instanceColor) bodies.instanceColor.needsUpdate = true;
    recolor = false;
  }
  return { player, tick, populate };
}
