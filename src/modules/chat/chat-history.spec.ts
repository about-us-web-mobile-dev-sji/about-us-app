import { randomUUID, type UUID } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import type { MediaRepository } from '../mediatheque/domain/repositories/i-media.repository.js';
import { Ressource } from '../mediatheque/domain/entities/ressource.entity.js';
import { MediaCategorie } from '../mediatheque/domain/enums/media-categorie.enum.js';
import type { ReadableSpacesResolver } from '../spaces/application/services/readable-spaces.resolver.js';
import { GlobalRole } from '../user/domain/enum/global-role.enum.js';
import type { AiChatReference, AiChatRequest } from './application/gateways/i-ai-chat.gateway.js';
import { InMemoryConversationRepository } from './application/testing/in-memory-conversation.repository.js';
import { AskInConversation, HISTORY_LIMIT } from './application/use-cases/commands/ask-in-conversation/ask-in-conversation.js';
import { ReportMessage } from './application/use-cases/commands/report-message/report-message.js';
import type { SendChat } from './application/use-cases/commands/send-chat/send-chat.js';
import { SetMessageSaved } from './application/use-cases/commands/set-message-saved/set-message-saved.js';
import { GetConversation } from './application/use-cases/queries/get-conversation/get-conversation.js';
import { ListConversations } from './application/use-cases/queries/list-conversations/list-conversations.js';
import { ListReportedAnswers } from './application/use-cases/queries/list-reported-answers/list-reported-answers.js';
import { ConversationNotFoundException } from './domain/exceptions/conversation-not-found.exception.js';
import { MessageNotFoundException } from './domain/exceptions/message-not-found.exception.js';

const ME = { id: randomUUID(), globalRole: GlobalRole.USER };
const OTHER = { id: randomUUID(), globalRole: GlobalRole.USER };
const SPACE = randomUUID();
const RESOURCE = randomUUID();

const reference: AiChatReference = {
  resourceId: RESOURCE,
  espaceId: SPACE,
  version: 2,
  page: 3,
  text: 'Article 4 : les cours commencent à 8 h.',
  nom: 'Règlement.pdf',
};

function fakeSendChat(answer = 'Les cours commencent à 8 h.') {
  const requests: AiChatRequest['messages'][] = [];
  const sendChat = {
    handleWithScope: vi.fn(async (_actor, input: { messages: AiChatRequest['messages'] }) => {
      requests.push(input.messages);
      return {
        response: { message: { role: 'model' as const, content: answer }, references: [reference], model: 'gemini-test' },
        allowedEspaceIds: [SPACE],
      };
    }),
  } as unknown as SendChat;
  return { sendChat, requests };
}

const ask = (content: string) => [{ role: 'user' as const, content }];

describe('AskInConversation', () => {
  it('crée une conversation et enregistre la question, la réponse, le modèle, les passages et le périmètre', async () => {
    const repo = new InMemoryConversationRepository();
    const { sendChat } = fakeSendChat();

    const output = await new AskInConversation(sendChat, repo).handle(ME, {
      messages: ask('À quelle heure commencent les cours ?'),
      espaceId: SPACE,
    });

    expect(repo.conversations).toHaveLength(1);
    expect(repo.conversations[0]).toMatchObject({ userId: ME.id, title: 'À quelle heure commencent les cours ?' });
    expect(output.conversationId).toBe(repo.conversations[0].id);
    const [question, answer] = repo.messages;
    expect(question).toMatchObject({ role: 'user', content: 'À quelle heure commencent les cours ?' });
    expect(answer).toMatchObject({
      id: output.messageId,
      role: 'model',
      content: 'Les cours commencent à 8 h.',
      model: 'gemini-test',
      references: [reference],
      allowedEspaceIds: [SPACE],
      params: { espaceId: SPACE, resourceIds: [], historyTurns: 1 },
    });
  });

  it('reprend l’historique enregistré, pas celui envoyé par le client', async () => {
    const repo = new InMemoryConversationRepository();
    const { sendChat, requests } = fakeSendChat();
    const useCase = new AskInConversation(sendChat, repo);
    const { conversationId } = await useCase.handle(ME, { messages: ask('Première question') });

    await useCase.handle(ME, {
      conversationId,
      messages: [
        { role: 'user', content: 'Historique inventé par le client' },
        { role: 'model', content: 'Réponse inventée' },
        { role: 'user', content: 'Deuxième question' },
      ],
    });

    expect(requests[1]).toEqual([
      { role: 'user', content: 'Première question' },
      { role: 'model', content: 'Les cours commencent à 8 h.' },
      { role: 'user', content: 'Deuxième question' },
    ]);
    expect(repo.messages).toHaveLength(4);
  });

  it('limite l’historique envoyé au modèle', async () => {
    const repo = new InMemoryConversationRepository();
    const { sendChat, requests } = fakeSendChat();
    const useCase = new AskInConversation(sendChat, repo);
    const { conversationId } = await useCase.handle(ME, { messages: ask('Q0') });
    for (let i = 1; i <= HISTORY_LIMIT; i++) {
      await useCase.handle(ME, { conversationId, messages: ask(`Q${i}`) });
    }

    expect(requests.at(-1)).toHaveLength(HISTORY_LIMIT);
    expect(requests.at(-1)?.at(-1)).toEqual({ role: 'user', content: `Q${HISTORY_LIMIT}` });
  });

  it('refuse la conversation d’un autre utilisateur', async () => {
    const repo = new InMemoryConversationRepository();
    const { sendChat } = fakeSendChat();
    const { conversationId } = await new AskInConversation(sendChat, repo).handle(OTHER, { messages: ask('Q') });

    await expect(
      new AskInConversation(sendChat, repo).handle(ME, { conversationId, messages: ask('Q') }),
    ).rejects.toBeInstanceOf(ConversationNotFoundException);
  });
});

