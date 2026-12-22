import {
  REMOTE_SPARK_ICON_MAX_BYTES,
  REMOTE_SPARK_ICON_SIZE,
  type RegistryIcon,
} from '@spark-outpost/contracts';

interface Placement {
  x: number;
  y: number;
  width: number;
  height: number;
}

export function fitSquare(width: number, height: number, side: number): Placement {
  const from = width > 0 && height > 0 ? { width, height } : { width: 1, height: 1 };
  const scale = side / Math.max(from.width, from.height);
  const drawn = { width: from.width * scale, height: from.height * scale };
  return { ...drawn, x: (side - drawn.width) / 2, y: (side - drawn.height) / 2 };
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('The icon could not be read.'));
    image.src = url;
  });
}

function canvasPng(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (png) => (png ? resolve(png) : reject(new Error('The icon could not be saved.'))),
      'image/png',
    );
  });
}

function bytesOf(base64: string): Uint8Array<ArrayBuffer> {
  return Uint8Array.from(atob(base64), (character) => character.charCodeAt(0));
}

async function base64Of(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  return btoa(Array.from(bytes, (byte) => String.fromCharCode(byte)).join(''));
}

export async function registryIconPng(icon: RegistryIcon): Promise<string> {
  const url = URL.createObjectURL(new Blob([bytesOf(icon.data)], { type: icon.type }));
  try {
    const image = await loadImage(url);
    const canvas = document.createElement('canvas');
    canvas.width = REMOTE_SPARK_ICON_SIZE;
    canvas.height = REMOTE_SPARK_ICON_SIZE;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('The icon could not be drawn.');
    const at = fitSquare(image.naturalWidth, image.naturalHeight, REMOTE_SPARK_ICON_SIZE);
    context.drawImage(image, at.x, at.y, at.width, at.height);
    const png = await canvasPng(canvas);
    if (png.size > REMOTE_SPARK_ICON_MAX_BYTES) throw new Error('The icon is too large.');
    return await base64Of(png);
  } finally {
    URL.revokeObjectURL(url);
  }
}
