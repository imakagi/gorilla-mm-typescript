export type ImageKind = 'jpeg' | 'png' | 'webp' | 'gif';

export function detectImageKind(bytes: Uint8Array): ImageKind | null {
  const hex = Array.from(bytes.slice(0, 12)).map((b) => b.toString(16).padStart(2, '0')).join('');
  if (hex.startsWith('ffd8ff')) return 'jpeg';
  if (hex.startsWith('89504e47')) return 'png';
  if (hex.startsWith('47494638')) return 'gif';
  if (hex.startsWith('52494646') && hex.slice(16, 24) === '57454250') return 'webp';
  return null;
}

export async function validateImageFile(file: File): Promise<boolean> {
  const allowed = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
  if (file.type && !allowed.includes(file.type)) return false;
  const buf = await file.slice(0, 12).arrayBuffer();
  return detectImageKind(new Uint8Array(buf)) !== null;
}

export function validateImageDataUrl(dataUrl: string): boolean {
  const match = /^data:image\/(jpeg|png|webp|gif);base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl || '');
  if (!match) return false;
  try {
    const head = atob(match[2].slice(0, 32));
    const bytes = new Uint8Array(head.length);
    for (let i = 0; i < head.length; i++) bytes[i] = head.charCodeAt(i);
    return detectImageKind(bytes) === match[1];
  } catch {
    return false;
  }
}

export function fileToDataUrl(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error || new Error('Could not read file.'));
    reader.readAsDataURL(file);
  });
}

async function loadImage(file: Blob): Promise<HTMLImageElement> {
  const url = URL.createObjectURL(file);
  try {
    return await new Promise<HTMLImageElement>((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('Could not process image.'));
      img.src = url;
    });
  } finally {
    URL.revokeObjectURL(url);
  }
}

export interface CompressOpts { maxDim?: number; quality?: number }

function resolveOpts(
  maxDimOrOpts?: number | CompressOpts,
  quality?: number,
): Required<CompressOpts> {
  if (typeof maxDimOrOpts === 'object') {
    return { maxDim: maxDimOrOpts.maxDim ?? 1280, quality: maxDimOrOpts.quality ?? 0.82 };
  }
  return { maxDim: maxDimOrOpts ?? 1280, quality: quality ?? 0.82 };
}

function scaledCanvas(img: HTMLImageElement, maxDim: number): HTMLCanvasElement {
  let { width, height } = img;
  if (width > maxDim || height > maxDim) {
    const s = maxDim / Math.max(width, height);
    width = Math.round(width * s);
    height = Math.round(height * s);
  }
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, width);
  canvas.height = Math.max(1, height);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas unavailable.');
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  return canvas;
}

export async function compressImage(
  file: File,
  maxDim?: number | CompressOpts,
  quality?: number,
): Promise<string> {
  const opts = resolveOpts(maxDim, quality);
  const img = await loadImage(file);
  return scaledCanvas(img, opts.maxDim).toDataURL('image/jpeg', opts.quality);
}

export async function compressImageToBuffer(
  file: File,
  maxDim?: number | CompressOpts,
  quality?: number,
): Promise<ArrayBuffer> {
  const opts = resolveOpts(maxDim, quality);
  const img = await loadImage(file);
  const canvas = scaledCanvas(img, opts.maxDim);
  const blob = await new Promise<Blob | null>((resolve) => {
    canvas.toBlob(resolve, 'image/jpeg', opts.quality);
  });
  if (!blob) throw new Error('Image encoding failed.');
  return blob.arrayBuffer();
}

export async function compressAvatar(
  file: File,
  opts: { size?: number; quality?: number } = {},
): Promise<string> {
  const size = opts.size ?? 224;
  const quality = opts.quality ?? 0.82;
  const img = await loadImage(file);
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas unavailable.');
  ctx.fillStyle = '#1C2230';
  ctx.fillRect(0, 0, size, size);
  const scale = Math.max(size / img.width, size / img.height);
  const w = img.width * scale;
  const h = img.height * scale;
  ctx.drawImage(img, (size - w) / 2, (size - h) / 2, w, h);
  let dataUrl = canvas.toDataURL('image/jpeg', quality);
  if (dataUrl.length > 220 * 1024) dataUrl = canvas.toDataURL('image/jpeg', 0.65);
  return dataUrl;
}
export const cropAvatar = compressAvatar;
