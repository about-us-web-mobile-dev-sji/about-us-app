import { IsEnum, IsMimeType, IsOptional, IsString, MaxLength, MinLength } from 'class-validator';
import { MediaCategorie } from '../../../domain/enums/media-categorie.enum.js';

export class ReplaceMediaDto {
  /** New name; the current name is kept when omitted. */
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(255)
  nom?: string;

  @IsEnum(MediaCategorie)
  categorie!: MediaCategorie;

  @IsString()
  @MinLength(1)
  @MaxLength(255)
  fileName!: string;

  @IsMimeType()
  mimeType!: string;

  @IsString()
  @MinLength(1)
  contentBase64!: string;
}
