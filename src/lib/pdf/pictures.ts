import { entryImageUrl } from '@/lib/entry-images';
import { getBlockImage } from '@/lib/block-images';

/** Pictures of a document, ready for paper: opaque, no larger than needed and with their corners already round. */
export interface PictureLook {
  /** In points. */
  width: number; maxHeight?: number;
  /** Fills these proportions, cutting what is left over. */
  ratio?: number;
  radius?: number; round?: boolean; under?: string;
}
export interface Picture { image: string; width: number; height: number }

const DENSITY = 2.8;
const sources = new Map<string, Promise<HTMLImageElement>>();

async function open(source: string): Promise<HTMLImageElement> {
  let address: string | null = source;
  let local: string | undefined;
  if (source.startsWith('knote-asset:')) {
    const blob = await getBlockImage(source.slice('knote-asset:'.length));
    if (!blob) throw new Error();
    address = local = URL.createObjectURL(blob);
  } else if (!/^data:image\/|^blob:/i.test(source)) address = await entryImageUrl(source) ?? source;
  try {
    const image = new Image();
    image.crossOrigin = 'anonymous';
    image.referrerPolicy = 'no-referrer';
    image.src = address;
    await image.decode();
    return image;
  } finally { if (local) URL.revokeObjectURL(local); }
}
function opened(source: string): Promise<HTMLImageElement> {
  let image = sources.get(source);
  if (!image) {
    image = open(source).catch((cause: unknown) => { throw new Error('No se pudo incluir una imagen en el PDF. Comprueba que se puede abrir desde el documento.', { cause }); });
    sources.set(source, image);
    // Exporting again right away is common; keeping every picture for ever is not worth it.
    void image.catch(() => undefined).then(() => setTimeout(() => sources.delete(source), 60_000));
  }
  return image;
}

export async function picture(source: string, look: PictureLook): Promise<Picture> {
  const image = await opened(source);
  const natural = image.naturalWidth / Math.max(1, image.naturalHeight) || 1;
  const ratio = look.ratio ?? natural;
  // A small picture is not blown up beyond what its pixels allow.
  let width = look.ratio ? look.width : Math.min(look.width, Math.max(60, image.naturalWidth * .75));
  let height = width / ratio;
  if (look.maxHeight && height > look.maxHeight) { height = look.maxHeight; width = look.ratio ? width : height * ratio; }
  const box = width / height;
  const [cutWidth, cutHeight] = natural > box ? [image.naturalHeight * box, image.naturalHeight] : [image.naturalWidth, image.naturalWidth / box];
  const scale = Math.min(DENSITY, cutWidth / width);
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  const context = canvas.getContext('2d');
  if (!context) throw new Error('No se pudo preparar una imagen del PDF.');
  context.fillStyle = look.under ?? '#ffffff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  const radius = (look.round ? Math.min(width, height) / 2 : look.radius ?? 0) * scale;
  if (radius) { context.beginPath(); context.roundRect(0, 0, canvas.width, canvas.height, radius); context.clip(); }
  context.fillStyle = '#ffffff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(image, (image.naturalWidth - cutWidth) / 2, (image.naturalHeight - cutHeight) / 2, cutWidth, cutHeight, 0, 0, canvas.width, canvas.height);
  return { image: canvas.toDataURL('image/jpeg', .9), width, height };
}

/** The same, without giving up on the document when a decoration cannot be loaded. */
export const tryPicture = (source: unknown, look: PictureLook): Promise<Picture | null> => typeof source === 'string' && source ? picture(source, look).catch(() => null) : Promise.resolve(null);

const step = (from: number, to: number, value: number) => { const at = Math.min(1, Math.max(0, (value - from) / (to - from))); return at * at * (3 - 2 * at); };

