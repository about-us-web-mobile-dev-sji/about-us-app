import { IsOptional, IsString, IsUUID, MaxLength } from 'class-validator';
import type { UUID } from 'node:crypto';

export class ListRessourcesDto {
  /** Without it, the resources of every space the user may read. */
  @IsOptional()
  @IsUUID()
  espaceId?: UUID;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  search?: string;
}
