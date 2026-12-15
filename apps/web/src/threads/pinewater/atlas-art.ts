type Brush = CanvasRenderingContext2D;

function randomSequence(seed: number) {
  return () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
}

function polygon(c: Brush, fill: string, x: number, y: number, ...corners: number[]) {
  c.fillStyle = fill;
  c.beginPath();
  c.moveTo(x, y);
  for (let i = 0; i < corners.length; i += 2) c.lineTo(corners[i]!, corners[i + 1]!);
  c.closePath();
  c.fill();
}

function oval(c: Brush, fill: string, x: number, y: number, w: number, h: number) {
  c.fillStyle = fill;
  c.beginPath();
  c.ellipse(x, y, w, h, 0, 0, Math.PI * 2);
  c.fill();
}

function pine(c: Brush, x: number, y: number, size: number) {
  c.save();
  c.translate(x, y);
  c.scale(size, size);
  oval(c, '#25453333', 4, 0, 12, 4);
  c.fillStyle = '#695035';
  c.fillRect(-1.7, -9, 3.4, 11);
  for (let layer = 0; layer < 3; layer++) {
    const w = 11 - layer * 2;
    const low = -7 - layer * 7;
    const top = low - 17;
    polygon(c, '#265449', -w, low, 0, top, w, low, 1, low + 4);
    polygon(c, '#468057', -w, low, 0, top, 1, low + 4);
    polygon(c, '#fff5ad39', -w, low, 0, top, -4, low + 1);
    polygon(c, '#a8cd842b', 1, low + 4, 0, top, w * 0.6, low + 1);
  }
  c.restore();
}

function stone(c: Brush, x: number, y: number, size: number) {
  oval(c, '#42523842', x + 1, y + 1, size * 1.2, size * 0.5);
  oval(c, '#6c7765', x, y, size, size * 0.74);
  oval(c, '#c5c29d', x - size * 0.19, y - size * 0.3, size * 0.79, size * 0.52);
}

function creek(c: Brush, height: number) {
  const channel = (y: number) => 24 + 9 * Math.sin(y / 73) + 4 * Math.sin(y / 29);
  const step = Math.max(5, height / 400);
  c.beginPath();
  for (let y = -step; y <= height + step; y += step) c.lineTo(channel(y), y);
  c.lineJoin = 'round';
  for (const [stroke, w] of [
    ['#b6c385', 26],
    ['#cfc992', 22],
    ['#99d1b0', 18],
    ['#58aa9d', 15],
    ['#429993', 9],
  ] as const) {
    c.strokeStyle = stroke;
    c.lineWidth = w;
    c.stroke();
  }
  for (let y = 9; y < height; y += step * 5) {
    const x = channel(y);
    oval(c, '#ceffe582', x - 2, y, 3, 0.7);
    oval(c, '#ceffe568', x + 2, y + 2, 1.6, 0.6);
    if (Math.sin(y) > 0.25) stone(c, x + (Math.cos(y) > 0 ? 8 : -8), y + 4, 2.3);
  }
}

function peak(c: Brush, x: number, y: number, size: number, lean: number) {
  c.save();
  c.translate(x, y);
  c.scale(size * lean, size);
  oval(c, '#274b4038', 8, 0, 92, 15);
  polygon(
    c,
    '#6c817c',
    -92,
    0,
    -55,
    -39,
    -46,
    -43,
    -16,
    -91,
    0,
    -109,
    34,
    -59,
    43,
    -56,
    68,
    -20,
    92,
    0,
    42,
    8,
    -20,
    6,
  );
  polygon(
    c,
    '#9caa93',
    -92,
    0,
    -55,
    -39,
    -46,
    -43,
    -16,
    -91,
    0,
    -109,
    -9,
    -53,
    6,
    -31,
    -24,
    6,
    -65,
    3,
  );
  polygon(
    c,
    '#c4bd9d',
    -92,
    0,
    -55,
    -39,
    -46,
    -43,
    -16,
    -91,
    0,
    -109,
    -30,
    -46,
    -29,
    -36,
    -58,
    -12,
  );
  polygon(c, '#82938a', -65, 3, -29, -36, -30, -46, -11, -70, -32, -18);
  polygon(c, '#526b70', 0, -109, 10, -56, 37, -19, 41, 7, 6, -31, -9, -53);
  polygon(c, '#87978e', 0, -109, 34, -59, 43, -56, 68, -20, 92, 0, 52, -17, 31, -42);
  polygon(c, '#436367', 14, -61, 31, -42, 52, -17, 82, 0, 57, -4, 38, -15);
  polygon(
    c,
    '#c4d9dc',
    -16,
    -91,
    0,
    -109,
    34,
    -59,
    21,
    -68,
    17,
    -63,
    4,
    -80,
    -5,
    -62,
    -8,
    -73,
    -24,
    -58,
    -20,
    -73,
    -35,
    -61,
  );
  polygon(c, '#fff8e3', -16, -91, 0, -109, -8, -78, -24, -58, -20, -73, -35, -61);
  polygon(c, '#f9f6df', -3, -101, 0, -109, 22, -77, 6, -90, 3, -84);
  polygon(
    c,
    '#628064',
    -95,
    1,
    -64,
    -7,
    -52,
    -5,
    -29,
    -17,
    -20,
    -14,
    0,
    -24,
    36,
    -6,
    57,
    -9,
    93,
    1,
    42,
    12,
    -31,
    11,
  );
  polygon(c, '#8da975', -95, 1, -64, -7, -52, -5, -29, -17, -20, -14, 0, -24, -13, -5, -37, 8);
  c.restore();
}

