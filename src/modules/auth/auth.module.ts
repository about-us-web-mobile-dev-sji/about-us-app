import { APP_GUARD } from '@nestjs/core';
import { ChangePassword } from './application/use-cases/commands/change-password/change-password.js';
import {
  PASSWORD_CHANGE,
  type PasswordChangeGateway,
} from './application/gateways/i-password-change.gateway.js';
import { TypeormPasswordChangeGateway } from './infrastructure/persistence/typeorm-password-change.gateway.js';
import { DatabaseModule } from '../../shared/infrastructure/database/database.module.js';
import { TypeOrmModule, getRepositoryToken } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { TypeormAuthIdentityRepository } from './infrastructure/persistence/typeorm-auth-identity.repository.js';
import { TypeormSessionRepository } from './infrastructure/persistence/typeorm-session.repository.js';
import { AuthIdentityEntity } from './infrastructure/persistence/typeorm/auth-identity.entity.js';
import { AuthSessionEntity } from './infrastructure/persistence/typeorm/auth-session.entity.js';
import { SuperAdminCreatedListener } from './infrastructure/events/super-admin-created.listener.js';
import { CreateSuperAdminIdentityUseCase } from './application/use-cases/commands/create-super-admin-identity/CreateSuperAdminIdentity.js';
import { EmailLoginUseCase } from './application/use-cases/commands/email-login/EmailLogin.js';
import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { PassportModule } from '@nestjs/passport';
import googleConfig from '../../config/google.config.js';
import authConfig from '../../config/auth.config.js';
import { UserModule } from '../user/user.module.js';
import { UserAccountService } from '../user/application/user-account.service.js';
import { GoogleLoginUseCase } from './application/use-cases/commands/google-login/GoogleLogin.js';
import { RefreshTokenUseCase } from './application/use-cases/commands/refresh-token/RefreshToken.js';
import { AuthenticateUseCase } from './application/use-cases/queries/authenticate/Authenticate.js';
import { LogoutUseCase } from './application/use-cases/commands/logout/Logout.js';
import { SessionValidator } from './application/services/session-validator.service.js';
import { AccessTokenIssuer } from './application/services/access-token-issuer.service.js';
import {
  AUTH_SUBJECT,
  type AuthSubjectGateway,
} from './application/gateways/i-auth-subject.gateway.js';
import {
  ACCESS_TOKEN_SERVICE,
  type AccessTokenGateway,
} from './application/gateways/i-access-token.gateway.js';
import {
  REFRESH_TOKEN_SERVICE,
  type RefreshTokenGateway,
} from './application/gateways/i-refresh-token.gateway.js';
import {
  PASSWORD_ENCRYPTION,
  type PasswordEncryptionGateway,
} from './application/gateways/i-password-encryption.gateway.js';
import {
  AUTH_IDENTITY_REPOSITORY,
  type AuthIdentityRepository,
} from './domain/repositories/auth-identity.repositories.js';
import {
  SESSION_REPOSITORY,
  type SessionRepository,
} from './domain/repositories/session.repositories.js';
import { UserAuthSubjectGateway } from './infrastructure/services/user-auth-subject.gateway.js';
import { NestJwtService } from './infrastructure/services/jwt.services.js';
import { OpaqueRefreshTokenGateway } from './infrastructure/services/opaque-refresh-token.gateway.js';
import { GoogleTokenVerifier } from './infrastructure/services/google-token-verifier.js';
import { GOOGLE_TOKEN_VERIFIER } from './application/gateways/i-google-token-verifier.gateway.js';
import { WebAuthController } from './infrastructure/api/controllers/web-auth.controller.js';
import { MobileAuthController } from './infrastructure/api/controllers/mobile-auth.controller.js';
import { BCryptPasswordEncryptionGateway } from './infrastructure/services/bcrypt-password-encryption.gateway.js';
import { GoogleStrategy } from './infrastructure/services/google.strategy.js';
import {
  GoogleAuthGuard,
  GoogleLoginStartGuard,
} from './infrastructure/services/google-auth-guard.services.js';
import { AuthController } from './infrastructure/api/controllers/auth.controller.js';
import { AuthGuard } from './infrastructure/api/guard/auth.guard.js';
import { WebSessionCookies } from './infrastructure/api/web-session-cookies.js';
import { SessionController } from './infrastructure/api/controllers/session.controller.js';
import { ListSessionsUseCase } from './application/use-cases/queries/list-sessions/ListSessions.js';
import { RevokeSessionUseCase } from './application/use-cases/commands/revoke-session/RevokeSession.js';
import { RevokeAllSessionsUseCase } from './application/use-cases/commands/revoke-all-sessions/RevokeAllSessions.js';
import {
  SIGN_UP_POLICY,
  type SignUpPolicyGateway,
} from './application/gateways/i-sign-up-policy.gateway.js';
import { SignUpPolicyRegistry } from './infrastructure/services/sign-up-policy.registry.js';

