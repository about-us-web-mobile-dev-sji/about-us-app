import { BadGatewayException, type INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { randomUUID, type UUID } from 'node:crypto';
import request from 'supertest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AuthGuard } from '../auth/infrastructure/api/guard/auth.guard.js';
import { SpaceMembership } from '../spaces/domain/entities/space-membership.js';
import { Space } from '../spaces/domain/entities/space.js';
import { SpaceMembershipRole } from '../spaces/domain/enums/space-membership-role.js';
import { SpaceMembershipStatus } from '../spaces/domain/enums/space-membership-status.js';
import { SpaceKind } from '../spaces/domain/enums/space-kind.js';
import { SpaceStatus } from '../spaces/domain/enums/space-status.js';
import type { SpaceMembershipRepository } from '../spaces/domain/repositories/i-space-membership.repository.js';
import type { SpaceRepository } from '../spaces/domain/repositories/i-space.repository.js';
import type { SchoolMembershipGateway } from '../spaces/application/ports/school-membership.gateway.js';
import { SpacePath } from '../spaces/domain/value-objects/space-path.js';
import { GlobalRole } from '../user/domain/enum/global-role.enum.js';
import { GlobalExceptionFilter } from '../../shared/infrastructure/http/global-exception.filter.js';
import type {
  AiChatGateway,
  AiChatRequest,
  AiChatResponse,
} from './application/gateways/i-ai-chat.gateway.js';
import { ReadableSpacesResolver } from '../spaces/application/services/readable-spaces.resolver.js';
import { SendChat } from './application/use-cases/commands/send-chat/send-chat.js';
import { AskInConversation } from './application/use-cases/commands/ask-in-conversation/ask-in-conversation.js';
import { ListConversations } from './application/use-cases/queries/list-conversations/list-conversations.js';
import { GetConversation } from './application/use-cases/queries/get-conversation/get-conversation.js';
import { SetMessageSaved } from './application/use-cases/commands/set-message-saved/set-message-saved.js';
import { ReportMessage } from './application/use-cases/commands/report-message/report-message.js';
import { InMemoryConversationRepository } from './application/testing/in-memory-conversation.repository.js';
import { ListReportedAnswers } from './application/use-cases/queries/list-reported-answers/list-reported-answers.js';
import { UserDirectory } from '../user/application/user-directory.js';
import { ChatController } from './infrastructure/http/chat.controller.js';
import { DeleteConversation } from './application/use-cases/commands/delete-conversation/delete-conversation.js';
import { RenameConversation } from './application/use-cases/commands/rename-conversation/rename-conversation.js';
import { SetConversationPinned } from './application/use-cases/commands/set-conversation-pinned/set-conversation-pinned.js';
import { HttpAiChat } from './infrastructure/http/http-ai-chat.js';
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
const ARCHIVED = randomUUID();
const UNDER_ARCHIVED = randomUUID();

function space(
  id: UUID,
  path: string,
  deleted = false,
  status = SpaceStatus.ACTIVE,
): Space {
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
    status,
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
  space(ARCHIVED, `/${ROOT}/${ARCHIVED}`, false, SpaceStatus.ARCHIVED),
  space(UNDER_ARCHIVED, `/${ROOT}/${ARCHIVED}/${UNDER_ARCHIVED}`),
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
    // Le périmètre ne doit plus charger toute la table des espaces.
    findAll: vi.fn(async () => {
      throw new Error('findAll ne doit pas être appelé');
    }),
    findByIds: vi.fn(async (ids: UUID[]) => ALL_SPACES.filter((space) => ids.includes(space.id!))),
    findReadableIds: vi.fn(async () =>
      ALL_SPACES.filter((space) => !space.isDeleted() && !space.isArchived()).map((space) => space.id!),
    ),
    findRoots: vi.fn(async () => ALL_SPACES.filter((space) => space.isRoot() && !space.isDeleted())),
  };
  const memberships: Partial<SpaceMembershipRepository> = {
    findMembershipsByUser: vi.fn(async () =>
      activeSpaceIds.map((spaceId) => membership(spaceId)),
    ),
  };
  const schools: SchoolMembershipGateway = {
    readableSchoolIds: vi.fn(async () => new Set<string>([ROOT])),
    isActiveMember: vi.fn(async () => true),
    isSchoolAdmin: vi.fn(async () => false),
    administeredSchoolIds: vi.fn(async () => []),
    isSchoolWritable: vi.fn(async () => true),
  };
  return {
    spaces: spaces as SpaceRepository,
    memberships: memberships as SpaceMembershipRepository,
    schools,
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
    return { message: { role: 'model', content: 'Réponse' } };
  }
}