describe('ListConversations / GetConversation', () => {
  function medias(available: boolean) {
    return {
      findById: vi.fn(async (id: UUID) =>
        available
          ? Ressource.reconstitute({
              id,
              espaceId: SPACE,
              nom: 'Règlement.pdf',
              url: 'https://example.supabase.co/r.pdf',
              taille: 1,
              typeFichier: 'application/pdf',
              categorie: MediaCategorie.PDF,
              storageKey: 'k',
              version: '2',
              createdAt: new Date(),
            })
          : null,
      ),
    } as unknown as MediaRepository;
  }
  const scope = (ids: UUID[]) => ({ resolve: vi.fn(async () => ids) }) as unknown as ReadableSpacesResolver;

  it('liste seulement mes conversations, la plus récente d’abord', async () => {
    const repo = new InMemoryConversationRepository();
    const { sendChat } = fakeSendChat();
    const useCase = new AskInConversation(sendChat, repo);
    const first = await useCase.handle(ME, { messages: ask('Ancienne') });
    await useCase.handle(OTHER, { messages: ask('Pas à moi') });
    await useCase.handle(ME, { messages: ask('Récente') });
    await useCase.handle(ME, { conversationId: first.conversationId, messages: ask('Relance') });

    const page = await new ListConversations(repo).handle(ME.id);

    expect(page.total).toBe(2);
    expect(page.items.map((c) => c.title)).toEqual(['Ancienne', 'Récente']);
  });

  it('signale une source supprimée ou sortie du périmètre, sans effacer la réponse', async () => {
    const repo = new InMemoryConversationRepository();
    const { sendChat } = fakeSendChat();
    const { conversationId } = await new AskInConversation(sendChat, repo).handle(ME, { messages: ask('Q') });

    const still = await new GetConversation(repo, medias(true), scope([SPACE])).handle(ME, conversationId);
    expect(still.messages[1].references[0]).toMatchObject({ resourceId: RESOURCE, available: true });

    const deleted = await new GetConversation(repo, medias(false), scope([SPACE])).handle(ME, conversationId);
    expect(deleted.messages[1].content).toBe('Les cours commencent à 8 h.');
    expect(deleted.messages[1].references[0].available).toBe(false);

    const outOfScope = await new GetConversation(repo, medias(true), scope([])).handle(ME, conversationId);
    expect(outOfScope.messages[1].references[0].available).toBe(false);
  });

  it('ne montre pas la conversation d’un autre utilisateur', async () => {
    const repo = new InMemoryConversationRepository();
    const { sendChat } = fakeSendChat();
    const { conversationId } = await new AskInConversation(sendChat, repo).handle(OTHER, { messages: ask('Q') });

    await expect(
      new GetConversation(repo, medias(true), scope([SPACE])).handle(ME, conversationId),
    ).rejects.toBeInstanceOf(ConversationNotFoundException);
  });
});

describe('Enregistrer et signaler une réponse', () => {
  async function conversation() {
    const repo = new InMemoryConversationRepository();
    const { sendChat } = fakeSendChat();
    const output = await new AskInConversation(sendChat, repo).handle(ME, { messages: ask('Q') });
    return { repo, answerId: output.messageId, questionId: repo.messages[0].id };
  }

  it('enregistre puis retire une réponse', async () => {
    const { repo, answerId } = await conversation();

    expect((await new SetMessageSaved(repo).handle(ME.id, answerId, true)).saved).toBe(true);
    expect((await new SetMessageSaved(repo).handle(ME.id, answerId, false)).saved).toBe(false);
  });

  it('signale une réponse incorrecte avec sa raison', async () => {
    const { repo, answerId } = await conversation();

    const reported = await new ReportMessage(repo).handle(ME.id, answerId, '  Mauvaise heure  ');

    expect(reported.reportReason).toBe('Mauvaise heure');
    expect(reported.reportedAt).toBeInstanceOf(Date);
  });

  it('liste les réponses signalées avec leur question, la plus récente d’abord', async () => {
    const { repo, answerId } = await conversation();
    await new ReportMessage(repo).handle(ME.id, answerId, 'Mauvaise heure');

    const page = await new ListReportedAnswers(repo).handle();

    expect(page.total).toBe(1);
    expect(page.items[0]).toMatchObject({
      question: 'Q',
      userId: ME.id,
      answer: { id: answerId, reportReason: 'Mauvaise heure' },
    });
  });

  it('refuse de signaler une question ou le message d’un autre', async () => {
    const { repo, answerId, questionId } = await conversation();

    await expect(new ReportMessage(repo).handle(ME.id, questionId, 'x')).rejects.toMatchObject({
      code: 'CHAT_REPORT_NOT_AN_ANSWER',
    });
    await expect(new ReportMessage(repo).handle(OTHER.id, answerId, 'x')).rejects.toBeInstanceOf(
      MessageNotFoundException,
    );
    await expect(new SetMessageSaved(repo).handle(OTHER.id, answerId, true)).rejects.toBeInstanceOf(
      MessageNotFoundException,
    );
  });
});
