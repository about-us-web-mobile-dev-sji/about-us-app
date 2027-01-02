import { BadGatewayException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { randomUUID, type UUID } from 'node:crypto';
import request from 'supertest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { DataSource, Repository } from 'typeorm';
import { AuthGuard } from '../auth/infrastructure/api/guard/auth.guard.js';
import { SpaceMembership } from '../spaces/domain/entities/space-membership.js';
import { Space } from '../spaces/domain/entities/space.js';
import { SpaceMembershipRole } from '../spaces/domain/enums/space-membership-role.js';
import { SpaceMembershipStatus } from '../spaces/domain/enums/space-membership-status.js';
import { SpaceKind } from '../spaces/domain/enums/space-kind.js';
import { SpaceStatus } from '../spaces/domain/enums/space-status.js';
import type { SpaceMembershipRepository } from '../spaces/domain/repositories/i-space-membership.repository.js';
import type { SpaceRepository } from '../spaces/domain/repositories/i-space.repository.js';
import { SpacePath } from '../spaces/domain/value-objects/space-path.js';
import { GlobalRole } from '../user/domain/enum/global-role.enum.js';
import type {
  AiChatGateway,
  AiChatRequest,
  AiChatResponse,
} from './application/gateways/i-ai-chat.gateway.js';
import type { ChatConversationTurn } from './domain/entities/chat-conversation.js';
import type { ChatConversationRepository } from './domain/repositories/chat-conversation.repository.js';
import { ChatScopeResolver } from './application/services/chat-scope.resolver.js';
import { SendChat } from './application/use-cases/commands/send-chat/send-chat.js';
import { RenameChatConversation } from './application/use-cases/commands/rename-chat-conversation.js';
import { DeleteChatConversation } from './application/use-cases/commands/delete-chat-conversation.js';
import { SetChatConversationPinned } from './application/use-cases/commands/set-chat-conversation-pinned.js';
import { GetChatConversation } from './application/use-cases/queries/get-chat-conversation.js';
import { ListChatConversations } from './application/use-cases/queries/list-chat-conversations.js';
import { ChatController } from './infrastructure/http/chat.controller.js';
import { HttpAiChat } from './infrastructure/http/http-ai-chat.js';
import { TypeormChatConversationRepository } from './infrastructure/persistence/typeorm-chat-conversation.repository.js';
import { ChatConversationEntity } from './infrastructure/persistence/typeorm/chat-conversation.entity.js';
import { ChatMessageEntity } from './infrastructure/persistence/typeorm/chat-message.entity.js';
import { aiServiceConfig } from '../mediatheque/infrastructure/ai-service.config.js';
import type {
  MediaAggregate,
  MediaRepository,
} from '../mediatheque/domain/repositories/i-media.repository.js';
import { Ressource } from '../mediatheque/domain/entities/ressource.entity.js';
import { MediaCategorie } from '../mediatheque/domain/enums/media-categorie.enum.js';

const USER_ID = randomUUID();
const ROOT = randomUUID();
const CLASS_A = randomUUID();
const GROUP_A1 = randomUUID();
const CLASS_B = randomUUID();
const OTHER_ROOT = randomUUID();
const DELETED_CHILD = randomUUID();

function space(id: UUID, path: string, deleted = false): Space {
  return Space.reconstitute({
    id,
    schoolId: ROOT,
    parentId: null,
    path: SpacePath.reconstitute(path),
    depth: path.split('/').filter(Boolean).length - 1,
    kind: SpaceKind.STANDARD,
    name: id,
    description: null,
    memberDesignation: null,
    status: SpaceStatus.ACTIVE,
    version: 1,
    createdAt: new Date(),
    updatedAt: new Date(),
    archivedAt: null,
    deletedAt: deleted ? new Date() : null,
  });
}

const ALL_SPACES = [
  space(ROOT, `/${ROOT}`),
  space(CLASS_A, `/${ROOT}/${CLASS_A}`),
  space(GROUP_A1, `/${ROOT}/${CLASS_A}/${GROUP_A1}`),
  space(CLASS_B, `/${ROOT}/${CLASS_B}`),
  space(OTHER_ROOT, `/${OTHER_ROOT}`),
  space(DELETED_CHILD, `/${ROOT}/${CLASS_A}/${DELETED_CHILD}`, true),
];

function membership(spaceId: UUID, status = SpaceMembershipStatus.ACTIVE): SpaceMembership {
  return SpaceMembership.reconstitute({
    id: randomUUID(),
    spaceId,
    userId: USER_ID,
    role: SpaceMembershipRole.MEMBER,
    status,
    grantedBy: null,
    grantedAt: new Date(),
    revokedAt: status === SpaceMembershipStatus.REMOVED ? new Date() : null,
    revokedBy: null,
  });
}

function fakeScopeRepository(activeSpaceIds: UUID[]) {
  const spaces: Partial<SpaceRepository> = {
    findAll: vi.fn(async () => ALL_SPACES),
  };
  const memberships: Partial<SpaceMembershipRepository> = {
    findMembershipsByUser: vi.fn(async () =>
      activeSpaceIds.map((spaceId) => membership(spaceId)),
    ),
  };
  return {
    spaces: spaces as SpaceRepository,
    memberships: memberships as SpaceMembershipRepository,
  };
}

function fakeMedias(entries: Record<string, UUID>) {
  return {
    findById: vi.fn(async (id: UUID): Promise<MediaAggregate | null> => {
      if (!(id in entries)) return null;
      return Ressource.reconstitute({
        id,
        espaceId: entries[id],
        nom: 'doc.pdf',
        url: 'https://example.supabase.co/doc.pdf',
        taille: 1,
        typeFichier: 'application/pdf',
        categorie: MediaCategorie.PDF,
        storageKey: `key-${id}`,
        version: '1',
        createdAt: new Date(),
      });
    }),
  } as unknown as MediaRepository;
}

class RecordingAiChat implements AiChatGateway {
  requests: AiChatRequest[] = [];

  async send(request: AiChatRequest): Promise<AiChatResponse> {
    this.requests.push(request);
    return {
      message: { role: 'model', content: 'Réponse' },
      ...(request.generateTitle ? { title: 'Titre proposé' } : {}),
    };
  }
}

const MESSAGES = [{ role: 'user' as const, content: 'Quelle est la règle ?' }];

function fakeConversationRepository(): ChatConversationRepository {
  return {
    create: vi.fn(async (_userId: string, title: string, turn: ChatConversationTurn) => {
      const now = new Date();
      const userMessageId = randomUUID();
      const modelMessageId = randomUUID();
      return {
        id: randomUUID(),
        title,
        createdAt: now,
        updatedAt: now,
        pinnedAt: null,
        messages: [
          {
            id: userMessageId,
            role: 'user' as const,
            content: turn.question,
            createdAt: turn.questionCreatedAt ?? now,
          },
          {
            id: modelMessageId,
            role: 'model' as const,
            content: turn.answer,
            createdAt: turn.answerCreatedAt ?? now,
            sources: turn.sources,
          },
        ],
      };
    }),
    appendTurn: vi.fn(async (_userId: string, conversationId: UUID) => ({
      conversationId,
      userMessageId: randomUUID(),
      modelMessageId: randomUUID(),
    })),
    findById: vi.fn(async () => null),
    findAllForUser: vi.fn(async () => []),
    rename: vi.fn(async () => null),
    delete: vi.fn(async () => false),
    setPinned: vi.fn(async () => null),
    replaceTurnFromMessage: vi.fn(async (_userId: string, conversationId: UUID) => ({
      conversationId,
      userMessageId: randomUUID(),
      modelMessageId: randomUUID(),
    })),
  };
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('ChatScopeResolver', () => {
  it('donne à un MEMBER actif son espace et tous ses descendants non supprimés', async () => {
    const { spaces, memberships } = fakeScopeRepository([CLASS_A]);

    const allowed = await new ChatScopeResolver(spaces, memberships).resolve(
      USER_ID,
      GlobalRole.USER,
    );

    expect([...allowed].sort()).toEqual([CLASS_A, GROUP_A1].sort());
  });

  it('ignore les memberships REMOVED', async () => {
    const { spaces, memberships } = fakeScopeRepository([]);
    vi.mocked(memberships.findMembershipsByUser).mockResolvedValue([
      membership(CLASS_A, SpaceMembershipStatus.REMOVED),
    ]);

    const allowed = await new ChatScopeResolver(spaces, memberships).resolve(
      USER_ID,
      GlobalRole.USER,
    );

    expect(allowed).toEqual([]);
  });

  it('donne tous les espaces à un SUPER_ADMIN', async () => {
    const { spaces, memberships } = fakeScopeRepository([]);

    const allowed = await new ChatScopeResolver(spaces, memberships).resolve(
      USER_ID,
      GlobalRole.SUPER_ADMIN,
    );

    expect(allowed).toHaveLength(ALL_SPACES.length - 1);
    expect(allowed).toContain(OTHER_ROOT);
    expect(allowed).not.toContain(DELETED_CHILD);
  });
});

describe('SendChat', () => {
  function build(activeSpaceIds: UUID[], resourceSpaces: Record<string, UUID> = {}) {
    const { spaces, memberships } = fakeScopeRepository(activeSpaceIds);
    const aiChat = new RecordingAiChat();
    const conversations = fakeConversationRepository();
    const useCase = new SendChat(
      new ChatScopeResolver(spaces, memberships),
      fakeMedias(resourceSpaces),
      aiChat,
      conversations,
    );
    return { useCase, aiChat, conversations };
  }

  it('transmet explicitement allowedEspaceIds sans espace précisé', async () => {
    const { useCase, aiChat } = build([CLASS_A]);

    await useCase.handle(
      { id: USER_ID, globalRole: GlobalRole.USER },
      { messages: MESSAGES, generateTitle: true },
    );

    expect(aiChat.requests).toEqual([
      {
        messages: MESSAGES,
        allowedEspaceIds: [CLASS_A, GROUP_A1],
        espaceId: undefined,
        resourceIds: undefined,
        generateTitle: true,
      },
    ]);
  });

  it('conserve espaceId et resourceIds lorsqu’ils sont dans le périmètre', async () => {
    const resourceId = randomUUID();
    const { useCase, aiChat } = build([CLASS_A], { [resourceId]: GROUP_A1 });

    await useCase.handle(
      { id: USER_ID, globalRole: GlobalRole.USER },
      { messages: MESSAGES, espaceId: GROUP_A1, resourceIds: [resourceId] },
    );

    expect(aiChat.requests[0]).toMatchObject({
      allowedEspaceIds: [CLASS_A, GROUP_A1],
      espaceId: GROUP_A1,
      resourceIds: [resourceId],
    });
    expect(aiChat.requests[0].noContext).toBeUndefined();
  });

  it('demande une réponse sans contexte si espaceId est hors périmètre', async () => {
    const { useCase, aiChat } = build([CLASS_A]);

    await useCase.handle(
      { id: USER_ID, globalRole: GlobalRole.USER },
      { messages: MESSAGES, espaceId: CLASS_B },
    );

    expect(aiChat.requests).toEqual([
      {
        messages: MESSAGES,
        allowedEspaceIds: [CLASS_A, GROUP_A1],
        noContext: true,
      },
    ]);
  });

  it('demande une réponse sans contexte si un resourceId est hors périmètre ou inconnu', async () => {
    const inScope = randomUUID();
    const outOfScope = randomUUID();
    const { useCase, aiChat } = build([CLASS_A], {
      [inScope]: CLASS_A,
      [outOfScope]: CLASS_B,
    });

    await useCase.handle(
      { id: USER_ID, globalRole: GlobalRole.USER },
      { messages: MESSAGES, resourceIds: [inScope, outOfScope] },
    );

    expect(aiChat.requests[0]).toMatchObject({
      allowedEspaceIds: [CLASS_A, GROUP_A1],
      noContext: true,
    });
    expect(aiChat.requests[0].resourceIds).toBeUndefined();

    const unknown = randomUUID();
    await useCase.handle(
      { id: USER_ID, globalRole: GlobalRole.USER },
      { messages: MESSAGES, resourceIds: [unknown] },
    );
    expect(aiChat.requests[1]).toMatchObject({ noContext: true });
  });

  it('demande une réponse sans contexte si l’utilisateur n’a aucun espace', async () => {
    const { useCase, aiChat } = build([]);

    await useCase.handle(
      { id: USER_ID, globalRole: GlobalRole.USER },
      { messages: MESSAGES },
    );

    expect(aiChat.requests).toEqual([
      { messages: MESSAGES, allowedEspaceIds: [], noContext: true },
    ]);
  });

  it('reconstruit le contexte depuis la conversation du propriétaire et enregistre le nouveau tour', async () => {
    const { spaces, memberships } = fakeScopeRepository([CLASS_A]);
    const aiChat = new RecordingAiChat();
    const conversations = fakeConversationRepository();
    const conversationId = randomUUID();
    const now = new Date();
    vi.mocked(conversations.findById).mockResolvedValue({
      id: conversationId,
      title: 'Règlement scolaire',
      createdAt: now,
      updatedAt: now,
      pinnedAt: null,
      messages: [
        {
          id: randomUUID(),
          role: 'user',
          content: 'Ancienne question',
          createdAt: now,
        },
        {
          id: randomUUID(),
          role: 'model',
          content: 'Ancienne réponse',
          createdAt: now,
        },
      ],
    });
    const useCase = new SendChat(
      new ChatScopeResolver(spaces, memberships),
      fakeMedias({}),
      aiChat,
      conversations,
    );

    const response = await useCase.handle(
      { id: USER_ID, globalRole: GlobalRole.USER },
      {
        conversationId,
        messages: [
          { role: 'model', content: 'Faux historique fourni par le client' },
          { role: 'user', content: 'Nouvelle question' },
        ],
      },
    );

    expect(aiChat.requests[0].messages).toEqual([
      { role: 'user', content: 'Ancienne question' },
      { role: 'model', content: 'Ancienne réponse' },
      { role: 'user', content: 'Nouvelle question' },
    ]);
    expect(conversations.appendTurn).toHaveBeenCalledWith(
      USER_ID,
      conversationId,
      expect.objectContaining({ question: 'Nouvelle question', answer: 'Réponse' }),
    );
    expect(conversations.create).not.toHaveBeenCalled();
    expect(response).toMatchObject({
      conversationId,
      title: 'Règlement scolaire',
    });
  });

  it('enregistre l’heure de réception de la question et de la réponse IA', async () => {
    const requestReceivedAt = new Date('2027-01-02T10:00:00.000Z');
    const responseReceivedAt = new Date('2027-01-02T10:00:05.000Z');
    const { spaces, memberships } = fakeScopeRepository([CLASS_A]);
    const conversations = fakeConversationRepository();
    const aiChat: AiChatGateway = {
      send: vi.fn(async () => {
        vi.setSystemTime(responseReceivedAt);
        return { message: { role: 'model', content: 'Réponse' } };
      }),
    };
    const useCase = new SendChat(
      new ChatScopeResolver(spaces, memberships),
      fakeMedias({}),
      aiChat,
      conversations,
    );

    vi.useFakeTimers();
    vi.setSystemTime(requestReceivedAt);
    await useCase.handle(
      { id: USER_ID, globalRole: GlobalRole.USER },
      { messages: MESSAGES },
    );

    expect(conversations.create).toHaveBeenCalledWith(
      USER_ID,
      'Quelle est la règle ?',
      expect.objectContaining({
        questionCreatedAt: requestReceivedAt,
        answerCreatedAt: responseReceivedAt,
      }),
    );
  });
});

describe('HttpAiChat', () => {
  it('poste le contrat camelCase avec le jeton interne', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        message: { role: 'model', content: 'Réponse' },
        title: 'Titre proposé',
      }),
    });
    vi.stubGlobal('fetch', fetchMock);

    const response = await new HttpAiChat(
      aiServiceConfig({
        AI_SERVICE_URL: 'http://localhost:8000/',
        AI_SERVICE_INTERNAL_TOKEN: 'test-internal-token-0123456789',
      }),
    ).send({
      messages: MESSAGES,
      allowedEspaceIds: [CLASS_A],
      espaceId: CLASS_A,
      generateTitle: true,
    });

    expect(response.message.content).toBe('Réponse');
    expect(response.title).toBe('Titre proposé');
    expect(fetchMock).toHaveBeenCalledOnce();
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('http://localhost:8000/chat');
    expect(init.headers).toMatchObject({
      Authorization: 'Bearer test-internal-token-0123456789',
      'Content-Type': 'application/json',
    });
    expect(JSON.parse(init.body as string)).toEqual({
      messages: MESSAGES,
      allowedEspaceIds: [CLASS_A],
      noContext: false,
      generateTitle: true,
      espaceId: CLASS_A,
    });
  });

  it('rejette en BadGateway si le service IA répond une erreur', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: false,
        status: 422,
        text: async () => '{"detail":"Périmètre obligatoire"}',
      }),
    );

    await expect(
      new HttpAiChat(
        aiServiceConfig({
          AI_SERVICE_URL: 'http://localhost:8000',
          AI_SERVICE_INTERNAL_TOKEN: 'test-internal-token-0123456789',
        }),
      ).send({ messages: MESSAGES, allowedEspaceIds: [] }),
    ).rejects.toBeInstanceOf(BadGatewayException);
  });
});