const MESSAGES = [{ role: 'user' as const, content: 'Quelle est la règle ?' }];

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('ReadableSpacesResolver', () => {
  it('donne à un MEMBER actif son espace et tous ses ancêtres, sans les descendants', async () => {
    const { spaces, memberships, schools } = fakeScopeRepository([GROUP_A1]);

    const allowed = await new ReadableSpacesResolver(spaces, memberships, schools).resolve(
      USER_ID,
      GlobalRole.USER,
    );

    expect(allowed).toEqual([ROOT, CLASS_A, GROUP_A1]);
  });

  it('ne donne pas les descendants ni les espaces frères', async () => {
    const { spaces, memberships, schools } = fakeScopeRepository([CLASS_A]);

    const allowed = await new ReadableSpacesResolver(spaces, memberships, schools).resolve(
      USER_ID,
      GlobalRole.USER,
    );

    expect(allowed).toEqual([ROOT, CLASS_A]);
    expect(allowed).not.toContain(GROUP_A1);
    expect(allowed).not.toContain(CLASS_B);
    expect(allowed).not.toContain(OTHER_ROOT);
  });

  it('limite un membre de la racine à la racine', async () => {
    const { spaces, memberships, schools } = fakeScopeRepository([ROOT]);

    const allowed = await new ReadableSpacesResolver(spaces, memberships, schools).resolve(
      USER_ID,
      GlobalRole.USER,
    );

    expect(allowed).toEqual([ROOT]);
  });

  it('réunit les ancêtres de plusieurs memberships sans doublon', async () => {
    const { spaces, memberships, schools } = fakeScopeRepository([GROUP_A1, CLASS_B]);

    const allowed = await new ReadableSpacesResolver(spaces, memberships, schools).resolve(
      USER_ID,
      GlobalRole.USER,
    );

    expect(allowed).toEqual([ROOT, CLASS_A, GROUP_A1, CLASS_B]);
  });

  it('exclut les espaces archivés ou supprimés', async () => {
    const { spaces, memberships, schools } = fakeScopeRepository([UNDER_ARCHIVED, DELETED_CHILD]);

    const allowed = await new ReadableSpacesResolver(spaces, memberships, schools).resolve(
      USER_ID,
      GlobalRole.USER,
    );

    expect(allowed).toEqual([ROOT, UNDER_ARCHIVED]);
  });

  it('ne donne rien si l’utilisateur n’est plus membre actif de l’école', async () => {
    const { spaces, memberships, schools } = fakeScopeRepository([GROUP_A1]);
    vi.mocked(schools.readableSchoolIds).mockResolvedValue(new Set());

    const allowed = await new ReadableSpacesResolver(spaces, memberships, schools).resolve(
      USER_ID,
      GlobalRole.USER,
    );

    expect(allowed).toEqual([]);
  });

  it('ignore les espaces d’une école où l’utilisateur n’est pas membre actif', async () => {
    const { spaces, memberships, schools } = fakeScopeRepository([GROUP_A1]);
    vi.mocked(schools.readableSchoolIds).mockResolvedValue(new Set([randomUUID()]));

    const allowed = await new ReadableSpacesResolver(spaces, memberships, schools).resolve(
      USER_ID,
      GlobalRole.USER,
    );

    expect(allowed).toEqual([]);
  });

  it('ignore les memberships REMOVED', async () => {
    const { spaces, memberships, schools } = fakeScopeRepository([]);
    vi.mocked(memberships.findMembershipsByUser).mockResolvedValue([
      membership(CLASS_A, SpaceMembershipStatus.REMOVED),
    ]);

    const allowed = await new ReadableSpacesResolver(spaces, memberships, schools).resolve(
      USER_ID,
      GlobalRole.USER,
    );

    expect(allowed).toEqual([]);
  });

  it('donne au gérant d’un espace ses descendants en plus de ses ancêtres', async () => {
    const { spaces, memberships, schools } = fakeScopeRepository([]);
    const manager = membership(CLASS_A);
    manager.promoteToManager();
    memberships.findMembershipsByUser = vi.fn(async () => [manager]);
    spaces.findSubtree = vi.fn(async (id: UUID) => ALL_SPACES.filter((sp) => sp.path.value.includes(id)));
    const allowed = await new ReadableSpacesResolver(spaces, memberships, schools).resolve(USER_ID, GlobalRole.USER);
    expect([...allowed].sort()).toEqual([ROOT, CLASS_A, GROUP_A1].sort());
  });

  it('donne à l’administrateur de l’école tous ses espaces, sans adhésion d’espace', async () => {
    const { spaces, memberships, schools } = fakeScopeRepository([]);
    schools.administeredSchoolIds = vi.fn(async () => [ROOT]);
    spaces.findSchoolTree = vi.fn(async () => ALL_SPACES.filter((sp) => sp.path.value.startsWith(`/${ROOT}`)));
    const allowed = await new ReadableSpacesResolver(spaces, memberships, schools).resolve(USER_ID, GlobalRole.USER);
    // Tout l'arbre actif de l'école, y compris un espace sous un espace archivé.
    expect([...allowed].sort()).toEqual([ROOT, CLASS_A, GROUP_A1, CLASS_B, UNDER_ARCHIVED].sort());
  });

  it('donne tous les espaces à un SUPER_ADMIN', async () => {
    const { spaces, memberships, schools } = fakeScopeRepository([]);

    const allowed = await new ReadableSpacesResolver(spaces, memberships, schools).resolve(
      USER_ID,
      GlobalRole.SUPER_ADMIN,
    );

    expect(allowed).toHaveLength(ALL_SPACES.length - 2);
    expect(allowed).not.toContain(ARCHIVED);
    expect(allowed).toContain(OTHER_ROOT);
    expect(allowed).not.toContain(DELETED_CHILD);
  });
});

