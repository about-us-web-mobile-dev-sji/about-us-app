import type { UUID } from 'node:crypto';
import type { MediaCategorie } from '../enums/media-categorie.enum.js';

/** A previous version of a document, kept when the document is replaced (§4.1, §4.5). */
export interface MediaVersion {
  id: UUID;
  mediaId: UUID;
  version: string;
  nom: string;
  url: string;
  taille: number;
  typeFichier: string;
  categorie: MediaCategorie;
  storageKey: string;
  createdAt: Date;
  replacedAt: Date;
  replacedBy: UUID | null;
}
