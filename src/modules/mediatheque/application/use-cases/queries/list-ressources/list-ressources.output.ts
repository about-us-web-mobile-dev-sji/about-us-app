import type { UUID } from 'node:crypto';
import type { MediaCategorie } from '../../../../domain/enums/media-categorie.enum.js';
import type { IndexingStatus } from '../../../gateways/i-ai-indexer.gateway.js';

export interface ListRessourcesItem {
  id: UUID;
  nom: string;
  url: string;
  taille: number;
  typeFichier: string;
  categorie: MediaCategorie;
  createdAt: Date;
  espaceId: UUID;
  version: string;
  /** Processing state in the AI service (§3.1). */
  indexing: IndexingStatus;
}

export interface ListRessourcesOutput {
  items: ListRessourcesItem[];
}