describe('SendChat replacement', () => {
  it('remplace un ?change ? partir du message cibl? et renvoie les ids', async () => {
    const { spaces, memberships } = fakeScopeRepository([CLASS_A]);
    const aiChat = new RecordingAiChat();
    const conversations = fakeConversationRepository();
    const conversationId = randomUUID();
    const targetUserMessageId = randomUUID();
    const now = new Date('2026-01-01T10:00:00Z');
    vi.mocked(conversations.findById).mockResolvedValue({
      id: conversationId,
      title: 'Titre',
      createdAt: now,
      updatedAt: now,
      pinnedAt: null,
      messages: [
        { id: randomUUID(), role: 'user', content: 'Q1', createdAt: now },
        { id: randomUUID(), role: 'model', content: 'R1', createdAt: now },
        { id: targetUserMessageId, role: 'user', content: 'Q2 ? remplacer', createdAt: now },
        { id: randomUUID(), role: 'model', content: 'R2', createdAt: now },
      ],
    });
    const replacedIds = {
      conversationId,
      userMessageId: randomUUID(),
      modelMessageId: randomUUID(),
    };
    vi.mocked(conversations.replaceTurnFromMessage).mockResolvedValue(replacedIds);

    const useCase = new SendChat(
      new ChatScopeResolver(spaces, memberships),
      fakeMedias({}),
      aiChat,
      conversations,
    );

    const result = await useCase.handle(
      { id: USER_ID, globalRole: GlobalRole.USER },
      {
        messages: [{ role: 'user', content: 'Q2 modifi?e' }],
        conversationId,
        replaceFromMessageId: targetUserMessageId,
      },
    );

    expect(result.conversationId).toBe(conversationId);
    expect(result.userMessageId).toBe(replacedIds.userMessageId);
    expect(result.modelMessageId).toBe(replacedIds.modelMessageId);
    expect(aiChat.requests[0].messages).toEqual([
      { role: 'user', content: 'Q1' },
      { role: 'model', content: 'R1' },
      { role: 'user', content: 'Q2 modifi?e' },
    ]);
    expect(conversations.replaceTurnFromMessage).toHaveBeenCalledWith(
      USER_ID,
      conversationId,
      targetUserMessageId,
      expect.objectContaining({
        question: 'Q2 modifi?e',
        answer: 'Réponse',
        questionCreatedAt: expect.any(Date),
        answerCreatedAt: expect.any(Date),
      }),
    );
    expect(conversations.appendTurn).not.toHaveBeenCalled();
  });

  it("refuse replaceFromMessageId sans conversationId", async () => {
    const { spaces, memberships } = fakeScopeRepository([CLASS_A]);
    const useCase = new SendChat(
      new ChatScopeResolver(spaces, memberships),
      fakeMedias({}),
      new RecordingAiChat(),
      fakeConversationRepository(),
    );
    await expect(
      useCase.handle(
        { id: USER_ID, globalRole: GlobalRole.USER },
        { messages: MESSAGES, replaceFromMessageId: randomUUID() },
      ),
    ).rejects.toMatchObject({ status: 400 });
  });

  it('vérifie le propriétaire de la conversation avant l’appel IA', async () => {
    const { spaces, memberships } = fakeScopeRepository([CLASS_A]);
    const conversations = fakeConversationRepository();
    const aiChat = new RecordingAiChat();
    const useCase = new SendChat(
      new ChatScopeResolver(spaces, memberships),
      fakeMedias({}),
      aiChat,
      conversations,
    );
    const conversationId = randomUUID();

    await expect(
      useCase.handle(
        { id: USER_ID, globalRole: GlobalRole.USER },
        {
          messages: MESSAGES,
          conversationId,
          replaceFromMessageId: randomUUID(),
        },
      ),
    ).rejects.toMatchObject({ status: 404 });

    expect(conversations.findById).toHaveBeenCalledWith(USER_ID, conversationId);
    expect(aiChat.requests).toHaveLength(0);
    expect(conversations.replaceTurnFromMessage).not.toHaveBeenCalled();
  });

  it("refuse replaceFromMessageId qui n'appartient pas ? la conversation", async () => {
    const { spaces, memberships } = fakeScopeRepository([CLASS_A]);
    const conversations = fakeConversationRepository();
    const conversationId = randomUUID();
    vi.mocked(conversations.findById).mockResolvedValue({
      id: conversationId,
      title: 'Titre',
      createdAt: new Date(),
      updatedAt: new Date(),
      pinnedAt: null,
      messages: [{ id: randomUUID(), role: 'user', content: 'Q1', createdAt: new Date() }],
    });
    const useCase = new SendChat(
      new ChatScopeResolver(spaces, memberships),
      fakeMedias({}),
      new RecordingAiChat(),
      conversations,
    );

    await expect(
      useCase.handle(
        { id: USER_ID, globalRole: GlobalRole.USER },
        { messages: MESSAGES, conversationId, replaceFromMessageId: randomUUID() },
      ),
    ).rejects.toMatchObject({ status: 404 });
    expect(conversations.replaceTurnFromMessage).not.toHaveBeenCalled();
  });

  it('refuse de remplacer un message IA au lieu d’une question', async () => {
    const { spaces, memberships } = fakeScopeRepository([CLASS_A]);
    const conversations = fakeConversationRepository();
    const aiChat = new RecordingAiChat();
    const conversationId = randomUUID();
    const targetModelMessageId = randomUUID();
    const now = new Date();
    vi.mocked(conversations.findById).mockResolvedValue({
      id: conversationId,
      title: 'Titre',
      createdAt: now,
      updatedAt: now,
      pinnedAt: null,
      messages: [
        { id: randomUUID(), role: 'user', content: 'Q1', createdAt: now },
        { id: targetModelMessageId, role: 'model', content: 'R1', createdAt: now },
      ],
    });
    const useCase = new SendChat(
      new ChatScopeResolver(spaces, memberships),
      fakeMedias({}),
      aiChat,
      conversations,
    );

    await expect(
      useCase.handle(
        { id: USER_ID, globalRole: GlobalRole.USER },
        {
          messages: MESSAGES,
          conversationId,
          replaceFromMessageId: targetModelMessageId,
        },
      ),
    ).rejects.toMatchObject({ status: 400 });
    expect(aiChat.requests).toHaveLength(0);
    expect(conversations.replaceTurnFromMessage).not.toHaveBeenCalled();
  });

  it("ne supprime rien si l'IA ?choue lors d'un remplacement", async () => {
    const { spaces, memberships } = fakeScopeRepository([CLASS_A]);
    const conversations = fakeConversationRepository();
    const conversationId = randomUUID();
    const targetUserMessageId = randomUUID();
    const now = new Date();
    vi.mocked(conversations.findById).mockResolvedValue({
      id: conversationId,
      title: 'Titre',
      createdAt: now,
      updatedAt: now,
      pinnedAt: null,
      messages: [
        { id: targetUserMessageId, role: 'user', content: 'Q1', createdAt: now },
        { id: randomUUID(), role: 'model', content: 'R1', createdAt: now },
      ],
    });
    const failingAi: AiChatGateway = {
      send: vi.fn(async () => {
        throw new BadGatewayException('AI down');
      }),
    };
    const useCase = new SendChat(
      new ChatScopeResolver(spaces, memberships),
      fakeMedias({}),
      failingAi,
      conversations,
    );

    await expect(
      useCase.handle(
        { id: USER_ID, globalRole: GlobalRole.USER },
        { messages: MESSAGES, conversationId, replaceFromMessageId: targetUserMessageId },
      ),
    ).rejects.toBeInstanceOf(BadGatewayException);

    expect(conversations.replaceTurnFromMessage).not.toHaveBeenCalled();
    expect(conversations.appendTurn).not.toHaveBeenCalled();
  });
});

