import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsInt,
  Max,
  Min,
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsIn,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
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
  /** Continue an existing conversation; the history then comes from the server. */
  @IsOptional()
  @IsUUID()
  conversationId?: UUID;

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

  /** Name of the resource the question is about, shown again with the question. */
  @IsOptional()
  @IsString()
  @MaxLength(512)
  resourceName?: string;

  /** New conversation only: let the assistant propose a short title. */
  @IsOptional()
  @IsBoolean()
  generateTitle?: boolean;

  /** Rewrite this question of the conversation (it and what follows are replaced). */
  @IsOptional()
  @IsUUID()
  replaceFromMessageId?: UUID;
}

export class RenameConversationDto {
  @IsString()
  @Matches(/\S/, { message: 'title must not be blank' })
  @MaxLength(255)
  title!: string;
}

export class PinConversationDto {
  @IsBoolean()
  pinned!: boolean;
}

export class ListConversationsQueryDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;
}

export class SaveMessageDto {
  @IsBoolean()
  saved!: boolean;
}

export class ReportMessageDto {
  @IsString()
  @MinLength(1)
  @MaxLength(1000)
  reason!: string;
}
