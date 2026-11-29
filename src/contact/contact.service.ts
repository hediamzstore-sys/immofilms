import { Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { appendFile, mkdir, writeFile } from 'fs/promises';
import { join } from 'path';
import { CreateContactDto } from './dto/create-contact.dto';
import { MailService } from './mail.service';
import { LeadPhoto, preparePhotos, UploadedPhoto } from './photos';

export interface Lead {
  date: string;
  nom: string;
  telephone: string;
  email: string;
  message: string;
  formule?: string;
  ip: string;
  /** Noms des photos jointes (enregistrées dans data/uploads/<dossier>/). */
  photos?: string[];
  photosDir?: string;
}

@Injectable()
export class ContactService {
  private readonly logger = new Logger(ContactService.name);
  private readonly dataDir = join(process.cwd(), 'data');

  constructor(private readonly mail: MailService) {}

  /** Traite la demande et renvoie le nombre de photos reçues. */
  async handle(dto: CreateContactDto, ip: string, files?: UploadedPhoto[]): Promise<number> {
    // Robot détecté : on répond « OK » sans rien faire.
    if (dto.website) {
      this.logger.warn(`Envoi ignoré (champ piège rempli) depuis ${ip}`);
      return 0;
    }

    const photos = preparePhotos(files);

    const lead: Lead = {
      date: new Date().toISOString(),
      nom: dto.nom,
      telephone: dto.telephone,
      email: dto.email,
      message: dto.message ?? '',
      formule: dto.formule,
      ip,
    };

    // 1) Copie de sécurité locale : aucune demande perdue, même si l'email échoue.
    if (photos.length) {
      lead.photos = photos.map((p) => p.filename);
      lead.photosDir = await this.savePhotos(lead, photos);
    }
    const saved = await this.save(lead);

    // 2) Notification par email, avec les photos en pièces jointes.
    await this.mail.ensureReady();
    let mailed = false;
    if (this.mail.isConfigured()) {
      try {
        await this.mail.sendLead(lead, photos);
        mailed = true;
      } catch (err) {
        this.logger.error(`Échec de l'envoi email : ${(err as Error).message}`);
        // Pièces jointes refusées (trop lourdes…) : on prévient quand même, sans les photos.
        if (photos.length) {
          try {
            await this.mail.sendLead(lead, [], true);
            mailed = true;
          } catch (err2) {
            this.logger.error(`Échec de l'envoi email sans photos : ${(err2 as Error).message}`);
          }
        }
      }
    } else {
      this.logger.warn('SMTP non configuré : la demande est seulement enregistrée dans data/leads.jsonl');
    }

    this.logger.log(
      `Nouvelle demande de démo : ${lead.nom} <${lead.email}>${photos.length ? ` (${photos.length} photo(s))` : ''}`,
    );

    if (!saved && !mailed) {
      throw new ServiceUnavailableException(
        "L'envoi n'a pas abouti. Merci de nous contacter directement par email ou WhatsApp.",
      );
    }
    return photos.length;
  }

  /** Enregistre les photos dans data/uploads/<date>-<nom>/ ; renvoie le dossier (ou undefined en cas d'échec). */
  private async savePhotos(lead: Lead, photos: LeadPhoto[]): Promise<string | undefined> {
    const slug =
      lead.nom
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 40) || 'demande';
    const folder = `${lead.date.replace(/[:.]/g, '-')}-${slug}`;
    const dir = join(this.dataDir, 'uploads', folder);
    try {
      await mkdir(dir, { recursive: true });
      for (const p of photos) await writeFile(join(dir, p.filename), p.buffer);
      return join('data', 'uploads', folder);
    } catch (err) {
      this.logger.error(`Impossible d'enregistrer les photos : ${(err as Error).message}`);
      return undefined;
    }
  }

  private async save(lead: Lead): Promise<boolean> {
    try {
      await mkdir(this.dataDir, { recursive: true });
      await appendFile(join(this.dataDir, 'leads.jsonl'), JSON.stringify(lead) + '\n', 'utf8');
      return true;
    } catch (err) {
      this.logger.error(`Impossible d'enregistrer la demande : ${(err as Error).message}`);
      return false;
    }
  }
}
