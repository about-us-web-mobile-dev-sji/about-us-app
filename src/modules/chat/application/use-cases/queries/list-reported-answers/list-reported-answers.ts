import type { PaginatedResult } from '../../../../../../shared/domain/pagination.js';
import type { ReportedAnswer } from '../../../../domain/entities/conversation.js';
import type { ConversationRepository } from '../../../../domain/repositories/i-conversation.repository.js';

/** Answers reported as incorrect, for the platform administrator's follow-up (§4.5). */
export class ListReportedAnswers {
  constructor(private readonly conversations: ConversationRepository) {}

  handle(page = 1, limit = 20): Promise<PaginatedResult<ReportedAnswer>> {
    return this.conversations.listReported({
      page: Math.max(1, page),
      limit: Math.min(100, Math.max(1, limit)),
    });
  }
}