describe('TypeormChatConversationRepository', () => {
  it('remplace les messages depuis la question ciblée dans une transaction', async () => {
    const conversationId = randomUUID();
    const targetMessageId = randomUUID();
    const questionCreatedAt = new Date('2027-01-02T10:00:00.000Z');
    const answerCreatedAt = new Date('2027-01-02T10:00:05.000Z');
    const conversation = {
      id: conversationId,
      userId: USER_ID,
      title: 'Historique',
      messageCount: 6,
      createdAt: new Date(),
      updatedAt: new Date(),
      pinnedAt: null,
    };
    const deleteBuilder = {
      delete: vi.fn(),
      where: vi.fn(),
      andWhere: vi.fn(),
      execute: vi.fn(async () => ({ affected: 4 })),
    };
    deleteBuilder.delete.mockReturnValue(deleteBuilder);
    deleteBuilder.where.mockReturnValue(deleteBuilder);
    deleteBuilder.andWhere.mockReturnValue(deleteBuilder);

    const conversationRepository = {
      findOne: vi.fn(async () => conversation),
      save: vi.fn(async (entity: typeof conversation) => entity),
    };
    const messageRepository = {
      findOne: vi.fn(async () => ({
        id: targetMessageId,
        conversationId,
        sequence: 2,
        role: 'user',
      })),
      createQueryBuilder: vi.fn(() => deleteBuilder),
      create: vi.fn((values: Record<string, unknown>) => values),
      save: vi.fn(async (values: unknown) => values),
    };
    const manager = {
      getRepository: vi.fn((entity: unknown) =>
        entity === ChatConversationEntity ? conversationRepository : messageRepository,
      ),
    };
    const transaction = vi.fn(
      async (callback: (manager: unknown) => Promise<unknown>) => callback(manager),
    );
    const dataSource = { transaction } as unknown as DataSource;
    const repository = new TypeormChatConversationRepository(
      conversationRepository as unknown as Repository<ChatConversationEntity>,
      messageRepository as unknown as Repository<ChatMessageEntity>,
      dataSource,
    );

    const result = await repository.replaceTurnFromMessage(
      USER_ID,
      conversationId,
      targetMessageId,
      {
        question: 'Question corrigée',
        answer: 'Nouvelle réponse',
        questionCreatedAt,
        answerCreatedAt,
      },
    );

    expect(transaction).toHaveBeenCalledOnce();
    expect(conversationRepository.findOne).toHaveBeenCalledWith({
      where: { id: conversationId, userId: USER_ID },
      lock: { mode: 'pessimistic_write' },
    });
    expect(messageRepository.findOne).toHaveBeenCalledWith({
      where: { id: targetMessageId, conversationId },
    });
    expect(deleteBuilder.where).toHaveBeenCalledWith(
      'conversation_id = :conversationId',
      { conversationId },
    );
    expect(deleteBuilder.andWhere).toHaveBeenCalledWith(
      'sequence >= :sequence',
      { sequence: 2 },
    );
    expect(messageRepository.save).toHaveBeenCalledWith(
      expect.arrayContaining([
        expect.objectContaining({
          sequence: 2,
          role: 'user',
          content: 'Question corrigée',
          createdAt: questionCreatedAt,
        }),
        expect.objectContaining({
          sequence: 3,
          role: 'model',
          content: 'Nouvelle réponse',
          createdAt: answerCreatedAt,
        }),
      ]),
    );
    expect(conversation.messageCount).toBe(4);
    expect(conversationRepository.save).toHaveBeenCalledWith(conversation);
    expect(result).toMatchObject({
      conversationId,
      userMessageId: expect.any(String),
      modelMessageId: expect.any(String),
    });
  });

  it('épingle sans modifier updatedAt', async () => {
    const conversationId = randomUUID();
    const originalUpdatedAt = new Date('2027-01-01T10:00:00.000Z');
    const conversation = {
      id: conversationId,
      userId: USER_ID,
      title: 'Historique',
      messageCount: 2,
      createdAt: new Date('2027-01-01T09:00:00.000Z'),
      updatedAt: originalUpdatedAt,
      pinnedAt: null,
    };
    let updateSql = '';
    let updateParameters: unknown[] = [];
    const query = vi.fn(async (sql: string, parameters: unknown[]) => {
      updateSql = sql;
      updateParameters = parameters;
      return [{ id: conversationId }];
    });
    const dataSource = { query } as unknown as DataSource;
    const conversationRepository = {
      findOne: vi.fn(async () => conversation),
    } as unknown as Repository<ChatConversationEntity>;
    const repository = new TypeormChatConversationRepository(
      conversationRepository,
      {} as Repository<ChatMessageEntity>,
      dataSource,
    );

    const updated = await repository.setPinned(USER_ID, conversationId, true);

    expect(query).toHaveBeenCalledOnce();
    expect(updateSql).toMatch(/SET pinned_at = \$1/i);
    expect(updateSql).not.toMatch(/updated_at/i);
    expect(updateParameters).toEqual([expect.any(Date), conversationId, USER_ID]);
    expect(updated?.updatedAt).toBe(originalUpdatedAt);
  });
});