describe('SendChat', () => {
  function build(activeSpaceIds: UUID[], resourceSpaces: Record<string, UUID> = {}) {
    const { spaces, memberships, schools } = fakeScopeRepository(activeSpaceIds);
    const aiChat = new RecordingAiChat();
    const useCase = new SendChat(
      new ReadableSpacesResolver(spaces, memberships, schools),
      fakeMedias(resourceSpaces),
      aiChat,
    );
    return { useCase, aiChat };
  }

  it('transmet explicitement allowedEspaceIds sans espace précisé', async () => {
    const { useCase, aiChat } = build([GROUP_A1]);

    await useCase.handle(
      { id: USER_ID, globalRole: GlobalRole.USER },
      { messages: MESSAGES },
    );

    expect(aiChat.requests).toEqual([
      {
        messages: MESSAGES,
        allowedEspaceIds: [ROOT, CLASS_A, GROUP_A1],
        espaceId: undefined,
        resourceIds: undefined,
      },
    ]);
  });

  it('conserve espaceId et resourceIds d’un espace parent du membre', async () => {
    const resourceId = randomUUID();
    const { useCase, aiChat } = build([GROUP_A1], { [resourceId]: CLASS_A });

    await useCase.handle(
      { id: USER_ID, globalRole: GlobalRole.USER },
      { messages: MESSAGES, espaceId: CLASS_A, resourceIds: [resourceId] },
    );

    expect(aiChat.requests[0]).toMatchObject({
      allowedEspaceIds: [ROOT, CLASS_A, GROUP_A1],
      espaceId: CLASS_A,
      resourceIds: [resourceId],
    });
    expect(aiChat.requests[0].noContext).toBeUndefined();
  });

  it('demande une réponse sans contexte si espaceId est hors périmètre', async () => {
    const { useCase, aiChat } = build([GROUP_A1]);

    await useCase.handle(
      { id: USER_ID, globalRole: GlobalRole.USER },
      { messages: MESSAGES, espaceId: CLASS_B },
    );

    expect(aiChat.requests).toEqual([
      {
        messages: MESSAGES,
        allowedEspaceIds: [ROOT, CLASS_A, GROUP_A1],
        noContext: true,
      },
    ]);
  });

  it('demande une réponse sans contexte si un resourceId est hors périmètre ou inconnu', async () => {
    const inScope = randomUUID();
    const outOfScope = randomUUID();
    const { useCase, aiChat } = build([GROUP_A1], {
      [inScope]: CLASS_A,
      [outOfScope]: CLASS_B,
    });

    await useCase.handle(
      { id: USER_ID, globalRole: GlobalRole.USER },
      { messages: MESSAGES, resourceIds: [inScope, outOfScope] },
    );

    expect(aiChat.requests[0]).toMatchObject({
      allowedEspaceIds: [ROOT, CLASS_A, GROUP_A1],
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
});

describe('HttpAiChat', () => {
  it('poste le contrat camelCase avec le jeton interne', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ message: { role: 'model', content: 'Réponse' } }),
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
    });

    expect(response.message.content).toBe('Réponse');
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
      espaceId: CLASS_A,
    });
  });

  it('demande un titre seulement quand on le lui demande et le rend', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ message: { role: 'model', content: 'Réponse' }, title: 'Horaires' }),
    });
    vi.stubGlobal('fetch', fetchMock);

    const response = await new HttpAiChat(
      aiServiceConfig({
        AI_SERVICE_URL: 'http://localhost:8000',
        AI_SERVICE_INTERNAL_TOKEN: 'test-internal-token-0123456789',
      }),
    ).send({ messages: MESSAGES, allowedEspaceIds: [], generateTitle: true });

    expect(response.title).toBe('Horaires');
    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(JSON.parse(init.body as string)).toMatchObject({ generateTitle: true });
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

