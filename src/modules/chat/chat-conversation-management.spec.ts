import { randomUUID } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { GlobalRole } from '../user/domain/enum/global-role.enum.js';
import type { AiChatResponse } from './application/gateways/i-ai-chat.gateway.js';
import { InMemoryConversationRepository } from './application/testing/in-memory-conversation.repository.js';
import { AskInConversation } from './application/use-cases/commands/ask-in-conversation/ask-in-conversation.js';
import { DeleteConversation } from './application/use-cases/commands/delete-conversation/delete-conversation.js';
import { RenameConversation } from './application/use-cases/commands/rename-conversation/rename-conversation.js';
import { ReportMessage } from './application/use-cases/commands/report-message/report-message.js';
import type {
  SendChat,
  SendChatInput,
} from './application/use-cases/commands/send-chat/send-chat.js';
import { SetConversationPinned } from './application/use-cases/commands/set-conversation-pinned/set-conversation-pinned.js';
import { ListConversations } from './application/use-cases/queries/list-conversations/list-conversations.js';
import { ListReportedAnswers } from './application/use-cases/queries/list-reported-answers/list-reported-answers.js';
import { ConversationNotFoundException } from './domain/exceptions/conversation-not-found.exception.js';
import { InvalidReplacementException } from './domain/exceptions/invalid-replacement.exception.js';

const ME = { id: randomUUID(), globalRole: GlobalRole.USER };
const OTHER = { id: randomUUID(), globalRole: GlobalRole.USER };

/** Answers "R:<question>" and, when asked, proposes the given title. */
function fakeSendChat(title: string | null = null, fail = false) {
  const inputs: SendChatInput[] = [];
  const sendChat = {
    handleWithScope: vi.fn(async (_actor, input: SendChatInput) => {
      inputs.push(input);
      if (fail) throw new Error('AI service down');
      const question = input.messages.at(-1)?.content ?? '';
      const response: AiChatResponse = {
        message: { role: 'model', content: `R:${question}` },
        ...(input.generateTitle ? { title } : {}),
      };
      return { response, allowedEspaceIds: [] };
    }),
  } as unknown as SendChat;
  return { sendChat, inputs };
}

const ask = (content: string) => [{ role: 'user' as const, content }];

describe('Titre d’une nouvelle conversation', () => {
  it('prend le titre proposé par l’assistant et ne le demande qu’au premier échange', async () => {
    const repo = new InMemoryConversationRepository();
    const { sendChat, inputs } = fakeSendChat('Horaires des cours');
    const useCase = new AskInConversation(sendChat, repo);

    const first = await useCase.handle(ME, {
      messages: ask('À quelle heure ?'),
      generateTitle: true,
    });
    await useCase.handle(ME, {
      conversationId: first.conversationId,
      messages: ask('Et le samedi ?'),
      generateTitle: true,
    });

    expect(first.title).toBe('Horaires des cours');
    expect(first.questionId).toBe(repo.messages[0].id);
    expect(repo.conversations[0].title).toBe('Horaires des cours');
    expect(inputs.map((input) => input.generateTitle)).toEqual([true, false]);
  });

  it('garde la question comme titre sans demande ou quand l’assistant n’en donne pas', async () => {
    const repo = new InMemoryConversationRepository();
    const useCase = new AskInConversation(fakeSendChat(null).sendChat, repo);

    const withoutTitle = await useCase.handle(ME, {
      messages: ask('Q  longue'),
      generateTitle: true,
    });
    const notAsked = await useCase.handle(ME, { messages: ask('Autre') });

    expect(withoutTitle.title).toBe('Q longue');
    expect(notAsked.title).toBe('Autre');
  });

  it('ne crée aucune conversation quand l’assistant ne répond pas', async () => {
    const repo = new InMemoryConversationRepository();
    const useCase = new AskInConversation(
      fakeSendChat(null, true).sendChat,
      repo,
    );

    await expect(useCase.handle(ME, { messages: ask('Q') })).rejects.toThrow(
      'AI service down',
    );
    expect(repo.conversations).toHaveLength(0);
    expect(repo.messages).toHaveLength(0);
  });
});

