import type { Vector3 } from 'three';
export function drawMap(
  canvas: HTMLCanvasElement,
  targets: [number, number][],
  counts: number[],
  pos: Vector3,
  yaw: number,
) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.setTransform(2.5, 0, 0, 2.5, 120, 120);
  ctx.fillStyle = '#729b61';
  ctx.fillRect(-48, -48, 96, 96);
  ctx.fillStyle = '#3c8c98';
  ctx.fillRect(0, -48, 6, 96);
  ctx.fillStyle = '#f0d092';
  for (const z of [-18, 5, 24]) ctx.fillRect(-28, z - 1, 58, 2);
  targets.forEach(([x, z], i) => {
    ctx.fillStyle = '#254430';
    ctx.fillRect(x - 3, z - 5, 6, 6);
    ctx.fillStyle = counts[i] ? '#fff4d1' : '#749478';
    ctx.fillRect(x - 2, z - 4, 4, 4);
  });
  ctx.translate(pos.x, pos.z);
  ctx.rotate(-yaw);
  ctx.beginPath();
  ctx.moveTo(0, -5);
  ctx.lineTo(3, 3);
  ctx.lineTo(0, 2);
  ctx.lineTo(-3, 3);
  ctx.closePath();
  ctx.strokeStyle = '#143631';
  ctx.lineWidth = 1;
  ctx.fillStyle = '#8cffee';
  ctx.fill();
  ctx.stroke();
}