describe('POST /chat', () => {
  async function buildApp(aiChat: AiChatGateway, options?: { conversationId?: UUID }) {
    const { spaces, memberships } = fakeScopeRepository([CLASS_A]);
    const conversations = fakeConversationRepository();
    const sendChat = new SendChat(
      new ChatScopeResolver(spaces, memberships),
      fakeMedias({}),
      aiChat,
      conversations,
    );
    const config = { getOrThrow: vi.fn(() => 'http://localhost:4200') } as unknown as ConfigService;
    const listConversations = { execute: vi.fn(async () => []) };
    const conversationId = options?.conversationId ?? randomUUID();
    const getConversation = {
      execute: vi.fn(async () => ({
        id: conversationId,
        title: 'Historique',
        createdAt: new Date(),
        updatedAt: new Date(),
        pinnedAt: null,
        messages: [],
      })),
    };
    const renameConversation = {
      execute: vi.fn(async () => ({ id: conversationId, title: 'Titre modifi?', updatedAt: new Date(), pinnedAt: null })),
    };
    const deleteConversation = { execute: vi.fn(async () => true) };
    const setPinned = { execute: vi.fn(async () => ({ id: conversationId, title: 'Historique', updatedAt: new Date(), pinnedAt: new Date() })) };

    const module = await Test.createTestingModule({
      controllers: [ChatController],
      providers: [
        { provide: SendChat, useValue: sendChat },
        { provide: ConfigService, useValue: config },
        { provide: ListChatConversations, useValue: listConversations },
        { provide: GetChatConversation, useValue: getConversation },
        { provide: RenameChatConversation, useValue: renameConversation },
        { provide: DeleteChatConversation, useValue: deleteConversation },
        { provide: SetChatConversationPinned, useValue: setPinned },
      ],
    })
      .overrideGuard(AuthGuard)
      .useValue({
        canActivate: (context: { switchToHttp: () => { getRequest: () => unknown } }) => {
          const req = context.switchToHttp().getRequest<{ auth: unknown }>();
          req.auth = {
            user: { id: USER_ID, email: 'user@example.com', globalRole: GlobalRole.USER },
            accessToken: 'token',
            session: { id: 'session-1', expiresAt: new Date(), absoluteExpiresAt: new Date() },
          };
          return true;
        },
      })
      .compile();

    const app = module.createNestApplication();
    await app.init();
    return { app, conversations, deleteConversation, setPinned };
  }

  it('accepte replaceFromMessageId avec conversationId', async () => {
    const aiChat = new RecordingAiChat();
    const conversationId = randomUUID();
    const replaceFromMessageId = randomUUID();
    const savedIds = {
      conversationId,
      userMessageId: randomUUID(),
      modelMessageId: randomUUID(),
    };
    const { app, conversations } = await buildApp(aiChat, { conversationId });
    vi.mocked(conversations.findById).mockResolvedValue({
      id: conversationId,
      title: 'Historique',
      createdAt: new Date(),
      updatedAt: new Date(),
      pinnedAt: null,
      messages: [
        {
          id: replaceFromMessageId,
          role: 'user',
          content: 'Ancienne question',
          createdAt: new Date(),
        },
      ],
    });
    vi.mocked(conversations.replaceTurnFromMessage).mockResolvedValue(savedIds);

    const res = await request(app.getHttpServer())
      .post('/chat')
      .send({
        messages: [{ role: 'user', content: 'Question' }],
        conversationId,
        replaceFromMessageId,
      })
      .expect(200);

    expect(res.body).toMatchObject(savedIds);
    expect(conversations.replaceTurnFromMessage).toHaveBeenCalledWith(
      USER_ID,
      conversationId,
      replaceFromMessageId,
      expect.objectContaining({ question: 'Question' }),
    );
    await app.close();
  });

  it('refuse replaceFromMessageId sans conversationId dans la requête HTTP', async () => {
    const { app } = await buildApp(new RecordingAiChat());
    await request(app.getHttpServer())
      .post('/chat')
      .send({
        messages: [{ role: 'user', content: 'Question' }],
        replaceFromMessageId: randomUUID(),
      })
      .expect(400);
    await app.close();
  });
});
