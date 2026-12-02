import { BadRequestException } from '@nestjs/common';

const PNG = Buffer.from('89504e470d0a1a0a', 'hex');
const JPEG = Buffer.from('ffd8ff', 'hex');
const PDF = Buffer.from('%PDF-');

export function validateUploadSignature(file: Express.Multer.File | undefined): void {
  if (!file) return;
  const { buffer, mimetype } = file;

  const valid = {
    'image/png': buffer.subarray(0, PNG.length).equals(PNG),
    'image/jpeg': buffer.subarray(0, JPEG.length).equals(JPEG),
    'application/pdf': buffer.subarray(0, PDF.length).equals(PDF),
    'image/webp': buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WEBP',
  };

  if (!Object.prototype.hasOwnProperty.call(valid, mimetype) || !valid[mimetype as keyof typeof valid]) {
    throw new BadRequestException('Le contenu du fichier ne correspond pas au format annoncé.');
  }
}