export function drawRange(c: Brush, width: number, height: number) {
  const random = randomSequence(1413);
  const scale = Math.min(1.15, width / 750);
  c.save();
  c.scale(scale, scale);
  const span = width / scale;
  for (let i = 0; i < 2; i++) {
    const count = Math.min(64, Math.ceil(span / (i ? 116 : 91)));
    c.globalAlpha = i ? 1 : 0.62;
    for (let j = 0; j < count; j++) {
      const x = ((j + 0.55) * span) / count;
      const y = (i ? 24 : -41) + Math.sin(j * 2) * 17;
      const size = 0.73 + random() * 0.77;
      peak(c, x, y, size, j % 2 ? 1 : -1);
    }
  }
  for (let i = 0; i < Math.min(420, span / 7); i++) {
    const x = 60 + random() * (span - 60);
    const y = 30 + 18 * Math.sin(x / 60) + random() * 24;
    pine(c, x, y, 0.36 + random() * 0.78);
    if (i % 3 === 0) stone(c, x + 7, y + 3, 2 + random() * 3);
  }
  if (height > width) {
    peak(c, span - 103, 94, 0.75, -1);
    peak(c, span - 42, 109, 1.12, 1);
    peak(c, span - 6, 118, 0.62, -1);
    for (let i = 0; i < 15; i++)
      pine(c, span - random() * 125, 110 + random() * 20, 0.45 + random() * 0.55);
  }
  for (let i = 0; i < Math.min(30, span / 115); i++) {
    const x = 75 + i * 120 + random() * 46;
    if (i % 5 === 2) continue;
    peak(
      c,
      x,
      height / scale + (height > width ? 84 : 126) + random() * 52,
      0.85 + random() * 0.5,
      i % 2 ? 1 : -1,
    );
  }
  c.restore();
}

function meadow(c: Brush, x: number, y: number, size: number, random: () => number) {
  c.beginPath();
  for (let i = 0; i < 14; i++) {
    const angle = (i * Math.PI) / 7;
    const radius = size * (0.7 + random() * 0.45);
    c.lineTo(x + Math.cos(angle) * radius, y + Math.sin(angle) * radius * 0.58);
  }
  c.closePath();
  c.fillStyle = random() < 0.5 ? '#537c5930' : '#d5d97742';
  c.fill();
  c.strokeStyle = '#e8e9a533';
  c.lineWidth = 1.5;
  c.stroke();
  for (let i = 0; i < 9; i++) {
    const px = x + (random() - 0.5) * size,
      py = y + (random() - 0.5) * size * 0.6;
    polygon(
      c,
      '#406d4866',
      px,
      py,
      px - 4,
      py - 5,
      px,
      py - 2,
      px + 1,
      py - 8,
      px + 2,
      py - 2,
      px + 6,
      py - 5,
      px + 3,
      py,
    );
    if (i % 3 === 0) oval(c, '#ffe497', px + 3, py - 5, 1.6, 1.4);
  }
}