describe('Réécrire une question', () => {
  async function twoTurns() {
    const repo = new InMemoryConversationRepository();
    const fake = fakeSendChat();
    const useCase = new AskInConversation(fake.sendChat, repo);
    const { conversationId } = await useCase.handle(ME, {
      messages: ask('Q1'),
    });
    await useCase.handle(ME, { conversationId, messages: ask('Q2') });
    return { repo, useCase, conversationId, inputs: fake.inputs };
  }

  it('remplace la question et tout ce qui suit, avec l’historique d’avant', async () => {
    const { repo, useCase, conversationId, inputs } = await twoTurns();
    const q1 = repo.messages[0];

    const output = await useCase.handle(ME, {
      conversationId,
      messages: ask('Q1 corrigée'),
      replaceFromMessageId: q1.id,
      resourceName: 'Règlement.pdf',
    });

    expect(inputs.at(-1)?.messages).toEqual([
      { role: 'user', content: 'Q1 corrigée' },
    ]);
    expect(repo.messages.map((m) => m.content)).toEqual([
      'Q1 corrigée',
      'R:Q1 corrigée',
    ]);
    expect(repo.messages[0]).toMatchObject({
      id: output.questionId,
      params: { resourceName: 'Règlement.pdf' },
    });
  });

  it('réécrit la dernière question en gardant les échanges précédents', async () => {
    const { repo, useCase, conversationId, inputs } = await twoTurns();
    const q2 = repo.messages[2];

    await useCase.handle(ME, {
      conversationId,
      messages: ask('Q2 bis'),
      replaceFromMessageId: q2.id,
    });

    expect(inputs.at(-1)?.messages.map((m) => m.content)).toEqual([
      'Q1',
      'R:Q1',
      'Q2 bis',
    ]);
    expect(repo.messages.map((m) => m.content)).toEqual([
      'Q1',
      'R:Q1',
      'Q2 bis',
      'R:Q2 bis',
    ]);
  });

  it('refuse une réponse, un message d’une autre conversation ou l’absence de conversation', async () => {
    const { repo, useCase, conversationId } = await twoTurns();
    const answer = repo.messages[1];
    const elsewhere = await useCase.handle(ME, { messages: ask('Ailleurs') });

    await expect(
      useCase.handle(ME, {
        conversationId,
        messages: ask('x'),
        replaceFromMessageId: answer.id,
      }),
    ).rejects.toBeInstanceOf(InvalidReplacementException);
    await expect(
      useCase.handle(ME, {
        conversationId,
        messages: ask('x'),
        replaceFromMessageId: elsewhere.questionId,
      }),
    ).rejects.toBeInstanceOf(InvalidReplacementException);
    await expect(
      useCase.handle(ME, {
        messages: ask('x'),
        replaceFromMessageId: answer.id,
      }),
    ).rejects.toBeInstanceOf(InvalidReplacementException);
    expect(
      repo.messages.filter((m) => m.conversationId === conversationId),
    ).toHaveLength(4);
  });

  it('ne touche à rien quand l’assistant ne répond pas', async () => {
    const { repo, conversationId } = await twoTurns();
    const failing = new AskInConversation(
      fakeSendChat(null, true).sendChat,
      repo,
    );

    await expect(
      failing.handle(ME, {
        conversationId,
        messages: ask('x'),
        replaceFromMessageId: repo.messages[0].id,
      }),
    ).rejects.toThrow();
    expect(repo.messages).toHaveLength(4);
  });
});

describe('Renommer, épingler, supprimer une conversation', () => {
  async function setup() {
    const repo = new InMemoryConversationRepository();
    const useCase = new AskInConversation(fakeSendChat().sendChat, repo);
    const a = await useCase.handle(ME, { messages: ask('A') });
    const b = await useCase.handle(ME, { messages: ask('B') });
    const c = await useCase.handle(ME, { messages: ask('C') });
    const titles = async () =>
      (await new ListConversations(repo).handle(ME.id)).items.map(
        (item) => item.title,
      );
    return { repo, a, b, c, titles };
  }

  it('renomme sans changer la place dans la liste', async () => {
    const { repo, a, titles } = await setup();

    const renamed = await new RenameConversation(repo).handle(
      ME.id,
      a.conversationId,
      '  Mon   sujet ',
    );

    expect(renamed.title).toBe('Mon sujet');
    expect(await titles()).toEqual(['C', 'B', 'Mon sujet']);
  });

  it('met les conversations épinglées en tête, la dernière épinglée d’abord', async () => {
    const { repo, a, b, titles } = await setup();
    const pin = new SetConversationPinned(repo);

    await pin.handle(ME.id, b.conversationId, true);
    const pinned = await pin.handle(ME.id, a.conversationId, true);
    expect(pinned.pinnedAt).toBeInstanceOf(Date);
    expect(await titles()).toEqual(['A', 'B', 'C']);

    const again = await pin.handle(ME.id, a.conversationId, true);
    expect(again.pinnedAt).toEqual(pinned.pinnedAt);

    await pin.handle(ME.id, a.conversationId, false);
    expect(await titles()).toEqual(['B', 'C', 'A']);
  });

  it('supprime pour son auteur, mais garde la réponse signalée pour le suivi', async () => {
    const { repo, b, titles } = await setup();
    await new ReportMessage(repo).handle(ME.id, b.messageId, 'Faux');

    await new DeleteConversation(repo).handle(ME.id, b.conversationId);

    expect(await titles()).toEqual(['C', 'A']);
    await expect(
      new AskInConversation(fakeSendChat().sendChat, repo).handle(ME, {
        conversationId: b.conversationId,
        messages: ask('Encore'),
      }),
    ).rejects.toBeInstanceOf(ConversationNotFoundException);
    await expect(
      new DeleteConversation(repo).handle(ME.id, b.conversationId),
    ).rejects.toBeInstanceOf(ConversationNotFoundException);
    const reported = await new ListReportedAnswers(repo).handle();
    expect(reported.items[0]).toMatchObject({
      question: 'B',
      userId: ME.id,
      conversationTitle: 'B',
    });
  });

  it('refuse la conversation d’un autre utilisateur', async () => {
    const { repo, a } = await setup();

    await expect(
      new RenameConversation(repo).handle(OTHER.id, a.conversationId, 'x'),
    ).rejects.toBeInstanceOf(ConversationNotFoundException);
    await expect(
      new SetConversationPinned(repo).handle(OTHER.id, a.conversationId, true),
    ).rejects.toBeInstanceOf(ConversationNotFoundException);
    await expect(
      new DeleteConversation(repo).handle(OTHER.id, a.conversationId),
    ).rejects.toBeInstanceOf(ConversationNotFoundException);
    expect(
      repo.conversations.find((c) => c.id === a.conversationId),
    ).toMatchObject({ title: 'A', pinnedAt: null });
  });
});
