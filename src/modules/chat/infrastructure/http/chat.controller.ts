import { RateLimit } from '../../../../shared/infrastructure/http/rate-limit.js';
import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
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
import { AskInConversation } from '../../application/use-cases/commands/ask-in-conversation/ask-in-conversation.js';
import { DeleteConversation } from '../../application/use-cases/commands/delete-conversation/delete-conversation.js';
import { RenameConversation } from '../../application/use-cases/commands/rename-conversation/rename-conversation.js';
import { SetConversationPinned } from '../../application/use-cases/commands/set-conversation-pinned/set-conversation-pinned.js';
import { ReportMessage } from '../../application/use-cases/commands/report-message/report-message.js';
import { SetMessageSaved } from '../../application/use-cases/commands/set-message-saved/set-message-saved.js';
import { GetConversation } from '../../application/use-cases/queries/get-conversation/get-conversation.js';
import { ListReportedAnswers } from '../../application/use-cases/queries/list-reported-answers/list-reported-answers.js';
import { RolesGuard } from '../../../auth/infrastructure/api/guard/roles.guard.js';
import { Roles } from '../../../auth/infrastructure/api/decorators/roles.decorator.js';
import { GlobalRole } from '../../../user/domain/enum/global-role.enum.js';
import { UserDirectory } from '../../../user/application/user-directory.js';
import { ListConversations } from '../../application/use-cases/queries/list-conversations/list-conversations.js';
import {
  ChatRequestDto,
  ListConversationsQueryDto,
  PinConversationDto,
  RenameConversationDto,
  ReportMessageDto,
  SaveMessageDto,
} from './dto/chat-request.dto.js';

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
    private readonly ask: AskInConversation,
    private readonly listConversations: ListConversations,
    private readonly getConversation: GetConversation,
    private readonly setSaved: SetMessageSaved,
    private readonly report: ReportMessage,
    private readonly config: ConfigService,
    private readonly reported: ListReportedAnswers,
    private readonly directory: UserDirectory,
    private readonly renameConversation: RenameConversation,
    private readonly pinConversation: SetConversationPinned,
    private readonly deleteConversation: DeleteConversation,
  ) {}

  private actor(req: AuthenticatedRequest) {
    return { id: req.auth.user.id as UUID, globalRole: req.auth.user.globalRole };
  }

  private mutation(req: AuthenticatedRequest) {
    if (req.cookies?.access_token) {
      verifyWebOrigin(req, this.config.getOrThrow<string>('auth.webOrigin'));
    }
  }

  /** Asks the assistant; the exchange is recorded in a conversation (new or given). */
  // Chaque question coûte un appel au modèle : 20 par minute et par utilisateur.
  @RateLimit({ limit: 20, windowMs: 60_000 })
  @Post()
  @HttpCode(HttpStatus.OK)
  chat(@Req() req: AuthenticatedRequest, @Body() body: ChatRequestDto) {
    this.mutation(req);
    return this.ask.handle(this.actor(req), {
      conversationId: body.conversationId,
      messages: body.messages,
      espaceId: body.espaceId,
      resourceIds: body.resourceIds,
      resourceName: body.resourceName,
      generateTitle: body.generateTitle,
      replaceFromMessageId: body.replaceFromMessageId,
    });
  }

  /** Answers reported as incorrect, with the question and the reporter (platform follow-up). */
  @Get('reports')
  @UseGuards(RolesGuard)
  @Roles(GlobalRole.SUPER_ADMIN)
  async reports(@Query() query: ListConversationsQueryDto) {
    const page = await this.reported.handle(query.page, query.limit);
    const users = await this.directory.summaries(page.items.map((item) => item.userId));
    return {
      ...page,
      items: page.items.map((item) => ({
        id: item.answer.id,
        conversationId: item.answer.conversationId,
        conversationTitle: item.conversationTitle,
        question: item.question,
        answer: item.answer.content,
        model: item.answer.model,
        references: item.answer.references,
        answeredAt: item.answer.createdAt,
        reportedAt: item.answer.reportedAt,
        reason: item.answer.reportReason,
        user: users.get(item.userId) ?? null,
      })),
    };
  }

  @Get('conversations')
  conversations(@Req() req: AuthenticatedRequest, @Query() query: ListConversationsQueryDto) {
    return this.listConversations.handle(this.actor(req).id, query.page, query.limit);
  }

  @Get('conversations/:id')
  conversation(
    @Req() req: AuthenticatedRequest,
    @Param('id', new ParseUUIDPipe()) id: UUID,
  ) {
    return this.getConversation.handle(this.actor(req), id);
  }

  @Patch('conversations/:id')
  rename(
    @Req() req: AuthenticatedRequest,
    @Param('id', new ParseUUIDPipe()) id: UUID,
    @Body() body: RenameConversationDto,
  ) {
    this.mutation(req);
    return this.renameConversation.handle(this.actor(req).id, id, body.title);
  }

  @Patch('conversations/:id/pin')
  pin(
    @Req() req: AuthenticatedRequest,
    @Param('id', new ParseUUIDPipe()) id: UUID,
    @Body() body: PinConversationDto,
  ) {
    this.mutation(req);
    return this.pinConversation.handle(this.actor(req).id, id, body.pinned);
  }

  @Delete('conversations/:id')
  @HttpCode(HttpStatus.NO_CONTENT)
  async remove(
    @Req() req: AuthenticatedRequest,
    @Param('id', new ParseUUIDPipe()) id: UUID,
  ): Promise<void> {
    this.mutation(req);
    await this.deleteConversation.handle(this.actor(req).id, id);
  }

  @Put('messages/:id/saved')
  saved(
    @Req() req: AuthenticatedRequest,
    @Param('id', new ParseUUIDPipe()) id: UUID,
    @Body() body: SaveMessageDto,
  ) {
    this.mutation(req);
    return this.setSaved.handle(this.actor(req).id, id, body.saved);
  }

  @Post('messages/:id/report')
  @HttpCode(HttpStatus.OK)
  reportMessage(
    @Req() req: AuthenticatedRequest,
    @Param('id', new ParseUUIDPipe()) id: UUID,
    @Body() body: ReportMessageDto,
  ) {
    this.mutation(req);
    return this.report.handle(this.actor(req).id, id, body.reason);
  }
}