/** The ribbed glass of KNote (see RibbedGlass.vue), still and in the colour of the page, at the foot of a dark box. Nothing where there is no canvas. */
export function glass(width: number, height: number, tone: string, { radius = 0, under = '#ffffff', rib = 44, tall = height } = {}): string | null {
  const canvas = document.createElement('canvas');
  const context = canvas.getContext('2d');
  if (!context) return null;
  const scale = Math.min(2, 1300 / Math.max(width, height));
  const [w, h] = [canvas.width, canvas.height] = [Math.round(width * scale), Math.round(height * scale)];
  const red = [1, 3, 5].map((at) => Number.parseInt(tone.slice(at, at + 2), 16) / 255);
  const [deep, blush, ink, light] = [red.map((part) => part * .38), red.map((part) => part + (1 - part) * .48), [.039, .039, .043], [.98, .95, .95]];
  const layers: [number[], number, number][] = [[light, 0, .15], [ink, .17, .3], [red, .33, .47], [blush, .56, .8], [deep, .84, 1.12]];
  const ribs = Math.max(5, Math.round(width / rib));
  const image = context.createImageData(w, h), foot = Math.min(1, tall / height), sky = Math.round(h * (1 - foot));
  const color = [0, 0, 0];
  for (let x = 0; x < w; x += 1) {
    const place = x / w * ribs, u = place - Math.floor(place), across = (Math.floor(place) + .5) / ribs;
    const crest = .47 + across * .22 + .035 * Math.sin(across * 5.2) + .02 * Math.sin(across * 11);
    const bend = u ** 1.7 * .22 + u * .04;
    const px = u * w / ribs / scale;
    const shade = 1 - .3 * step(.72, 1, u), glow = .1 * (1 - step(0, 1.6, px)) + .022 * (1 - step(0, .35, u));
    for (let y = 0; y < h; y += 1) {
      const down = (y - sky) / (h - sky), v = (crest - bend - (1 - down)) / .56;
      for (let part = 0; part < 3; part += 1) color[part] = ink[part];
      for (const [layer, from, to] of layers) { const share = step(from, to, v); if (share) for (let part = 0; part < 3; part += 1) color[part] += (layer[part] - color[part]) * share; }
      // It melts into the ink above it, so that the words over it are always on black.
      const fade = step(0, .5, down);
      const at = (y * w + x) * 4;
      for (let part = 0; part < 3; part += 1) image.data[at + part] = 255 * (ink[part] + (color[part] * shade + glow - ink[part]) * fade);
      image.data[at + 3] = 255;
    }
  }
  context.putImageData(image, 0, 0);
  if (radius) {
    context.globalCompositeOperation = 'destination-in';
    context.beginPath();
    context.roundRect(0, 0, w, h, radius * scale);
    context.fill();
    context.globalCompositeOperation = 'destination-over';
    context.fillStyle = under;
    context.fillRect(0, 0, w, h);
  }
  return canvas.toDataURL('image/jpeg', .92);
}

/** Two pictures of the same box: the photograph and, over it, the shade that lets white words be read. */
export async function shadedPicture(source: string, width: number, height: number, { radius = 0, under = '#ffffff' } = {}): Promise<string | null> {
  const image = await opened(source).catch(() => null);
  const canvas = document.createElement('canvas');
  const context = canvas.getContext('2d');
  if (!image || !context) return null;
  const scale = Math.min(2.4, 1500 / Math.max(width, height));
  const [w, h] = [canvas.width, canvas.height] = [Math.round(width * scale), Math.round(height * scale)];
  context.fillStyle = under;
  context.fillRect(0, 0, w, h);
  if (radius) { context.beginPath(); context.roundRect(0, 0, w, h, radius * scale); context.clip(); }
  const cover = Math.max(w / image.naturalWidth, h / image.naturalHeight);
  context.drawImage(image, (w - image.naturalWidth * cover) / 2, (h - image.naturalHeight * cover) / 2, image.naturalWidth * cover, image.naturalHeight * cover);
  const shade = context.createLinearGradient(0, 0, 0, h);
  shade.addColorStop(0, 'rgb(10 10 11 / .18)');
  shade.addColorStop(1, 'rgb(10 10 11 / .86)');
  context.fillStyle = shade;
  context.fillRect(0, 0, w, h);
  return canvas.toDataURL('image/jpeg', .9);
}