describe('POST /chat', () => {
  it('authentifie, valide le corps et transmet l’identité de l’utilisateur', async () => {
    const { spaces, memberships, schools } = fakeScopeRepository([GROUP_A1]);
    const aiChat = new RecordingAiChat();
    const sendChat = new SendChat(
      new ReadableSpacesResolver(spaces, memberships, schools),
      fakeMedias({}),
      aiChat,
    );
    const config = { getOrThrow: vi.fn(() => 'http://localhost:3000') };

    const module = await Test.createTestingModule({
      controllers: [ChatController],
      providers: [
        { provide: AskInConversation, useValue: new AskInConversation(sendChat, new InMemoryConversationRepository()) },
        { provide: ListConversations, useValue: {} },
        { provide: GetConversation, useValue: {} },
        { provide: SetMessageSaved, useValue: {} },
        { provide: ReportMessage, useValue: {} },
        { provide: ListReportedAnswers, useValue: {} },
        { provide: UserDirectory, useValue: {} },
        { provide: ConfigService, useValue: config },
        { provide: RenameConversation, useValue: {} },
        { provide: SetConversationPinned, useValue: {} },
        { provide: DeleteConversation, useValue: {} },
      ],
    })
      .overrideGuard(AuthGuard)
      .useValue({
        canActivate: (context: { switchToHttp: () => { getRequest: () => { auth: unknown } } }) => {
          const req = context.switchToHttp().getRequest();
          req.auth = {
            user: { id: USER_ID, email: 'user@example.com', globalRole: GlobalRole.USER },
            subjectId: USER_ID,
            sessionId: randomUUID(),
          };
          return true;
        },
      })
      .compile();

    const app: INestApplication = module.createNestApplication();
    await app.init();

    const ok = await request(app.getHttpServer())
      .post('/chat')
      .send({ messages: MESSAGES, espaceId: CLASS_A });
    expect(ok.status).toBe(200);
    expect(ok.body).toMatchObject({ message: { role: 'model', content: 'Réponse' } });
    expect(ok.body.conversationId).toEqual(expect.any(String));
    expect(ok.body.messageId).toEqual(expect.any(String));
    expect(aiChat.requests[0]).toMatchObject({
      allowedEspaceIds: [ROOT, CLASS_A, GROUP_A1],
      espaceId: CLASS_A,
    });

    const invalid = await request(app.getHttpServer())
      .post('/chat')
      .send({ messages: MESSAGES, allowedEspaceIds: [CLASS_A] });
    expect(invalid.status).toBe(400);

    await app.close();
  });
});

