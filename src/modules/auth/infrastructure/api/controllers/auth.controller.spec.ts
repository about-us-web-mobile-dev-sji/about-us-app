import { EventEmitterModule } from '@nestjs/event-emitter';
import { DataSource } from 'typeorm';
import { createTestDatabase } from '../../../../../test/postgres-test-utils.js';
import { User } from '../../../../user/domain/entities/user.entity.js';
import {
  PASSWORD_ENCRYPTION,
  type PasswordEncryptionGateway,
} from '../../../application/gateways/i-password-encryption.gateway.js';
import { AuthIdentity } from '../../../domain/entities/auth-identity.js';
import { Session } from '../../../domain/entities/session.js';
import {
  SESSION_REPOSITORY,
  type SessionRepository,
} from '../../../domain/repositories/session.repositories.js';
import { AuthenticateUseCase } from '../../../application/use-cases/queries/authenticate/Authenticate.js';
import { InvalidSessionException } from '../../../domain/exceptions/invalid-session.exception.js';
import { AccountUnavailableException } from '../../../domain/exceptions/account-unavailable.exception.js';
import { InvalidGoogleIdentityException } from '../../../domain/exceptions/invalid-google-identity.exception.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import request from 'supertest';
import cookieParser from 'cookie-parser';
import { AuthModule } from '../../../auth.module.js';
import { GoogleStrategy } from '../../services/google.strategy.js';
import { GoogleTokenVerifier } from '../../services/google-token-verifier.js';
import { AuthSessionEntity } from '../../persistence/typeorm/auth-session.entity.js';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import {
  USER_REPOSITORY,
  type UserRepository,
} from '../../../../user/domain/repositories/i-user.repository.js';
import {
  AUTH_IDENTITY_REPOSITORY,
  type AuthIdentityRepository,
} from '../../../domain/repositories/auth-identity.repositories.js';
import { AuthProvider } from '../../../domain/enums/auth-provider.enums.js';
import { GlobalExceptionFilter } from '../../../../../shared/infrastructure/http/global-exception.filter.js';
import { SignUpPolicyRegistry } from '../../services/sign-up-policy.registry.js';

