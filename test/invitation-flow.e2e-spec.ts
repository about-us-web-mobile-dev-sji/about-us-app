// Parcours complet : invitation → connexion Google (inscription réservée aux invités) → acceptation,
// puis nomination et retrait des gérants d'espace. Google est simulé ; tout le reste est le vrai code.
import { createTestDatabase } from '../src/test/postgres-test-utils.js';
import { vi } from 'vitest';
import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { AppModule } from '../src/app.module.js';
import { GoogleTokenVerifier } from '../src/modules/auth/infrastructure/services/google-token-verifier.js';

const SUPER_ADMIN = { email: 'root@plateforme.test', password: 'Test-admin-password-2026!' };

describe.skipIf(!process.env.TEST_DATABASE_URL)('Ajout d’un admin d’école et d’un gérant d’espace', () => {
  let app: INestApplication;
  let database: Awaited<ReturnType<typeof createTestDatabase>>;
  /** Dernier jeton d'invitation envoyé, par adresse (en minuscules). */
  const tokens = new Map<string, string>();

  beforeAll(async () => {
    database = await createTestDatabase();
    const env: Record<string, string> = {
      EMAIL_ENABLED: 'false',
      NOTIFICATIONS_ENABLED: 'false',
      DATABASE_TYPE: 'postgres',
      DATABASE_SYNCHRONIZE: 'true',
      DATABASE_HOST: database.connection.host,
      DATABASE_PORT: String(database.connection.port),
      DATABASE_USERNAME: database.connection.username,
      DATABASE_PASSWORD: database.connection.password,
      DATABASE_NAME: database.connection.database,
      SUPER_ADMIN_EMAIL: SUPER_ADMIN.email,
      SUPER_ADMIN_PASSWORD: SUPER_ADMIN.password,
      JWT_SECRET: 'test-only-secret-with-at-least-32-bytes',
      GOOGLE_CLIENT_ID: 'test-client',
      GOOGLE_CLIENT_SECRET: 'test-secret',
      GOOGLE_CALLBACK_URL: 'http://localhost:3000/auth/web/google/callback',
    };
    for (const [key, value] of Object.entries(env)) vi.stubEnv(key, value);
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(GoogleTokenVerifier)
      // Jeton factice « sub|email » : seule la vérification de signature par Google est remplacée.
      .useValue({
        verify: async (idToken: string) => {
          const [sub, email] = idToken.split('|');
          return { sub, email: email.toLowerCase(), emailVerified: true, firstName: sub, lastName: 'Test' };
        },
      })
      .compile();
    app = moduleRef.createNestApplication();
    await app.init();
    app.get(EventEmitter2).on('invitation.sent', (event: { email: string; invitationToken: string }) =>
      tokens.set(event.email.toLowerCase(), event.invitationToken),
    );
  }, 120_000);

  afterAll(async () => {
    await app?.close();
    await database?.cleanup();
    vi.unstubAllEnvs();
  });

  const http = () => request(app.getHttpServer());
  const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });
  // Moins de 10 connexions Google dans ce test : la limite de débit (par IP) n'est pas atteinte.
  const google = (sub: string, email: string) =>
    http().post('/auth/mobile/login/google').send({ idToken: `${sub}|${email}` });
  const signIn = async (sub: string, email: string) => {
    const res = await google(sub, email);
    expect(res.status).toBe(200);
    return { id: res.body.user.id as string, auth: bearer(res.body.accessToken) };
  };
  const accept = (schoolId: string, auth: Record<string, string>, email: string) =>
    http().post(`/schools/${schoolId}/accept`).set(auth).send({ token: tokens.get(email) });

  it('couvre les comptes inexistants, existants, d’une autre école, et la gestion des espaces', async () => {
    const login = await http().post('/auth/mobile/login/email').send(SUPER_ADMIN).expect(200);
    const SA = bearer(login.body.accessToken);

    // Compte inexistant, sans invitation : pas d'inscription.
    expect((await google('g-nobody', 'nobody@ecole-a.cm')).body.code).toBe('SIGNUP_NOT_ALLOWED');

    // Compte inexistant invité comme administrateur à la création de l'école.
    const schoolA = (await http().post('/schools').set(SA).send({ name: 'Ecole A', email: 'Admin.A@ecole-a.cm' }).expect(201)).body.id;
    const adminA = await signIn('g-admin-a', 'ADMIN.A@ecole-a.cm');
    expect((await accept(schoolA, adminA.auth, 'admin.a@ecole-a.cm').expect(201)).body.membership.role).toBe('ADMIN');
    expect((await http().get('/spaces/managed').set(adminA.auth).expect(200)).body.map((s: { kind: string }) => s.kind)).toEqual(['SCHOOL_ROOT']);
    expect((await accept(schoolA, adminA.auth, 'admin.a@ecole-a.cm')).body.code).toBe('SCHOOL_INVITATION_INVALID');

    // Domaines autorisés.
    await http().patch(`/schools/${schoolA}`).set(SA).send({ allowedDomains: ['ecole-a.cm'] }).expect(200);
    // L'administrateur peut inviter une adresse extérieure (parent, intervenant).
    await http().post(`/schools/${schoolA}/invitations`).set(adminA.auth).send({ email: 'perso@gmail.com' }).expect(201);

    // Membre invité par l'administrateur d'école ; le mauvais compte ne peut pas accepter.
    await http().post(`/schools/${schoolA}/invitations`).set(adminA.auth).send({ email: 'Marie@Ecole-A.cm' }).expect(201);
    await http().post(`/schools/${schoolA}/invitations`).set(adminA.auth).send({ email: 'paul@ecole-a.cm' }).expect(201);
    const marie = await signIn('g-marie', 'marie@ecole-a.cm');
    expect((await accept(schoolA, marie.auth, 'paul@ecole-a.cm')).body.code).toBe('SCHOOL_INVITATION_MISMATCH');
    expect((await accept(schoolA, marie.auth, 'marie@ecole-a.cm').expect(201)).body.membership.role).toBe('MEMBER');
    expect((await http().post(`/schools/${schoolA}/invitations`).set(adminA.auth).send({ email: 'marie@ecole-a.cm' })).status).toBe(400);

    // Compte existant, déjà membre d'une autre école, nommé administrateur d'une seconde école.
    const schoolB = (await http().post('/schools').set(SA).send({ name: 'Ecole B', email: 'marie@ecole-a.cm' }).expect(201)).body.id;
    const marieAgain = await signIn('g-marie', 'marie@ecole-a.cm');
    expect(marieAgain.id).toBe(marie.id);
    expect((await accept(schoolB, marieAgain.auth, 'marie@ecole-a.cm').expect(201)).body.membership.role).toBe('ADMIN');

    // Même adresse, autre compte Google : pas de rattachement implicite.
    await http().post(`/schools/${schoolB}/invitations`).set(SA).send({ email: 'admin.a@ecole-a.cm' }).expect(201);
    expect((await google('g-admin-a-other', 'admin.a@ecole-a.cm')).body.code).toBe('USER_EMAIL_ALREADY_USED');

    // Remplacement d'administrateur hors des domaines autorisés : refusé.
    const schoolC = (await http().post('/schools').set(SA).send({ name: 'Ecole C' }).expect(201)).body.id;
    await http().patch(`/schools/${schoolC}`).set(SA).send({ allowedDomains: ['ecole-c.cm'] }).expect(200);
    expect((await http().patch(`/schools/${schoolC}/administrator`).set(SA).send({ newAdminUserId: adminA.id })).body.code).toBe(
      'SCHOOL_EMAIL_DOMAIN_NOT_ALLOWED',
    );

    // Gérants d'espace.
    const root = (await http().get(`/spaces/school/${schoolA}/tree`).set(adminA.auth).expect(200)).body.find(
      (s: { kind: string }) => s.kind === 'SCHOOL_ROOT',
    );
    const classe = (await http().post('/spaces').set(adminA.auth).send({ parentId: root.id, name: 'Classe 1' }).expect(201)).body.id;

    await http().post(`/schools/${schoolB}/invitations`).set(SA).send({ email: 'zoe@ecole-b.cm' }).expect(201);
    const zoe = await signIn('g-zoe', 'zoe@ecole-b.cm');
    await accept(schoolB, zoe.auth, 'zoe@ecole-b.cm').expect(201);
    expect((await http().put(`/spaces/${classe}/members/manager`).set(adminA.auth).send({ userId: zoe.id })).body.code).toBe(
      'SPACE_MEMBER_NOT_IN_SCHOOL',
    );

    await http().put(`/spaces/${classe}/members/manager`).set(adminA.auth).send({ userId: marie.id }).expect(200);
    expect((await http().delete(`/spaces/${classe}/members/${marie.id}`).set(adminA.auth)).body.code).toBe('SPACE_MEMBER_IS_MANAGER');
    await http().delete(`/spaces/${classe}/members/manager`).set(adminA.auth).expect(200);
    await http().put(`/spaces/${classe}/members/manager`).set(adminA.auth).send({ userId: marie.id }).expect(200);
    await http().post('/spaces').set(marie.auth).send({ parentId: classe, name: 'Groupe 1' }).expect(201);

    // La gérante n'a accès qu'à son espace : ni l'arbre de l'école, ni les espaces au-dessus du sien.
    await http().get(`/spaces/school/${schoolA}/tree`).set(marie.auth).expect(403);
    // (Marie administre aussi l'école B : sa racine figure dans ses entrées, pas celle de l'école A.)
    const entries = (await http().get('/spaces/managed').set(marie.auth).expect(200)).body.map((s: { id: string }) => s.id);
    expect(entries).toContain(classe);
    expect(entries).not.toContain(root.id);
    const below = (await http().get(`/spaces/${classe}/subtree`).set(marie.auth).expect(200)).body.map((s: { name: string }) => s.name);
    expect(below.sort()).toEqual(['Classe 1', 'Groupe 1']);
    await http().get(`/spaces/${root.id}/subtree`).set(marie.auth).expect(403);
    await http().get(`/spaces/${root.id}/children`).set(marie.auth).expect(403);
    await http().get(`/spaces/${root.id}/subtree`).set(adminA.auth).expect(200);

    // Suspendue, la gérante ne gère plus rien ; sa place se libère pour un successeur.
    await http().patch(`/schools/${schoolA}/members/${marie.id}/suspend`).set(adminA.auth).expect(200);
    await http().post('/spaces').set(marie.auth).send({ parentId: classe, name: 'Groupe 2' }).expect(403);
    const managers = (await http().get(`/spaces/${classe}/members/effective-managers`).set(adminA.auth).expect(200)).body;
    expect(managers.directManager).toBeNull();
    await http().post(`/schools/${schoolA}/invitations`).set(adminA.auth).send({ email: 'nina@ecole-a.cm' }).expect(201);
    const nina = await signIn('g-nina', 'nina@ecole-a.cm');
    await accept(schoolA, nina.auth, 'nina@ecole-a.cm').expect(201);
    await http().put(`/spaces/${classe}/members/manager`).set(adminA.auth).send({ userId: nina.id }).expect(200);

    // L'administrateur remplacé redevient simple membre : il garde les espaces qu'il gère directement.
    const classe2 = (await http().post('/spaces').set(adminA.auth).send({ parentId: root.id, name: 'Classe 2' }).expect(201)).body.id;
    await http().put(`/spaces/${classe2}/members/manager`).set(adminA.auth).send({ userId: adminA.id }).expect(200);
    await http().patch(`/schools/${schoolA}/administrator`).set(SA).send({ newAdminUserId: nina.id }).expect(200);
    expect(
      (await http().get('/spaces/managed').set(adminA.auth).expect(200)).body.map((e: { id: string; administered: boolean }) => [e.id, e.administered]),
    ).toEqual([[classe2, false]]);
    await http().get(`/spaces/school/${schoolA}/tree`).set(adminA.auth).expect(403);
    await http().post('/spaces').set(adminA.auth).send({ parentId: classe2, name: 'X' }).expect(201);

    // Domaines restreints entre l'invitation et l'acceptation : une invitation du
    // super-admin admet quand même l'adresse extérieure.
    const schoolD = (await http().post('/schools').set(SA).send({ name: 'Ecole D', email: 'chef@gmail.com' }).expect(201)).body.id;
    await http().patch(`/schools/${schoolD}`).set(SA).send({ allowedDomains: ['ecole-d.cm'] }).expect(200);
    const chef = await signIn('g-chef', 'chef@gmail.com');
    expect((await accept(schoolD, chef.auth, 'chef@gmail.com').expect(201)).body.membership.role).toBe('ADMIN');

    // Inscription par domaine : un compte de ecole-d.cm entre seul dans l'école et son espace racine.
    const eleve = await signIn('g-eleve-d', 'eleve@ecole-d.cm');
    const rootD = (await http().get(`/spaces/school/${schoolD}/tree`).set(SA).expect(200)).body.find((s: { kind: string }) => s.kind === 'SCHOOL_ROOT');
    // L'ajout à la racine se fait par événement : on attend qu'il ait eu lieu.
    const waitFor = async (check: () => Promise<boolean>) => {
      for (let i = 0; i < 20; i++) {
        if (await check()) return;
        await new Promise((r) => setTimeout(r, 100));
      }
      throw new Error('condition never met');
    };
    await waitFor(async () =>
      (await http().get(`/spaces/${rootD.id}/members`).set(SA).expect(200)).body.items.some((m: { user: { id: string } }) => m.user.id === eleve.id),
    );
    // Une adresse hors domaine et sans invitation ne peut pas créer de compte.
    expect((await google('g-inconnu', 'inconnu@gmail.com')).status).not.toBe(200);
  }, 120_000);
});
