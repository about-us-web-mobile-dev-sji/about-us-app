import { IsBoolean } from 'class-validator';

export class PinChatConversationDto {
  @IsBoolean()
  pinned!: boolean;
}
