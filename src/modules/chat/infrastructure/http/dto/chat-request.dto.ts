import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  MinLength,
  ValidateNested,
} from 'class-validator';
import type { UUID } from 'node:crypto';

export class ChatMessageDto {
  @IsIn(['user', 'model'])
  role!: 'user' | 'model';

  @IsString()
  @MinLength(1)
  @MaxLength(15000)
  content!: string;
}

export class ChatRequestDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(20)
  @ValidateNested({ each: true })
  @Type(() => ChatMessageDto)
  messages!: ChatMessageDto[];

  @IsOptional()
  @IsUUID()
  espaceId?: UUID;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(100)
  @IsUUID('4', { each: true })
  resourceIds?: UUID[];

  @IsOptional()
  @IsString()
  @MaxLength(512)
  resourceName?: string;

  @IsOptional()
  @IsUUID('4')
  conversationId?: UUID;

  @IsOptional()
  @IsBoolean()
  generateTitle?: boolean;

  @IsOptional()
  @IsUUID('4')
  replaceFromMessageId?: UUID;
}
