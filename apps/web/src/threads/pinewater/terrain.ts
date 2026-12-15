import { Color, DirectionalLight, FogExp2, HemisphereLight, PointLight, type Scene } from 'three';
import { terrainBatches } from './terrain-batches.ts';

type Point = [number, number];
const bridges = [-18, 5, 24];
const lodges: [number, number, string, number][] = [
  [-12, -3, '#b94729', 5],
  [14, -6, '#30706a', 5],
  [-23, 18, '#9670a1', 24],
  [19, 18, '#4c6e94', 24],
  [-19, -25, '#a95a31', -18],
];
const green = ['#397e52', '#478c4f', '#5b994d', '#397b54'];
const brown = '#79452d',
  wood = '#a76839',
  oak = '#c58a52',
  bark = '#56392e',
  cream = '#ffdfa4',
  lit = '!#ffda79';
function lighting(scene: Scene) {
  const sun = new DirectionalLight('#ffe5ae', 2.12),
    sky = new HemisphereLight('#fffbf0', '#c4c899', 1.66);
  scene.add(sun, sky, sun.target);
  sun.castShadow = true;
  sun.position.set(-19, 34, 17);
  Object.assign(sun.shadow.camera, {
    left: -42,
    right: 42,
    top: 42,
    bottom: -42,
    near: 0.1,
    far: 105,
  });
  sun.shadow.camera.updateProjectionMatrix();
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.normalBias = 0.024;
  sun.shadow.bias = -0.00024;
  const background = new Color('#9bd9ed');
  const fog = new FogExp2('#c9e6dd', 0.019);
  scene.background = background;
  scene.fog = fog;
  const glow = new PointLight('#ff8822', 6, 5);
  glow.position.set(-10, 1.2, 8.5);
  scene.add(glow);
  return (dark: boolean) => {
    sky.intensity = dark ? 0.96 : 1.66;
    sun.intensity = dark ? 0.52 : 2.12;
    sun.color.set(dark ? '#92b4ff' : '#ffe5ae');
    sky.color.set(dark ? '#788fda' : '#fffbf0');
    background.set(dark ? '#12213f' : '#9bd9ed');
    fog.color.set(dark ? '#182443' : '#c9e6dd');
    glow.intensity = dark ? 18 : 6;
  };
}
export function buildTerrain(scene: Scene) {
  const { box, sphere, post, pine, gem, addTo } = terrainBatches();
  const blocks: [number, number, number, number][] = [];
  let seed = 788;
  function rand() {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  }
  function choose<T>(values: T[]) {
    return values[Math.floor(rand() * values.length)]!;
  }
  const road = '#e4bd77';
  box('#93bc59', -24, -0.66, 0, 48, 1.32, 87);
  box('#93bc59', 29, -0.66, 0, 46, 1.32, 87);
  box('#39a8b3', 3, -0.58, 0, 6, 0.52, 88);
  for (const side of [0, 6]) {
    box('#ac8750', side, -0.24, 0, 0.32, 0.45, 87);
    box('#87ded4', side, -0.3, 0, 0.6, 0.03, 87);
  }
  function path(x: number, z: number, u: number, v: number, w = 2.6) {
    box(
      road,
      (x + u) / 2,
      0.012,
      (z + v) / 2,
      w,
      0.026,
      Math.hypot(x - u, z - v),
      0,
      Math.atan2(u - x, v - z),
    );
    post(road, x, 0.01, z, w / 2, 0.024);
  }
  for (const z of bridges) {
    path(-28, z, 0, z);
    path(6, z, 30, z);
    for (let j = 0; j < 17; j++)
      box(j % 2 ? oak : '#d29b5e', -0.6 + j * 0.45, 0.025, z, 0.435, 0.15, 3.6);
    for (const a of [-1, 1]) {
      for (let j = 0; j < 5; j++) {
        box(brown, -0.55 + j * 1.77, 0.34, z + a * 1.78, 0.22, 1.2, 0.23);
        box(cream, -0.55 + j * 1.77, 0.97, z + a * 1.78, 0.26, 0.09, 0.28);
      }
      box(wood, 3, 0.72, z + a * 1.78, 7.5, 0.12, 0.18);
      box(wood, 3, 0.34, z + a * 1.78, 7.5, 0.09, 0.12);
      blocks.push([3, z + a * 1.78, 3.65, 0.26]);
    }
  }
  for (const x of [-6, 10]) path(x, -29, x, 30);
  for (const [x, z, c, street] of lodges) {
    blocks.push([x, z, 3.15, 2.43]);
    path(x, z, x, street, 2);
    box('#938478', x, 0.28, z, 5.95, 0.56, 4.5);
    box('#ffe0ad', x, 1.73, z, 5.7, 2.65, 4.22);
    for (const a of [-1, 1]) {
      for (const b of [-1, 1]) box(bark, x + 2.79 * a, 1.68, z + 2.11 * b, 0.23, 3.08, 0.23);
      box(wood, x + 2.86 * a, 1.62, z, 0.13, 2.7, 0.16);
      for (const zz of [-1, 1]) {
        box(brown, x + 2.88 * a, 1.65, z + zz, 0.13, 1.38, 1.15);
        box(lit, x + 2.96 * a, 1.65, z + zz, 0.05, 1.09, 0.92);
        box(brown, x + 3 * a, 1.65, z + zz, 0.07, 0.07, 1);
      }
      box(c, x + 1.65 * a, 4.16, z, 4.3, 0.25, 5.75, 0, 0, -0.65 * a);
      for (let j = -5; j <= 5; j++)
        box('#783c35', x + 1.65 * a, 4.25, z + j * 0.54, 4.32, 0.12, 0.06, 0, 0, -0.65 * a);
      for (const j of [-1, 1])
        box(bark, x + 1.66 * a, 4.09, z + 2.87 * j, 4.44, 0.26, 0.18, 0, 0, -0.65 * a);
      box(brown, x + 1.73 * a, 1.82, z + 2.16, 1.22, 1.37, 0.18);
      box(lit, x + 1.73 * a, 1.82, z + 2.26, 1.01, 1.12, 0.05);
      box(brown, x + 1.73 * a, 1.82, z + 2.32, 0.07, 1.16, 0.07);
      box(brown, x + 1.73 * a, 1.82, z + 2.32, 1.11, 0.07, 0.07);
      box(wood, x + 1.73 * a, 1.09, z + 2.44, 1.48, 0.33, 0.44);
      for (let j = -3; j < 4; j++) {
        sphere('#538138', x + (1.73 * a + j * 0.19), 1.32, z + 2.47, 0.16, 0.17, 0.17);
        sphere(
          j % 2 ? '#ff7356' : '#fff7cb',
          x + (1.73 * a + j * 0.19),
          1.51,
          z + 2.49,
          0.09,
          0.09,
          0.09,
        );
      }
    }
    for (let j = 0; j < 15; j++) box(wood, x, 3 + j * 0.154, z, 6 - j * 0.394, 0.15, 4.24);
    box(bark, x, 3.02, z, 6.5, 0.26, 4.6);
    box(brown, x, 5.53, z, 0.27, 0.24, 5.96);
    box('#76483a', x + 1.84, 4.6, z - 1.25, 0.76, 2.4, 0.83);
    box('#a57049', x + 1.84, 5.78, z - 1.25, 0.9, 0.18, 0.96);
    box(bark, x, 1.48, z + 2.2, 1.6, 2.54, 0.26);
    box('#336561', x, 1.4, z + 2.36, 1.31, 2.27, 0.12);
    sphere(lit, x + 0.43, 1.31, z + 2.47, 0.07, 0.07, 0.07);
    box(oak, x, 0.13, z + 2.7, 1.94, 0.26, 0.83);
    box(brown, x, 0.25, z + 3.04, 1.94, 0.05, 0.08);
    sphere(bark, x, 4.02, z + 2.18, 0.56, 0.56, 0.12);
    sphere(lit, x, 4.02, z + 2.26, 0.41, 0.41, 0.1);
    for (const j of [-1, 1]) {
      box(wood, x + j * 0.82, 1.35, z + 2.58, 0.12, 2.7, 0.15);
    }
    box(c, x, 2.81, z + 2.67, 2.3, 0.16, 1.42, 0.21);
  }

  function tree(x: number, z: number, k: number) {
    blocks.push([x, z, k * 0.32, k * 0.32]);
    post(brown, x, k, z, 0.19 * k, 2 * k);
    const c = choose(green);
    for (let i = 0; i < 3; i++)
      pine(
        i === 0 ? '#286345' : i === 1 ? c : '#629e58',
        x,
        (1.9 + i * 0.9) * k,
        z,
        (1.42 - 0.25 * i) * k,
        2.48 * k,
        (1.42 - 0.25 * i) * k,
        0,
        i,
        0,
      );
  }
  for (let i = 0; i < 530; i++) {
    const x = rand() * 84 - 40,
      z = rand() * 80 - 40;
    if (
      (x > -2 && x < 8) ||
      Math.abs(x + 6) < 2.3 ||
      Math.abs(x - 10) < 2.3 ||
      bridges.some((v) => Math.abs(v - z) < 2.8) ||
      lodges.some(
        ([a, b]) => Math.hypot(a - x, b - z) < 6 || (Math.abs(a - x) < 3.4 && z > b && z < b + 12),
      ) ||
      (x > -18 && x < 12 && z > 0 && z < 21)
    )
      continue;
    if (!blocks.some(([u, v]) => Math.hypot(u - x, v - z) < 2.2)) tree(x, z, 0.62 + rand() * 1.04);
  }
  for (let j = 0; j < 48; j++) {
    const a = (j * 2 * Math.PI) / 48,
      x = Math.cos(a) * 62,
      z = Math.sin(a) * 62,
      h = 11 + rand() * 19;
    pine('#638c8d', x, h * 0.42, z, 13, h, 13);
    pine('#fff8df', x, h * 0.82, z, 3.1, h * 0.225, 3.1);
  }
  for (let j = 0; j < 46; j++) {
    const x = rand() * 120 - 60,
      z = -25 - rand() * 43;
    sphere('#fff8eb', x, 12 + rand() * 7, z, 4, 1.2, 2);
  }
  for (let j = 0; j < 1800; j++) {
    const x = rand() * 68 - 32,
      z = rand() * 64 - 32;
    if (
      (x > -0.4 && x < 6.4) ||
      Math.abs(x + 6) < 1.55 ||
      Math.abs(x - 10) < 1.55 ||
      bridges.some((a) => Math.abs(a - z) < 1.5) ||
      lodges.some(([a, b]) => Math.abs(x - a) < 1.4 && z > b && z < b + 10)
    )
      continue;
    const f = rand() < 0.24;
    for (let i = -1; i < 2; i++)
      pine(
        choose(['#83ad47', '#7ca64e', '#b1d364']),
        x + 0.12 * i,
        0.135,
        z,
        0.072,
        0.18 + rand() * 0.21,
        0.08,
        0,
        0,
        -i * 0.32,
      );
    if (f) gem(choose(['#ffdf51', '#fff9d4', '#f78967', '#e9ccfc']), x, 0.34, z, 0.115, 0.1, 0.115);
  }
  for (let i = 0; i < 64; i++) {
    const z = rand() * 78 - 39;
    if (bridges.some((v) => Math.abs(v - z) < 2.7)) continue;
    const x = choose([0, 6]);
    const k = 0.2 + rand() * 0.46;
    gem(choose(['#9a9e8c', '#738683', '#8f9178']), x, 0.03, z, k, 0.74 * k, k, 0, rand() * 3, 0);
  }
  const lampSpots: Point[] = [
    [-1, 3],
    [-1, 7],
    [7, 3],
    [7, 7],
    [-8, 1],
    [-16, 1],
    [12, -1],
    [17, -1],
    [-20, 21],
    [16, 22],
    [-15, -21],
  ];
  for (const [x, z] of lampSpots) {
    blocks.push([x, z, 0.37, 0.37]);
    post(brown, x, 1.04, z, 0.116, 2.1);
    post(bark, x, 2, z, 0.33, 0.13);
    post(lit, x, 2.34, z, 0.24, 0.57);
    pine('#345458', x, 2.8, z, 0.46, 0.43, 0.46);
  }
  for (const [x, z] of [
    [-19, 1],
    [-20, 8],
    [11, 10],
    [20, 2],
    [-24, -8],
    [16, -13],
  ] as Point[]) {
    for (let i = 0; i < 4; i++) {
      box(wood, x - i * 1.2, 0.45, z, 0.17, 0.98, 0.18);
      box(cream, x - i * 1.2, 0.95, z, 0.2, 0.1, 0.2);
    }
    for (const y of [0.34, 0.75]) box(oak, x - 1.8, y, z, 3.6, 0.16, 0.12);
    blocks.push([x - 1.8, z, 2, 0.27]);
  }

  for (let j = 0; j < 11; j++)
    gem(
      '#78786a',
      -10 + 0.89 * Math.cos(j * 0.571),
      0.19,
      8.5 + 0.89 * Math.sin(j * 0.571),
      0.31,
      0.28,
      0.29,
    );
  for (const j of [-1, 1]) box(brown, -10, 0.25, 8.5, 1.36, 0.33, 0.28, 0, j * 0.68);

  for (let i = 0; i < 7; i++)
    pine(
      i % 2 ? '!#ffaf37' : '!#ff6d25',
      -10 + 0.28 * Math.cos(i),
      0.76,
      8.5 + 0.26 * Math.sin(i),
      0.25,
      0.65 + rand() * 0.89,
      0.26,
      0.21,
      0,
      0.16,
    );

  blocks.push([-10, 8.5, 1, 1]);
  for (let i = 0; i < 2; i++) {
    const x = -12 + i * 4;
    post(brown, x, 0.35, 8.5, 0.39, 2.36, Math.PI / 2);
    blocks.push([x, 8.5, 0.55, 1.48]);
  }

  for (let i = 0; i < 68; i++)
    box('!#8fe5d5', 0.6 + rand() * 4.8, -0.298, rand() * 80 - 40, 0.2 + rand() * 0.74, 0.02, 0.075);
  addTo(scene);
  const targets = lodges.map(([x, z]): Point => [x, z + 3.6]);
  function blocked(x: number, z: number) {
    if (Math.abs(x) >= 38 || Math.abs(z) >= 35) return true;
    if (x >= -0.28 && x <= 6.28 && !bridges.some((b) => Math.abs(b - z) < 1.45)) return true;
    return blocks.some(([a, b, r, s]) => Math.abs(a - x) < r + 0.18 && Math.abs(b - z) < s + 0.18);
  }
  return { targets, blocked, setNight: lighting(scene) };
}