@Module({
  imports: [
    DatabaseModule,
    TypeOrmModule.forFeature([AuthIdentityEntity, AuthSessionEntity]),
    UserModule,
    ConfigModule.forFeature(googleConfig),
    ConfigModule.forFeature(authConfig),
    PassportModule.register({ session: false }),
    JwtModule.registerAsync({
      imports: [ConfigModule.forFeature(authConfig)],
      inject: [ConfigService],
      useFactory: (config: ConfigService) => {
        const secret = config.getOrThrow<string>('auth.secret');
        if (Buffer.byteLength(secret) < 32)
          throw new Error('JWT_SECRET must contain at least 32 bytes');
        return {
          secret,
          signOptions: { algorithm: 'HS256' as const },
          verifyOptions: {
            algorithms: ['HS256' as const],
            issuer: config.getOrThrow<string>('auth.issuer'),
          },
        };
      },
    }),
  ],
  controllers: [
    AuthController,
    WebAuthController,
    MobileAuthController,
    SessionController,
  ],
  exports: [
    ChangePassword,
    AuthGuard,
    EmailLoginUseCase,
    GoogleLoginUseCase,
    RefreshTokenUseCase,
    AuthenticateUseCase,
    LogoutUseCase,
    SignUpPolicyRegistry,
  ],
  providers: [
    SignUpPolicyRegistry,
    { provide: SIGN_UP_POLICY, useExisting: SignUpPolicyRegistry },
    {
      provide: ListSessionsUseCase,
      inject: [SESSION_REPOSITORY],
      useFactory: (sessions: SessionRepository) =>
        new ListSessionsUseCase(sessions),
    },
    {
      provide: RevokeSessionUseCase,
      inject: [SESSION_REPOSITORY],
      useFactory: (sessions: SessionRepository) =>
        new RevokeSessionUseCase(sessions),
    },
    {
      provide: RevokeAllSessionsUseCase,
      inject: [SESSION_REPOSITORY],
      useFactory: (sessions: SessionRepository) =>
        new RevokeAllSessionsUseCase(sessions),
    },
    {
      provide: PASSWORD_CHANGE,
      inject: [DataSource],
      useFactory: (source: DataSource) =>
        new TypeormPasswordChangeGateway(source),
    },
    {
      provide: ChangePassword,
      inject: [
        ACCESS_TOKEN_SERVICE,
        SessionValidator,
        AUTH_SUBJECT,
        AUTH_IDENTITY_REPOSITORY,
        PASSWORD_ENCRYPTION,
        PASSWORD_CHANGE,
      ],
      useFactory: (
        access: AccessTokenGateway,
        validator: SessionValidator,
        subjects: AuthSubjectGateway,
        identities: AuthIdentityRepository,
        passwords: PasswordEncryptionGateway,
        changes: PasswordChangeGateway,
      ) =>
        new ChangePassword(
          access,
          validator,
          subjects,
          identities,
          passwords,
          changes,
        ),
    },
    { provide: GOOGLE_TOKEN_VERIFIER, useExisting: GoogleTokenVerifier },
    AuthGuard,
    // Every route requires authentication unless marked @Public().
    { provide: APP_GUARD, useExisting: AuthGuard },
    WebSessionCookies,
    {
      provide: GoogleTokenVerifier,
      inject: [ConfigService],
      useFactory: (config: ConfigService) =>
        new GoogleTokenVerifier(
          config.getOrThrow<string[]>('google.audiences'),
        ),
    },
    {
      provide: CreateSuperAdminIdentityUseCase,
      inject: [AUTH_IDENTITY_REPOSITORY, PASSWORD_ENCRYPTION],
      useFactory: (
        identities: AuthIdentityRepository,
        passwords: PasswordEncryptionGateway,
      ) => new CreateSuperAdminIdentityUseCase(identities, passwords),
    },
    SuperAdminCreatedListener,
    {
      provide: EmailLoginUseCase,
      inject: [
        AUTH_IDENTITY_REPOSITORY,
        PASSWORD_ENCRYPTION,
        AUTH_SUBJECT,
        SESSION_REPOSITORY,
        AccessTokenIssuer,
        REFRESH_TOKEN_SERVICE,
        ConfigService,
      ],
      useFactory: (
        identities: AuthIdentityRepository,
        passwords: PasswordEncryptionGateway,
        subjects: AuthSubjectGateway,
        sessions: SessionRepository,
        issuer: AccessTokenIssuer,
        refresh: RefreshTokenGateway,
        config: ConfigService,
      ) =>
        new EmailLoginUseCase(
          identities,
          passwords,
          subjects,
          sessions,
          issuer,
          refresh,
          {
            issuer: config.getOrThrow<string>('auth.issuer'),
            sessionTtlSeconds: config.getOrThrow<number>(
              'auth.sessionTtlSeconds',
            ),
          },
        ),
    },
    GoogleAuthGuard,
    GoogleLoginStartGuard,
    {
      provide: GoogleStrategy,
      useFactory: (config: ConfigService) => new GoogleStrategy(config),
      inject: [ConfigService],
    },
    {
      provide: AUTH_SUBJECT,
      useFactory: (users: UserAccountService) =>
        new UserAuthSubjectGateway(users),
      inject: [UserAccountService],
    },
    {
      provide: AUTH_IDENTITY_REPOSITORY,
      useFactory: (repo: Repository<AuthIdentityEntity>) =>
        new TypeormAuthIdentityRepository(repo),
      inject: [getRepositoryToken(AuthIdentityEntity)],
    },
    {
      provide: SESSION_REPOSITORY,
      useFactory: (repo: Repository<AuthSessionEntity>) =>
        new TypeormSessionRepository(repo),
      inject: [getRepositoryToken(AuthSessionEntity)],
    },
    {
      provide: ACCESS_TOKEN_SERVICE,
      useFactory: (jwt: JwtService) => new NestJwtService(jwt),
      inject: [JwtService],
    },
    {
      provide: REFRESH_TOKEN_SERVICE,
      useFactory: (
        repo: Repository<AuthSessionEntity>,
        config: ConfigService,
      ) =>
        new OpaqueRefreshTokenGateway(
          repo,
          config.getOrThrow<string>('auth.issuer'),
        ),
      inject: [getRepositoryToken(AuthSessionEntity), ConfigService],
    },
    { provide: PASSWORD_ENCRYPTION, useClass: BCryptPasswordEncryptionGateway },
    {
      provide: SessionValidator,
      inject: [AUTH_SUBJECT, AUTH_IDENTITY_REPOSITORY, SESSION_REPOSITORY],
      useFactory: (
        subjects: AuthSubjectGateway,
        identities: AuthIdentityRepository,
        sessions: SessionRepository,
      ) => new SessionValidator(subjects, identities, sessions),
    },
    {
      provide: AccessTokenIssuer,
      inject: [ACCESS_TOKEN_SERVICE, ConfigService],
      useFactory: (access: AccessTokenGateway, config: ConfigService) =>
        new AccessTokenIssuer(access, {
          issuer: config.getOrThrow<string>('auth.issuer'),
          accessTtlSeconds: config.getOrThrow<number>('auth.accessTtlSeconds'),
        }),
    },
    {
      provide: GoogleLoginUseCase,
      inject: [
        AUTH_SUBJECT,
        AUTH_IDENTITY_REPOSITORY,
        SESSION_REPOSITORY,
        AccessTokenIssuer,
        REFRESH_TOKEN_SERVICE,
        ConfigService,
        SIGN_UP_POLICY,
      ],
      useFactory: (
        subjects: AuthSubjectGateway,
        identities: AuthIdentityRepository,
        sessions: SessionRepository,
        accessTokens: AccessTokenIssuer,
        refresh: RefreshTokenGateway,
        config: ConfigService,
        signUpPolicy: SignUpPolicyGateway,
      ) =>
        new GoogleLoginUseCase(
          subjects,
          identities,
          sessions,
          accessTokens,
          refresh,
          {
            issuer: config.getOrThrow<string>('auth.issuer'),
            sessionTtlSeconds: config.getOrThrow<number>(
              'auth.sessionTtlSeconds',
            ),
          },
          signUpPolicy,
        ),
    },
    {
      provide: RefreshTokenUseCase,
      inject: [
        REFRESH_TOKEN_SERVICE,
        SessionValidator,
        SESSION_REPOSITORY,
        AccessTokenIssuer,
        AUTH_SUBJECT,
      ],
      useFactory: (
        refresh: RefreshTokenGateway,
        validator: SessionValidator,
        sessions: SessionRepository,
        issuer: AccessTokenIssuer,
        subjects: AuthSubjectGateway,
      ) =>
        new RefreshTokenUseCase(refresh, validator, sessions, issuer, subjects),
    },
    {
      provide: AuthenticateUseCase,
      inject: [ACCESS_TOKEN_SERVICE, SessionValidator, AUTH_SUBJECT],
      useFactory: (
        access: AccessTokenGateway,
        validator: SessionValidator,
        subjects: AuthSubjectGateway,
      ) => new AuthenticateUseCase(access, validator, subjects),
    },
    {
      provide: LogoutUseCase,
      inject: [
        ACCESS_TOKEN_SERVICE,
        SessionValidator,
        SESSION_REPOSITORY,
        REFRESH_TOKEN_SERVICE,
      ],
      useFactory: (
        access: AccessTokenGateway,
        validator: SessionValidator,
        sessions: SessionRepository,
        refresh: RefreshTokenGateway,
      ) => new LogoutUseCase(access, validator, sessions, refresh),
    },
  ],
})
export class AuthModule {}