describe('Routes de gestion des conversations', () => {
  async function appWith(repo: InMemoryConversationRepository) {
    const config = { getOrThrow: vi.fn(() => 'http://localhost:3000') };
    const module = await Test.createTestingModule({
      controllers: [ChatController],
      providers: [
        { provide: AskInConversation, useValue: {} },
        { provide: ListConversations, useValue: new ListConversations(repo) },
        { provide: GetConversation, useValue: {} },
        { provide: SetMessageSaved, useValue: {} },
        { provide: ReportMessage, useValue: {} },
        { provide: ListReportedAnswers, useValue: {} },
        { provide: UserDirectory, useValue: {} },
        { provide: ConfigService, useValue: config },
        { provide: RenameConversation, useValue: new RenameConversation(repo) },
        { provide: SetConversationPinned, useValue: new SetConversationPinned(repo) },
        { provide: DeleteConversation, useValue: new DeleteConversation(repo) },
      ],
    })
      .overrideGuard(AuthGuard)
      .useValue({
        canActivate: (context: { switchToHttp: () => { getRequest: () => { auth: unknown } } }) => {
          context.switchToHttp().getRequest().auth = {
            user: { id: USER_ID, email: 'user@example.com', globalRole: GlobalRole.USER },
            subjectId: USER_ID,
            sessionId: randomUUID(),
          };
          return true;
        },
      })
      .compile();
    const app: INestApplication = module.createNestApplication();
    app.useGlobalFilters(new GlobalExceptionFilter());
    await app.init();
    return app;
  }

  it('renomme, épingle et supprime une conversation de l’utilisateur', async () => {
    const repo = new InMemoryConversationRepository();
    const mine = await repo.create(USER_ID as UUID, 'Ancien titre');
    const app = await appWith(repo);
    const http = request(app.getHttpServer());

    const renamed = await http.patch(`/chat/conversations/${mine.id}`).send({ title: 'Nouveau' });
    expect(renamed.status).toBe(200);
    expect(renamed.body).toMatchObject({ id: mine.id, title: 'Nouveau', pinnedAt: null });
    expect((await http.patch(`/chat/conversations/${mine.id}`).send({ title: '   ' })).status).toBe(400);

    const pinned = await http.patch(`/chat/conversations/${mine.id}/pin`).send({ pinned: true });
    expect(pinned.status).toBe(200);
    expect(pinned.body.pinnedAt).toEqual(expect.any(String));
    expect((await http.patch(`/chat/conversations/${mine.id}/pin`).send({ pinned: 'yes' })).status).toBe(400);

    expect((await http.delete(`/chat/conversations/${mine.id}`)).status).toBe(204);
    expect((await http.get('/chat/conversations')).body.total).toBe(0);
    expect((await http.delete(`/chat/conversations/${mine.id}`)).status).toBe(404);

    await app.close();
  });

  it('répond 404 pour la conversation d’un autre utilisateur', async () => {
    const repo = new InMemoryConversationRepository();
    const theirs = await repo.create(randomUUID(), 'À un autre');
    const app = await appWith(repo);
    const http = request(app.getHttpServer());

    expect((await http.patch(`/chat/conversations/${theirs.id}`).send({ title: 'x' })).status).toBe(404);
    expect((await http.patch(`/chat/conversations/${theirs.id}/pin`).send({ pinned: true })).status).toBe(404);
    expect((await http.delete(`/chat/conversations/${theirs.id}`)).status).toBe(404);
    expect(repo.conversations[0]).toMatchObject({ title: 'À un autre', pinnedAt: null });

    await app.close();
  });
});
