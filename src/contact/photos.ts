import { BadRequestException } from '@nestjs/common';

/** Photos jointes au formulaire « Recevoir ma démo gratuite ». */
export const MAX_PHOTOS = 20;
/** Taille maximale d'une photo (le site les allège avant l'envoi). */
export const MAX_PHOTO_BYTES = 10 * 1024 * 1024;
/** Taille totale maximale, pour que l'email reste sous la limite du serveur de messagerie. */
export const MAX_TOTAL_BYTES = 18 * 1024 * 1024;

/** Fichier reçu (stockage en mémoire). */
export interface UploadedPhoto {
  originalname: string;
  mimetype: string;
  size: number;
  buffer: Buffer;
}

/** Photo vérifiée, prête à être enregistrée et jointe à l'email. */
export interface LeadPhoto {
  filename: string;
  mimetype: string;
  size: number;
  buffer: Buffer;
}

const EXTENSIONS: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/heic': 'heic',
  'image/heif': 'heif',
};

export const ACCEPTED_TYPES = Object.keys(EXTENSIONS);

/** Reconnaît le vrai format d'après le contenu du fichier, pas seulement son nom. */
function detectType(buf: Buffer): string | null {
  if (buf.length < 12) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') return 'image/webp';
  if (buf.toString('ascii', 4, 8) === 'ftyp') {
    const brand = buf.toString('ascii', 8, 12);
    if (['heic', 'heix', 'heim', 'heis', 'hevc', 'hevx'].includes(brand)) return 'image/heic';
    if (['mif1', 'msf1'].includes(brand)) return 'image/heif';
  }
  return null;
}

/** Nom de fichier sûr, numéroté dans l'ordre choisi par le client : 01-salon.jpg, 02-cuisine.jpg… */
function safeName(original: string, index: number, ext: string): string {
  const base = original
    .replace(/\.[^.]*$/, '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 50);
  return `${String(index + 1).padStart(2, '0')}${base ? '-' + base : ''}.${ext}`;
}

/** Vérifie les photos reçues et les prépare. Lève une erreur claire en français si besoin. */
export function preparePhotos(files: UploadedPhoto[] | undefined): LeadPhoto[] {
  const list = files ?? [];
  if (list.length > MAX_PHOTOS) {
    throw new BadRequestException(`Vous pouvez joindre ${MAX_PHOTOS} photos au maximum.`);
  }
  const total = list.reduce((sum, f) => sum + f.size, 0);
  if (total > MAX_TOTAL_BYTES) {
    throw new BadRequestException(
      'Les photos sont trop lourdes au total. Envoyez-en moins, ou envoyez le reste par WhatsApp ou par email.',
    );
  }
  return list.map((f, i) => {
    const type = detectType(f.buffer);
    if (!type) {
      throw new BadRequestException(`« ${f.originalname} » n'est pas une photo acceptée (JPG, PNG, WebP ou HEIC).`);
    }
    return { filename: safeName(f.originalname, i, EXTENSIONS[type]), mimetype: type, size: f.size, buffer: f.buffer };
  });
}