export function drawTerrain(c: Brush, width: number, height: number, inset = 0) {
  c.save();
  c.beginPath();
  c.rect(0, 0, width, height);
  c.clip();
  c.fillStyle = '#92b47d';
  c.fillRect(0, 0, width, height);
  const random = randomSequence(4409);
  for (let i = 0; i < Math.min(900, (width * height) / 8600); i++)
    meadow(c, random() * width, random() * height, 28 + random() * 84, random);
  const stride = Math.max(82, width / 80, height / 80);
  for (let x = 0; x < width; x += stride) {
    for (let y = 0; y < height; y += stride) {
      const a = x + stride,
        b = y + stride;
      const u = x + stride * (0.15 + 0.7 * random()),
        v = y + stride * (0.15 + 0.7 * random());
      polygon(c, '#bdd38018', x, y, a, y, u, v);
      polygon(c, '#558e6b10', a, y, a, b, u, v);
      polygon(c, '#d6df9412', x, b, a, b, u, v);
      for (let i = 0; i < 9; i++) {
        const px = x + random() * stride,
          py = y + random() * stride;
        polygon(c, '#366d4338', px, py, px - 2, py - 3, px + 1, py - 1, px + 4, py - 4, px + 2, py);
        if (random() < 0.2) {
          oval(c, '#f8e9b3', px + 2, py - 3, 1.3, 1.2);
          oval(c, '#ffe8b59e', px - 3, py + 1, 1, 1);
        }
      }
    }
  }
  c.save();
  c.translate(inset, 0);
  creek(c, height);
  c.restore();
  c.globalAlpha = 0.73;
  const clusters = Math.min(400, Math.floor((width * height) / 15500));
  for (let i = 0; i < clusters; i++) {
    const x = 64 + random() * (width - 64),
      y = random() * height;
    if (random() < 0.74) {
      oval(c, '#62926455', x, y, 23, 11);
      pine(c, x + 6, y - 4, 0.5 + random() * 0.45);
      pine(c, x - 7, y, 0.35 + random() * 0.5);
      if (random() < 0.6) pine(c, x + 2, y + 6, 0.38);
    }
    stone(c, x + 15, y + 3, 2 + random() * 3);
    stone(c, x + 10, y + 6, 1.8);
  }
  c.restore();
}

const roofs = [
  ['#ce6241', '#a6402d', '#ff9262'],
  ['#3d9396', '#246366', '#8fcfbe'],
  ['#a179ad', '#744d83', '#d2abd4'],
  ['#557cac', '#3e5682', '#9dc2e6'],
  ['#e6a74a', '#b87032', '#ffce71'],
] as const;

function cabin(c: Brush, index: number) {
  const [tile, shade, rim] = roofs[index % roofs.length] ?? roofs[0];
  const timber = '#533b2b';
  polygon(c, '#3447314a', -30, 19, 10, -12, 55, 1, 26, 28, -15, 27);
  polygon(c, timber, 15, -11, 35, -20, 35, 9, 15, 21);
  polygon(c, '#a87244', 17, -9, 33, -17, 33, 7, 17, 16);
  for (const x of [19, 26]) {
    c.fillStyle = timber;
    c.fillRect(x, -3 - (x - 19) * 0.57, 6, 10);
    c.fillStyle = '#ffce6f';
    c.fillRect(x + 1, -2 - (x - 19) * 0.57, 4, 7);
  }
  polygon(c, timber, -31, 21, -31, -10, -8, -33, 16, -10, 16, 21);
  polygon(c, '#e9b777', -28, 17, -28, -9, -8, -27, 13, -9, 13, 17);
  for (let y = -7; y < 17; y += 4) {
    c.fillStyle = '#bb8452';
    c.fillRect(-28, y, 41, 0.9);
  }
  polygon(c, '#84502e', -29, -7, -8, -27, 14, -7);
  oval(c, timber, -8, -14, 5.1, 5.1);
  oval(c, '#ffde82', -8, -14, 3.7, 3.7);
  c.fillStyle = timber;
  c.fillRect(-30, -8, 45, 2);
  for (const x of [-27, 2]) {
    c.fillStyle = timber;
    c.fillRect(x, -2, 10, 12);
    c.fillStyle = '#ffe493';
    for (const dx of [1, 5.5]) {
      c.fillRect(x + dx, -1, 3.5, 4);
      c.fillRect(x + dx, 4, 3.5, 4);
    }
    c.fillStyle = '#925329';
    c.fillRect(x - 1, 10, 12, 3);
    for (let j = 0; j < 4; j++) oval(c, j % 2 ? '#7b9935' : '#517c40', x + 1 + j * 2.6, 10, 2, 1.6);
  }
  c.fillStyle = timber;
  c.fillRect(-15, -3, 15, 24);
  c.fillStyle = '#245055';
  c.fillRect(-13, 0, 11, 19);
  oval(c, '#f9bb51', -5, 11, 1.1, 1.1);
  polygon(c, shade, -19, 0, -16, -5, 1, -5, 3, 0, 3, 2, -19, 2);
  polygon(c, tile, -19, 0, -16, -5, 1, -5, 3, 0);
  c.fillStyle = '#996241';
  c.fillRect(-18, 20, 20, 6);
  c.fillStyle = '#dba365';
  c.fillRect(-17, 20, 18, 2);
  c.fillRect(-19, 24, 22, 2);
  polygon(c, shade, -8, -33, 11, -43, 40, -18, 40, -14, 20, -3, 20, -8);
  polygon(c, tile, -8, -33, 11, -43, 40, -18, 20, -7);
  for (let k = 1; k <= 5; k++) {
    const x = -8 + k * 4.7,
      y = -33 + k * 4.34;
    polygon(c, shade, x, y, x + 19.7, y - 10, x + 20.6, y - 9.3, x + 0.8, y + 0.75);
  }
  polygon(c, timber, -37, -7, -8, -35, 21, -8, 21, -3, -8, -29, -37, -2);
  polygon(c, rim, -37, -8, -8, -36, 21, -9, 21, -7, -8, -33, -37, -5);
  polygon(c, rim, -8, -36, 11, -45, 13, -43, -8, -33);
  polygon(c, '#915337', 15, -31, 15, -44, 23, -44, 23, -28, 19, -27);
  polygon(c, timber, 20, -43, 23, -44, 23, -28, 20, -27);
  c.fillStyle = '#754736';
  c.fillRect(13, -46, 12, 4);
  c.fillStyle = '#bc8661';
  c.fillRect(13, -46, 12, 1.5);
  oval(c, '#fff8db9e', 18, -50, 3.5, 2.1);
  oval(c, '#fffae473', 13, -54, 4.1, 2.3);
}

