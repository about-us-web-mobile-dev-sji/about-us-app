import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Post,
  Req,
  UseGuards,
  UsePipes,
  ValidationPipe,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { UUID } from 'node:crypto';
import {
  AuthGuard,
  type AuthenticatedRequest,
} from '../../../auth/infrastructure/api/guard/auth.guard.js';
import { verifyWebOrigin } from '../../../auth/infrastructure/api/auth-transport.js';
import { SendChat } from '../../application/use-cases/commands/send-chat/send-chat.js';
import { ChatRequestDto } from './dto/chat-request.dto.js';

@Controller('chat')
@UseGuards(AuthGuard)
@UsePipes(
  new ValidationPipe({
    transform: true,
    whitelist: true,
    forbidNonWhitelisted: true,
  }),
)
export class ChatController {
  constructor(
    private readonly sendChat: SendChat,
    private readonly config: ConfigService,
  ) {}

  @Post()
  @HttpCode(HttpStatus.OK)
  chat(@Req() req: AuthenticatedRequest, @Body() body: ChatRequestDto) {
    if (req.cookies?.access_token) {
      verifyWebOrigin(req, this.config.getOrThrow<string>('auth.webOrigin'));
    }
    return this.sendChat.handle(
      { id: req.auth.user.id as UUID, globalRole: req.auth.user.globalRole },
      {
        messages: body.messages,
        espaceId: body.espaceId,
        resourceIds: body.resourceIds,
      },
    );
  }
}
