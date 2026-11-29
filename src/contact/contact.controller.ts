import { BadRequestException, Body, Controller, HttpCode, Ip, Post, UploadedFiles, UseInterceptors } from '@nestjs/common';
import { FilesInterceptor } from '@nestjs/platform-express';
import { Throttle } from '@nestjs/throttler';
import { ContactService } from './contact.service';
import { CreateContactDto } from './dto/create-contact.dto';
import { ACCEPTED_TYPES, MAX_PHOTO_BYTES, MAX_PHOTOS, UploadedPhoto } from './photos';

const LIMIT = Number(process.env.CONTACT_RATE_LIMIT) || 5;

@Controller('contact')
export class ContactController {
  constructor(private readonly contact: ContactService) {}

  /**
   * Demande de démo gratuite envoyée depuis le formulaire du site.
   * Accepte un envoi classique (JSON) ou un formulaire avec photos (multipart, champ « photos »).
   */
  @Post()
  @HttpCode(200)
  @Throttle({ default: { ttl: 60 * 60_000, limit: LIMIT } })
  @UseInterceptors(
    // Sans « storage » ni « dest », les fichiers restent en mémoire.
    FilesInterceptor('photos', MAX_PHOTOS, {
      limits: { fileSize: MAX_PHOTO_BYTES, files: MAX_PHOTOS, fields: 20, fieldSize: 10_000 },
      fileFilter: (_req: unknown, file: { mimetype: string; originalname: string }, cb: (error: Error | null, accept: boolean) => void) => {
        const type = (file.mimetype || '').toLowerCase();
        // Certains téléphones envoient les photos HEIC sans type précis : le contenu est vérifié ensuite.
        if (ACCEPTED_TYPES.includes(type) || type === 'application/octet-stream' || type === '') return cb(null, true);
        cb(new BadRequestException(`« ${file.originalname} » n'est pas une photo acceptée (JPG, PNG, WebP ou HEIC).`), false);
      },
    }),
  )
  async create(@Body() dto: CreateContactDto, @Ip() ip: string, @UploadedFiles() files?: UploadedPhoto[]) {
    const count = await this.contact.handle(dto, ip, files);
    return {
      ok: true,
      photos: count,
      message:
        'Merci ! Votre demande est bien partie' +
        (count ? ` avec ${count} photo${count > 1 ? 's' : ''}` : '') +
        '. Nous revenons vers vous très rapidement avec votre démo.',
    };
  }
}