function bonfire(c: Brush) {
  oval(c, '#74422b58', 39, 31, 12, 6);
  for (let i = 0; i < 9; i++) {
    const a = (i * 2 * Math.PI) / 9;
    stone(c, 39 + Math.cos(a) * 9, 31 + Math.sin(a) * 4.5, 2.5);
  }
  polygon(c, '#ff7036', 34, 31, 32, 24, 37, 26, 36, 17, 43, 25, 46, 23, 44, 31, 39, 33);
  polygon(c, '#ffdc53', 36, 31, 37, 26, 39, 28, 40, 24, 43, 31, 39, 33);
  oval(c, '#fff59c', 39, 31, 2.1, 1.8);
  for (const x of [24, 53]) {
    polygon(c, '#7d482a', x - 2, 37, x + 1, 23, x + 5, 24, x + 2, 38);
    oval(c, '#c28b51', x + 3, 24, 2.5, 1.4);
  }
}

export function drawLodge(c: Brush, x: number, y: number, index: number) {
  c.save();
  c.translate(x, y);
  oval(c, '#80aa65', 0, 7, 92, 47);
  oval(c, '#aec470', 0, 5, 88, 46);
  oval(c, '#c0cd75', 0, 6, 77, 38);
  oval(c, '#e1c580', -6, 19, 48, 17);
  polygon(c, '#e1c580', -17, 26, 0, 25, 10, 47, -2, 51, -14, 47, -9, 39);
  pine(c, -52, -8, 1.28);
  pine(c, -71, 5, 0.92);
  pine(c, -45, 7, 0.8);
  pine(c, 58, -3, 1.42);
  pine(c, 74, 10, 0.92);
  cabin(c, index);
  bonfire(c);
  for (const i of [0, 1]) {
    pine(c, -76 + i * 17, 22 + i * 9, 0.65 + i * 0.22);
    stone(c, 66 + i * 5, 23, 4 - i);
    stone(c, -47 + i * 6, 36, 3 - i);
  }
  for (let i = 0; i < 3; i++) {
    const px = -48 + 7 * i;
    c.fillStyle = '#80502d';
    c.fillRect(px, 17 + i * 3, 3, 11);
    if (i < 2)
      polygon(c, '#ae7139', px, 20 + i * 3, px + 8, 23 + i * 3, px + 8, 26 + i * 3, px, 23 + i * 3);
  }
  c.restore();
}
