import {
  BoxGeometry,
  ConeGeometry,
  CylinderGeometry,
  IcosahedronGeometry,
  SphereGeometry,
  InstancedMesh,
  Object3D,
  MeshStandardMaterial,
  MeshBasicMaterial,
  Color,
  type Scene,
} from 'three';

type Instance = { matrix: Float32Array; color: Color };
type Shape = 'box' | 'sphere' | 'pine' | 'gem' | 'cylinder';

export function terrainBatches() {
  const batches = new Map<string, { shape: Shape; lit: boolean; parts: Instance[] }>();
  const transform = new Object3D();
  const colors = new Map<string, Color>();
  function shapeBuilder(shape: Shape) {
    return (
      color: string,
      x: number,
      y: number,
      z: number,
      width: number,
      height: number,
      depth: number,
      rx = 0,
      ry = 0,
      rz = 0,
    ) => {
      const lit = color.startsWith('!');
      const key = shape + lit;
      let batch = batches.get(key);
      if (!batch) {
        batch = { shape, lit, parts: [] };
        batches.set(key, batch);
      }
      let tint = colors.get(color);
      if (!tint) {
        tint = new Color(lit ? color.slice(1) : color);
        colors.set(color, tint);
      }
      transform.position.set(x, y, z);
      transform.rotation.set(rx, ry, rz);
      transform.scale.set(width, height, depth);
      transform.updateMatrix();
      batch.parts.push({ matrix: new Float32Array(transform.matrix.elements), color: tint });
    };
  }
  const cylinder = shapeBuilder('cylinder');
  function post(
    color: string,
    x: number,
    y: number,
    z: number,
    radius: number,
    height: number,
    rotation = 0,
  ) {
    cylinder(color, x, y, z, radius, height, radius, rotation);
  }
  function addTo(scene: Scene) {
    const geometry = {
      box: new BoxGeometry(),
      sphere: new SphereGeometry(1, 16, 12),
      pine: new ConeGeometry(1, 1, 9),
      gem: new IcosahedronGeometry(1, 0),
      cylinder: new CylinderGeometry(1, 1, 1, 12),
    };
    const glow = new MeshBasicMaterial();
    const flat = new MeshStandardMaterial({ roughness: 0.9, flatShading: true });
    const smooth = new MeshStandardMaterial({ roughness: 0.9 });
    for (const { shape, lit, parts } of batches.values()) {
      const material = lit ? glow : shape === 'sphere' ? smooth : flat;
      const mesh = new InstancedMesh(geometry[shape], material, parts.length);
      parts.forEach(({ matrix, color }, i) => {
        mesh.instanceMatrix.array.set(matrix, i * 16);
        mesh.setColorAt(i, color);
      });
      mesh.castShadow = mesh.receiveShadow = !lit;
      scene.add(mesh);
    }
    batches.clear();
  }
  return {
    box: shapeBuilder('box'),
    sphere: shapeBuilder('sphere'),
    pine: shapeBuilder('pine'),
    gem: shapeBuilder('gem'),
    post,
    addTo,
  };
}
