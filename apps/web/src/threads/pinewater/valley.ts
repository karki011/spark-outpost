import { drawMap } from './minimap.ts';
import {
  Scene,
  PerspectiveCamera,
  WebGLRenderer,
  Vector3,
  Mesh,
  InstancedMesh,
  DirectionalLight,
  MathUtils,
  type Material,
  type BufferGeometry,
} from 'three';
import { buildTerrain } from './terrain.ts';
import { createResidents } from './residents.ts';

export function createValley(
  canvas: HTMLCanvasElement,
  map: HTMLCanvasElement,
  report: (near: number | null, moving: boolean) => void,
) {
  const renderer = new WebGLRenderer({ canvas, antialias: true, powerPreference: 'low-power' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.25));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.autoUpdate = false;
  renderer.shadowMap.needsUpdate = true;
  const scene = new Scene();
  const camera = new PerspectiveCamera(47, 1, 0.15, 165);
  const { targets, blocked, setNight } = buildTerrain(scene);
  const { player, populate, tick } = createResidents(scene, targets);
  player.position.set(-6, 0, 6);
  player.rotation.y = 0.31 * Math.PI;
  const center = new Vector3(-6, 1, 6);
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  let disposed = false;
  const keys = new Set<string>();
  const listeners = new AbortController();
  const { signal } = listeners;
  let population: number[] = [],
    mapKey = '';
  let riding = false,
    paused = false,
    visible = false;
  let yaw = 0.32,
    pitch = 0.49,
    zoom = 16.4;
  let near: number | null = null,
    moving = false;
  let last = 0,
    clock = 0,
    frame = 0,
    timer = 0;
  let drag: { id: number; x: number; y: number; walk: boolean } | null = null;
  let stickX = 0,
    stickZ = 0;
  function clear() {
    keys.clear();
    stickX = stickZ = 0;
    drag = null;
    if (moving) {
      moving = false;
      report(near, false);
    }
  }
  function cancel() {
    cancelAnimationFrame(frame);
    clearTimeout(timer);
    frame = timer = last = 0;
  }
  function wake() {
    clearTimeout(timer);
    if (!disposed && !frame && visible && !paused && !document.hidden)
      frame = requestAnimationFrame(draw);
  }
  function resize() {
    const width = canvas.clientWidth,
      height = canvas.clientHeight;
    if (!width || !height) return;
    if (disposed) return;
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    if (visible && !paused && !document.hidden) renderer.render(scene, camera);
    wake();
  }
  function draw(now: number) {
    frame = 0;
    const dt = last ? Math.min(0.15, (now - last) / 1000) : 0.016;
    last = now;
    clock += dt;
    const down = (key: string) => Number(keys.has(key));
    const x = down('d') + down('arrowright') - down('a') - down('arrowleft') + stickX;
    const z = down('s') + down('arrowdown') - down('w') - down('arrowup') + stickZ;
    yaw += dt * (down('q') - down('r')) * 1.9;
    const speed =
      (Math.min(dt, 0.05) * (riding ? 8 : 4) * (keys.has('shift') ? 1.55 : 1)) /
      Math.max(1, Math.hypot(x, z));
    const dx = (x * Math.cos(yaw) + z * Math.sin(yaw)) * speed;
    const dz = (z * Math.cos(yaw) - x * Math.sin(yaw)) * speed;
    const pos = player.position;
    const beforeX = pos.x,
      beforeZ = pos.z;
    if (dx || dz) {
      player.rotation.y = Math.atan2(dx, dz);
      if (!blocked(pos.x + dx, pos.z)) pos.x += dx;
      if (!blocked(pos.x, pos.z + dz)) pos.z += dz;
    }
    pos.y = pos.x > -0.6 && pos.x < 6.6 ? 0.106 : 0;
    const index = targets.findIndex(([a, b]) => Math.hypot(pos.x - a, pos.z - b) < 3.3);
    const next = index < 0 ? null : index;
    const stepping = pos.x !== beforeX || pos.z !== beforeZ;
    if (next !== near || stepping !== moving) {
      near = next;
      moving = stepping;
      report(near, moving);
    }
    tick(clock, moving, riding, reduced.matches);
    center.set(pos.x, riding ? 1.4 : 1, pos.z);
    let elevation = pitch;
    for (const [tx, tz] of targets) {
      const a = tx - pos.x,
        b = tz - 3.6 - pos.z;
      const depth = a * Math.sin(yaw) + b * Math.cos(yaw);
      if (depth > 1.6 && depth < zoom && Math.abs(a * Math.cos(yaw) - b * Math.sin(yaw)) < 3.5)
        elevation = Math.max(elevation, Math.atan2(5, Math.max(1, depth - 2)));
    }
    camera.position.set(
      center.x + Math.sin(yaw) * zoom * Math.cos(elevation),
      center.y + zoom * Math.sin(elevation),
      center.z + Math.cos(yaw) * zoom * Math.cos(elevation),
    );
    camera.lookAt(center);
    const key = [Math.round(pos.x * 3), Math.round(pos.z * 3), Math.round(yaw * 50)].join(',');
    if (key !== mapKey) {
      drawMap(map, targets, population, pos, yaw);
      mapKey = key;
    }
    renderer.render(scene, camera);
    const active = keys.size > 0 || drag;
    if (active || !reduced.matches) timer = window.setTimeout(wake, active ? 24 : 120);
  }
  const size = new ResizeObserver(resize);
  size.observe(canvas);
  const viewport = new IntersectionObserver((entries) => {
    visible = !!entries[0]?.isIntersecting;
    if (visible) wake();
    else {
      cancel();
      clear();
    }
  });
  viewport.observe(canvas);
  document.addEventListener(
    'visibilitychange',
    () => {
      if (document.hidden) {
        cancel();
        clear();
      } else wake();
    },
    { signal },
  );
  window.addEventListener('blur', clear, { signal });
  canvas.addEventListener('blur', clear, { signal });
  reduced.addEventListener('change', wake, { signal });
  canvas.addEventListener(
    'keydown',
    (e) => {
      if (e.metaKey || e.altKey || e.ctrlKey) return;
      const key = e.key.toLowerCase();
      if (
        ![
          'arrowup',
          'arrowdown',
          'arrowleft',
          'arrowright',
          'w',
          'a',
          's',
          'd',
          'q',
          'r',
          'shift',
        ].includes(key)
      )
        return;
      e.preventDefault();
      if (!keys.has(key)) {
        keys.add(key);
        wake();
      }
    },
    { signal },
  );
  canvas.addEventListener(
    'keyup',
    (e) => {
      keys.delete(e.key.toLowerCase());
      wake();
    },
    { signal },
  );
  canvas.addEventListener(
    'pointerdown',
    (e) => {
      if (drag) return;
      canvas.focus({ preventScroll: true });
      canvas.setPointerCapture(e.pointerId);
      drag = {
        id: e.pointerId,
        x: e.clientX,
        y: e.clientY,
        walk: e.pointerType === 'touch' && e.offsetX < canvas.clientWidth / 2,
      };
    },
    { signal },
  );
  canvas.addEventListener(
    'pointermove',
    (e) => {
      if (!drag || drag.id !== e.pointerId) return;
      if (drag.walk) {
        stickX = (e.clientX - drag.x) / 40;
        stickZ = (e.clientY - drag.y) / 40;
      } else {
        yaw -= (e.clientX - drag.x) * 0.007;
        pitch = MathUtils.clamp(pitch + (e.clientY - drag.y) * 0.005, 0.24, 1.25);
        drag.x = e.clientX;
        drag.y = e.clientY;
      }
      wake();
    },
    { signal },
  );
  canvas.addEventListener(
    'lostpointercapture',
    (e) => {
      if (drag?.id === e.pointerId) {
        clear();
        wake();
      }
    },
    { signal },
  );
  canvas.addEventListener(
    'wheel',
    (e) => {
      if (e.ctrlKey || e.metaKey) return;
      e.preventDefault();
      zoom = MathUtils.clamp(zoom + e.deltaY * 0.009, 6, 25);
      wake();
    },
    { signal, passive: false },
  );
  resize();
  return {
    travel(index: number) {
      const target = targets[index];
      if (!target) return;
      player.position.set(target[0], 0, target[1] + 1);
      yaw = 0.14;
      pitch = 0.51;
      zoom = 14;
      wake();
    },
    update(counts: number[], night: boolean, mounted: boolean, stop: boolean) {
      paused = stop;
      if (paused) {
        cancel();
        clear();
        return;
      }
      riding = mounted;
      population = counts;
      mapKey = '';
      populate(counts);
      setNight(night);
      wake();
    },
    dispose() {
      disposed = true;
      listeners.abort();
      size.disconnect();
      viewport.disconnect();
      cancel();
      const materials = new Set<Material>(),
        shapes = new Set<BufferGeometry>();
      scene.traverse((node) => {
        if (node instanceof DirectionalLight) node.shadow.dispose();
        if (node instanceof InstancedMesh) node.dispose();
        if (node instanceof Mesh) {
          shapes.add(node.geometry);
          for (const m of [node.material].flat()) materials.add(m);
        }
      });
      for (const m of materials) m.dispose();
      for (const g of shapes) g.dispose();
      renderer.dispose();
    },
  };
}