describe.skipIf(!process.env.TEST_DATABASE_URL)(
  'Google authentication HTTP flow',
  () => {
    let app: INestApplication;
    let database: Awaited<ReturnType<typeof createTestDatabase>>;
    let exchange: ReturnType<typeof vi.fn>;
    let profile: ReturnType<typeof vi.fn<GoogleStrategy['userProfile']>>;
    beforeEach(async () => {
      database = await createTestDatabase();
      vi.stubEnv('DATABASE_TYPE', 'postgres');
      vi.stubEnv('DATABASE_PORT', '5432');
      vi.stubEnv('NODE_ENV', 'test');
      vi.stubEnv('JWT_ISSUER', 'about-us');
      vi.stubEnv('JWT_SECRET', 'test-only-secret-with-at-least-32-bytes');
      vi.stubEnv('GOOGLE_CLIENT_ID', 'test-client');
      vi.stubEnv('GOOGLE_CLIENT_SECRET', 'test-secret');
      vi.stubEnv(
        'GOOGLE_CALLBACK_URL',
        'http://localhost:3000/auth/web/google/callback',
      );
      const module = await Test.createTestingModule({
        imports: [
          EventEmitterModule.forRoot(),
          ConfigModule.forRoot({
            isGlobal: true,
            ignoreEnvFile: true,
            load: [
              () => ({
                'super-admin': {
                  email: 'admin@example.com',
                  password: 'Test-admin-password-2026!',
                },
              }),
            ],
          }),
          AuthModule,
        ],
      })
        .overrideProvider(DataSource)
        .useValue(database.source)
        .compile();
      const strategy = module.get(GoogleStrategy);
      // Replace only Google's external calls; exercise real Passport, state store, Nest DI and JWTs.
      exchange = vi.fn((_code, _options, done) =>
        done(null, 'google-access', undefined, {}),
      );
      const oauth = strategy as unknown as {
        _oauth2: { getOAuthAccessToken: typeof exchange };
      };
      oauth._oauth2.getOAuthAccessToken = exchange;
      profile = vi.fn((_token, done) =>
        done(null, {
          provider: 'google',
          id: 'google-sub',
          displayName: 'Alice',
          emails: [{ value: 'new@example.com', verified: true }],
          name: { givenName: 'Alice', familyName: 'Doe' },
        }),
      );
      strategy.userProfile = profile;
      app = module.createNestApplication();
      app.use(cookieParser());
      // Même format d'erreur qu'en production (APP_FILTER de AppModule).
      app.useGlobalFilters(new GlobalExceptionFilter());
      await app.init();
      // En production, le module École n'ouvre l'inscription qu'aux invités ; ici tout le monde peut.
      app.get(SignUpPolicyRegistry).register(async () => true);
      await app
        .get<UserRepository>(USER_REPOSITORY)
        .save(User.create({ email: 'alice@example.com' }));
      await app.listen(0, '127.0.0.1');
    });
    afterEach(async () => {
      await app?.close();
      await database?.cleanup();
      vi.unstubAllEnvs();
      vi.restoreAllMocks();
    });

    /**
     * Le callback Google est une navigation : un refus redirige vers le portail avec
     * ?error=CODE, sans cookie de session, au lieu d'une réponse JSON 401/409.
     */
    function expectRefusedCallback(response: request.Response, code?: string) {
      expect(response.status).toBe(302);
      const target = new URL(response.headers.location);
      expect(target.pathname).toBe('/auth/callback');
      const error = target.searchParams.get('error');
      expect(error).toBeTruthy();
      if (code) expect(error).toBe(code);
      const cookies = (response.headers['set-cookie'] as unknown as string[] | undefined) ?? [];
      expect(cookies.some((cookie) => /^(access|refresh)_token=[^;]/.test(cookie))).toBe(false);
      return error;
    }

    async function login() {
      const browser = request.agent(app.getHttpServer());
      const start = await browser.get('/auth/web/login/google').expect(302);
      const url = new URL(start.headers.location);
      expect(url.hostname).toBe('accounts.google.com');
      expect(url.searchParams.get('client_id')).toBe('test-client');
      expect(url.searchParams.get('scope')).toContain('email');
      const state = url.searchParams.get('state')!;
      const response = await browser
        .get('/auth/web/google/callback')
        .query({ code: 'test-code', state })
        .expect(302);
      expect(response.body).toEqual({});
      const cookies = response.headers['set-cookie'] as unknown as string[];
      response.body = Object.fromEntries(
        cookies.map((cookie) => {
          const [name, value] = cookie.split(';')[0].split('=');
          return [
            name === 'access_token' ? 'accessToken' : 'refreshToken',
            value,
          ];
        }),
      );
      return { browser, state, response };
    }

    it('logs in, reuses the identity, refreshes and revokes the entire session', async () => {
      const { response, browser } = await login();
      expect(response.headers['cache-control']).toBe('no-store');
      const { accessToken, refreshToken } = response.body;
      expect(refreshToken).toEqual(expect.any(String));
      const me = await request(app.getHttpServer())
        .get('/auth/me')
        .auth(accessToken, { type: 'bearer' })
        .expect(200);
      const again = await login();
      const second = await request(app.getHttpServer())
        .get('/auth/me')
        .auth(again.response.body.accessToken, { type: 'bearer' })
        .expect(200);
      expect(second.body.subjectId).toBe(me.body.subjectId);
      expect(second.body.sessionId).not.toBe(me.body.sessionId);
      const refreshed = await browser
        .post('/auth/web/refresh')
        .set('Origin', 'http://localhost:4200')
        .expect(200);
      expect(refreshed.body.accessToken).toBeUndefined();
      const freshAccess = (
        refreshed.headers['set-cookie'] as unknown as string[]
      )
        .find((cookie) => cookie.startsWith('access_token='))!
        .split(';')[0]
        .slice('access_token='.length);
      await browser
        .post('/auth/web/logout')
        .set('Origin', 'http://localhost:4200')
        .expect(204);
      await request(app.getHttpServer())
        .get('/auth/me')
        .auth(freshAccess, { type: 'bearer' })
        .expect(401);
      await request(app.getHttpServer())
        .post('/auth/mobile/refresh')
        .send({ refreshToken })
        .expect(401);
      await request(app.getHttpServer())
        .get('/auth/me')
        .auth(again.response.body.accessToken, { type: 'bearer' })
        .expect(200);
    });

    it('uses HttpOnly cookies for email, rejects CSRF and logs out after access expiry', async () => {
      const browser = request.agent(app.getHttpServer());
      const credentials = {
        email: 'admin@example.com',
        password: 'Test-admin-password-2026!',
        clientType: 'MOBILE',
      };
      await browser.post('/auth/web/login/email').send(credentials).expect(403);
      await browser
        .post('/auth/web/login/email')
        .set('Origin', 'https://attacker.example')
        .send(credentials)
        .expect(403);
      const response = await browser
        .post('/auth/web/login/email')
        .set('Origin', 'http://localhost:4200')
        .send(credentials)
        .expect(200);
      expect(response.body.user.email).toBe('admin@example.com');
      expect(response.body.accessToken).toBeUndefined();
      expect(response.body.refreshToken).toBeUndefined();
      const cookies = response.headers['set-cookie'] as unknown as string[];
      expect(cookies).toHaveLength(2);
      for (const cookie of cookies) {
        expect(cookie).toContain('HttpOnly');
        expect(cookie).toContain('SameSite=Lax');
      }
      const raw = cookies
        .find((cookie) => cookie.startsWith('refresh_token='))!
        .split(';')[0]
        .slice('refresh_token='.length);
      const session = await database.source
        .getRepository(AuthSessionEntity)
        .findOneByOrFail({ id: response.body.sessionId });
      expect(session.clientType).toBe('WEB');
      expect(session.refreshTokenHash).toBe(
        createHash('sha256').update(raw).digest('hex'),
      );
      await browser.get('/auth/me').expect(200);
      await browser.post('/auth/web/refresh').expect(403);
      await request(app.getHttpServer())
        .post('/auth/mobile/refresh')
        .send({ refreshToken: raw })
        .expect(401);
      await request(app.getHttpServer())
        .post('/auth/web/refresh')
        .set('Origin', 'http://localhost:4200')
        .send({ refreshToken: raw })
        .expect(401);
      // Keep only the refresh cookie, as happens after access-token expiry.
      const logout = await request(app.getHttpServer())
        .post('/auth/web/logout')
        .set('Origin', 'http://localhost:4200')
        .set('Cookie', 'refresh_token=' + raw)
        .expect(204);
      expect(logout.headers['set-cookie']).toHaveLength(2);
      await browser.get('/auth/me').expect(401);
    });

    it('rotates mobile refresh tokens atomically and revokes with the replacement', async () => {
      const response = await request(app.getHttpServer())
        .post('/auth/mobile/login/email')
        .send({
          email: 'admin@example.com',
          password: 'Test-admin-password-2026!',
          clientType: 'WEB',
        })
        .expect(200);
      expect(response.headers['set-cookie']).toBeUndefined();
      expect(response.body.user.email).toBe('admin@example.com');
      const session = await database.source
        .getRepository(AuthSessionEntity)
        .findOneByOrFail({ id: response.body.sessionId });
      expect(session.clientType).toBe('MOBILE');
      const results = await Promise.all(
        [0, 1].map(() =>
          request(app.getHttpServer())
            .post('/auth/mobile/refresh')
            .send({ refreshToken: response.body.refreshToken }),
        ),
      );
      expect(results.map((result) => result.status).sort()).toEqual([200, 401]);
      const replacement = results.find((result) => result.status === 200)!.body;
      expect(replacement.refreshToken).not.toBe(response.body.refreshToken);
      await request(app.getHttpServer())
        .post('/auth/mobile/refresh')
        .send({ refreshToken: response.body.refreshToken })
        .expect(401);
      await request(app.getHttpServer())
        .post('/auth/mobile/logout')
        .send({ refreshToken: replacement.refreshToken })
        .expect(204);
      await request(app.getHttpServer())
        .get('/auth/me')
        .auth(replacement.accessToken, { type: 'bearer' })
        .expect(401);
      await request(app.getHttpServer())
        .post('/auth/mobile/refresh')
        .send({ refreshToken: replacement.refreshToken })
        .expect(401);
    });

    it('migrates legacy sessions without changing users and can run twice', async () => {
      const response = await request(app.getHttpServer())
        .post('/auth/mobile/login/email')
        .send({
          email: 'admin@example.com',
          password: 'Test-admin-password-2026!',
        })
        .expect(200);
      // La migration date d'avant le déplacement des tables dans le schéma "authentication" :
      // on rejoue l'ancien agencement le temps de l'appliquer.
      await database.source.query('ALTER SCHEMA authentication RENAME TO auth');
      await database.source.query(
        'ALTER TABLE auth.auth_sessions DROP COLUMN "refreshTokenHash", DROP COLUMN "clientType"',
      );
      const migration = readFileSync(
        new URL(
          '../../../../../../docs/migrations/20260909-auth-transports.sql',
          import.meta.url,
        ),
        'utf8',
      );
      await database.source.query(migration);
      await database.source.query(migration);
      await database.source.query('ALTER SCHEMA auth RENAME TO authentication');
      const session = await database.source
        .getRepository(AuthSessionEntity)
        .findOneByOrFail({ id: response.body.sessionId });
      expect(session.status).toBe('REVOKED');
      expect(session.refreshTokenHash).toBeNull();
      expect(
        await app
          .get<UserRepository>(USER_REPOSITORY)
          .findByEmail('admin@example.com'),
      ).not.toBeNull();
      await request(app.getHttpServer())
        .get('/auth/me')
        .auth(response.body.accessToken, { type: 'bearer' })
        .expect(401);
      await request(app.getHttpServer())
        .post('/auth/mobile/login/email')
        .send({
          email: 'admin@example.com',
          password: 'Test-admin-password-2026!',
        })
        .expect(200);
    });

    it('verifies the Google mobile ID token before creating the common session', async () => {
      const verifier = vi
        .spyOn(app.get(GoogleTokenVerifier), 'verify')
        .mockResolvedValue({
          sub: 'mobile-google-sub',
          email: 'mobile@example.com',
          emailVerified: true,
        });
      const response = await request(app.getHttpServer())
        .post('/auth/mobile/login/google')
        .send({ idToken: 'google-id-token' })
        .expect(200);
      expect(verifier).toHaveBeenCalledWith('google-id-token');
      expect(response.headers['set-cookie']).toBeUndefined();
      expect(response.body.user.email).toBe('mobile@example.com');
      await request(app.getHttpServer())
        .get('/auth/me')
        .auth(response.body.accessToken, { type: 'bearer' })
        .expect(200);
      await request(app.getHttpServer())
        .post('/auth/mobile/login/google')
        .send({ sub: 'forged', email: 'mobile@example.com' })
        .expect(400);
    });

    it('rejects missing, forged, cross-browser and reused OAuth state before contacting Google', async () => {
      expectRefusedCallback(
        await request(app.getHttpServer()).get('/auth/web/google/callback?code=x'),
      );
      expectRefusedCallback(
        await request(app.getHttpServer()).get('/auth/web/google/callback?code=x&state=forged'),
      );
      expect(exchange).not.toHaveBeenCalled();
      const { browser, state } = await login();
      exchange.mockClear();
      expectRefusedCallback(
        await browser.get('/auth/web/google/callback')
        .query({ code: 'x', state }),
      );
      const start = await browser.get('/auth/web/login/google').expect(302);
      expectRefusedCallback(
        await request(app.getHttpServer()).get('/auth/web/google/callback')
        .query({
          code: 'x',
          state: new URL(start.headers.location).searchParams.get('state'),
        }),
      );
      expect(exchange).not.toHaveBeenCalled();
    });

    it('rejects invalid tokens and access/refresh token substitution', async () => {
      const { response } = await login();
      await request(app.getHttpServer())
        .post('/auth/mobile/refresh')
        .send({ refreshToken: response.body.accessToken })
        .expect(401);
      await request(app.getHttpServer())
        .get('/auth/me')
        .auth(response.body.refreshToken, { type: 'bearer' })
        .expect(401);
      await request(app.getHttpServer())
        .get('/auth/me')
        .auth('invalid', { type: 'bearer' })
        .expect(401);
      await request(app.getHttpServer())
        .post('/auth/mobile/refresh')
        .send({})
        .expect(400);
      const jwt = app.get(JwtService);
      const claims = jwt.decode(response.body.accessToken);
      for (const override of [
        { exp: 1, iat: 0 },
        { iss: 'another-issuer' },
        { sid: 'unknown' },
        { sub: 'another-user' },
        { exp: undefined },
      ]) {
        const payload = { ...claims, ...override };
        if (payload.exp === undefined) delete payload.exp;
        const token = jwt.sign(payload);
        await request(app.getHttpServer())
          .get('/auth/me')
          .auth(token, { type: 'bearer' })
          .expect(401);
      }
    });

    it('rejects existing email accounts instead of implicitly linking them', async () => {
      profile.mockImplementation((_token, done) =>
        done(null, {
          provider: 'google',
          id: 'another-sub',
          emails: [{ value: 'alice@example.com', verified: true }],
        }),
      );
      const browser = request.agent(app.getHttpServer());
      const start = await browser.get('/auth/web/login/google').expect(302);
      expectRefusedCallback(
        await browser.get('/auth/web/google/callback')
        .query({
          code: 'x',
          state: new URL(start.headers.location).searchParams.get('state'),
        }), 'USER_EMAIL_ALREADY_USED',
      );
    });

    it('rejects suspended users both at login and when using existing tokens', async () => {
      const { response } = await login();
      const { sub } = app.get(JwtService).decode(response.body.accessToken);
      const users = app.get<UserRepository>(USER_REPOSITORY);
      const user = (await users.findById(sub))!;
      user.block();
      await users.save(user);
      await request(app.getHttpServer())
        .get('/auth/me')
        .auth(response.body.accessToken, { type: 'bearer' })
        .expect(401);
      await request(app.getHttpServer())
        .post('/auth/mobile/refresh')
        .send({ refreshToken: response.body.refreshToken })
        .expect(401);
      const browser = request.agent(app.getHttpServer());
      const start = await browser.get('/auth/web/login/google').expect(302);
      expectRefusedCallback(
        await browser.get('/auth/web/google/callback')
        .query({
          code: 'x',
          state: new URL(start.headers.location).searchParams.get('state'),
        }),
      );
      const identities = app.get<AuthIdentityRepository>(
        AUTH_IDENTITY_REPOSITORY,
      );
      expect(
        (await identities.findByProvider(AuthProvider.GOOGLE, 'google-sub'))
          ?.subjectId,
      ).toBe(sub);
    });

    it('rejects unverified Google email and denied consent', async () => {
      profile.mockImplementation((_token, done) =>
        done(null, {
          provider: 'google',
          id: 'sub',
          emails: [{ value: 'new@example.com', verified: false }],
        }),
      );
      const browser = request.agent(app.getHttpServer());
      const start = await browser.get('/auth/web/login/google').expect(302);
      expectRefusedCallback(
        await browser.get('/auth/web/google/callback')
        .query({
          code: 'x',
          state: new URL(start.headers.location).searchParams.get('state'),
        }),
      );
      expectRefusedCallback(
        await browser.get('/auth/web/google/callback?error=access_denied'),
      );
    });
    it.each([
      [new InvalidSessionException(), 'Session unavailable'],
      [new AccountUnavailableException(), 'Account unavailable'],
      [new InvalidGoogleIdentityException(), 'Invalid Google identity'],
    ])(
      'maps application error %s to the existing HTTP response',
      async (error, message) => {
        vi.spyOn(app.get(AuthenticateUseCase), 'handle').mockRejectedValueOnce(
          error,
        );
        const response = await request(app.getHttpServer())
          .get('/auth/me')
          .auth('test-token', { type: 'bearer' })
          .expect(401);
        expect(response.body).toEqual({ code: error.code, message, details: null });
      },
    );

    it('does not turn unexpected failures into authentication errors or expose their details', async () => {
      app.useLogger(false);
      vi.spyOn(app.get(AuthenticateUseCase), 'handle').mockRejectedValueOnce(
        new Error('Internal repository failure'),
      );
      const response = await request(app.getHttpServer())
        .get('/auth/me')
        .auth('test-token', { type: 'bearer' })
        .expect(500);
      expect(response.body).toEqual({
        code: 'INTERNAL_SERVER_ERROR',
        message: 'Une erreur interne est survenue',
        details: null,
      });
    });
    it('bootstraps a hashed EMAIL identity from the User event and authenticates the super admin', async () => {
      const users = app.get<UserRepository>(USER_REPOSITORY);
      const admin = (await users.findByEmail('admin@example.com'))!;
      const identity = (await app
        .get<AuthIdentityRepository>(AUTH_IDENTITY_REPOSITORY)
        .findByProvider(AuthProvider.EMAIL, 'admin@example.com'))!;
      expect(identity.subjectId).toBe(admin.id);
      const hash = identity.toPrimitives().passwordHash!;
      expect(hash).not.toBe('Test-admin-password-2026!');
      expect(
        await app
          .get<PasswordEncryptionGateway>(PASSWORD_ENCRYPTION)
          .compare('Test-admin-password-2026!', hash),
      ).toBe(true);
      const loggedIn = await request(app.getHttpServer())
        .post('/auth/mobile/login/email')
        .send({
          email: ' ADMIN@EXAMPLE.COM ',
          password: 'Test-admin-password-2026!',
        })
        .expect(200);
      expect(loggedIn.headers['cache-control']).toBe('no-store');
      expect(Object.keys(loggedIn.body).sort()).toEqual([
        'accessToken',
        'expiresIn',
        'refreshToken',
        'sessionId',
        'tokenType',
        'user',
      ]);
      const me = await request(app.getHttpServer())
        .get('/auth/me')
        .auth(loggedIn.body.accessToken, { type: 'bearer' })
        .expect(200);
      expect(me.body.subjectId).toBe(admin.id);
      await request(app.getHttpServer())
        .post('/auth/mobile/refresh')
        .send({ refreshToken: loggedIn.body.refreshToken })
        .expect(200);
      await request(app.getHttpServer())
        .post('/auth/mobile/logout')
        .auth(loggedIn.body.accessToken, { type: 'bearer' })
        .expect(204);
      await request(app.getHttpServer())
        .post('/auth/mobile/refresh')
        .send({ refreshToken: loggedIn.body.refreshToken })
        .expect(401);
    });

    it('rejects wrong credentials, malformed requests and suspended email accounts', async () => {
      for (const email of ['admin@example.com', 'unknown@example.com']) {
        const response = await request(app.getHttpServer())
          .post('/auth/mobile/login/email')
          .send({ email, password: 'wrong-password' })
          .expect(401);
        expect(response.body.message).toBe('Invalid email or password');
      }
      await request(app.getHttpServer())
        .post('/auth/mobile/login/email')
        .send({ email: 'admin@example.com', password: 123 })
        .expect(400);
      const users = app.get<UserRepository>(USER_REPOSITORY);
      const admin = (await users.findByEmail('admin@example.com'))!;
      admin.block();
      await users.save(admin);
      await request(app.getHttpServer())
        .post('/auth/mobile/login/email')
        .send({
          email: 'admin@example.com',
          password: 'Test-admin-password-2026!',
        })
        .expect(401);
    });

    it('refuses Google for the super admin even if an old Google identity and session exist', async () => {
      const admin = (await app
        .get<UserRepository>(USER_REPOSITORY)
        .findByEmail('admin@example.com'))!;
      const identity = await app
        .get<AuthIdentityRepository>(AUTH_IDENTITY_REPOSITORY)
        .create(
          AuthIdentity.prepareCreation({
            subjectId: admin.id!,
            provider: AuthProvider.GOOGLE,
            providerSubject: 'google-sub',
          }),
        );
      const browser = request.agent(app.getHttpServer());
      const start = await browser.get('/auth/web/login/google').expect(302);
      expectRefusedCallback(
        await browser.get('/auth/web/google/callback')
        .query({
          code: 'x',
          state: new URL(start.headers.location).searchParams.get('state'),
        }),
      );
      const session = await app
        .get<SessionRepository>(SESSION_REPOSITORY)
        .create(
          Session.prepareCreation({
            subjectId: admin.id!,
            identityId: identity.id,
            ttlSeconds: 3600,
          }),
        );
      const claims = {
        sub: admin.id,
        sid: session.id,
        jti: 'old-session-token',
        iss: 'about-us',
        exp: Math.floor(Date.now() / 1000) + 60,
      };
      const jwt = app.get(JwtService);
      await request(app.getHttpServer())
        .get('/auth/me')
        .auth(jwt.sign({ ...claims, tokenUse: 'access' }), { type: 'bearer' })
        .expect(401);
      await request(app.getHttpServer())
        .post('/auth/mobile/refresh')
        .send({ refreshToken: jwt.sign({ ...claims, tokenUse: 'refresh' }) })
        .expect(401);
    });
  },
);
