import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Patch,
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
import { RenameChatConversation } from '../../application/use-cases/commands/rename-chat-conversation.js';
import { DeleteChatConversation } from '../../application/use-cases/commands/delete-chat-conversation.js';
import { SetChatConversationPinned } from '../../application/use-cases/commands/set-chat-conversation-pinned.js';
import { GetChatConversation } from '../../application/use-cases/queries/get-chat-conversation.js';
import { ListChatConversations } from '../../application/use-cases/queries/list-chat-conversations.js';
import { ChatRequestDto } from './dto/chat-request.dto.js';
import { RenameChatConversationDto } from './dto/rename-chat-conversation.dto.js';
import { PinChatConversationDto } from './dto/pin-chat-conversation.dto.js';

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
    private readonly listChatConversations: ListChatConversations,
    private readonly getChatConversation: GetChatConversation,
    private readonly renameChatConversation: RenameChatConversation,
    private readonly deleteChatConversation: DeleteChatConversation,
    private readonly setChatConversationPinned: SetChatConversationPinned,
  ) {}

  @Post()
  @HttpCode(HttpStatus.OK)
  chat(@Req() req: AuthenticatedRequest, @Body() body: ChatRequestDto) {
    this.verifyWebOrigin(req);
    return this.sendChat.handle(
      { id: req.auth.user.id as UUID, globalRole: req.auth.user.globalRole },
      {
        messages: body.messages,
        espaceId: body.espaceId,
        resourceIds: body.resourceIds,
        resourceName: body.resourceName,
        conversationId: body.conversationId,
        generateTitle: body.generateTitle,
        replaceFromMessageId: body.replaceFromMessageId,
      },
    );
  }

  @Get('conversations')
  conversations(@Req() req: AuthenticatedRequest) {
    return this.listChatConversations.execute(req.auth.user.id);
  }

  @Get('conversations/:id')
  async conversation(
    @Req() req: AuthenticatedRequest,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: UUID,
  ) {
    const conversation = await this.getChatConversation.execute(
      req.auth.user.id,
      id,
    );
    if (!conversation) {
      throw new NotFoundException('Cette conversation est introuvable.');
    }
    return conversation;
  }

  @Patch('conversations/:id')
  async renameConversation(
    @Req() req: AuthenticatedRequest,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: UUID,
    @Body() body: RenameChatConversationDto,
  ) {
    this.verifyWebOrigin(req);
    const conversation = await this.renameChatConversation.execute(
      req.auth.user.id,
      id,
      body.title,
    );
    if (!conversation) {
      throw new NotFoundException('Cette conversation est introuvable.');
    }
    return conversation;
  }

  @Delete('conversations/:id')
  @HttpCode(HttpStatus.NO_CONTENT)
  async removeConversation(
    @Req() req: AuthenticatedRequest,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: UUID,
  ) {
    this.verifyWebOrigin(req);
    const deleted = await this.deleteChatConversation.execute(req.auth.user.id, id);
    if (!deleted) {
      throw new NotFoundException('Cette conversation est introuvable.');
    }
  }

  @Patch('conversations/:id/pin')
  async pinConversation(
    @Req() req: AuthenticatedRequest,
    @Param('id', new ParseUUIDPipe({ version: '4' })) id: UUID,
    @Body() body: PinChatConversationDto,
  ) {
    this.verifyWebOrigin(req);
    const conversation = await this.setChatConversationPinned.execute(
      req.auth.user.id,
      id,
      body.pinned,
    );
    if (!conversation) {
      throw new NotFoundException('Cette conversation est introuvable.');
    }
    return conversation;
  }

  private verifyWebOrigin(req: AuthenticatedRequest) {
    if (req.cookies?.access_token) {
      verifyWebOrigin(req, this.config.getOrThrow<string>('auth.webOrigin'));
    }
  }
}
