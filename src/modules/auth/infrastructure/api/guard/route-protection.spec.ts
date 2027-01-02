import 'reflect-metadata';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import type { ExecutionContext } from '@nestjs/common';
import { APP_GUARD, Reflector } from '@nestjs/core';
import { AuthGuard } from './auth.guard.js';
import { RolesGuard } from './roles.guard.js';
import { AuthModule } from '../../../auth.module.js';
import { InsufficientRoleException } from '../../../domain/exceptions/insufficient-role.exception.js';
import { GlobalRole } from '../../../../user/domain/enum/global-role.enum.js';
import { UserController } from '../../../../user/infrastructure/api/controllers/user.controller.js';
import { EventLogController } from '../../../../event/infrastructure/api/controllers/event-log.controller.js';
import { WebAuthController } from '../controllers/web-auth.controller.js';
import type { AuthenticateUseCase } from '../../../application/use-cases/queries/authenticate/Authenticate.js';

type ControllerClass = new (...args: never[]) => object;

const contextFor = (
  controller: ControllerClass,
  method: string,
  request: Record<string, unknown> = {},
): ExecutionContext =>
  ({
    getHandler: () => (controller.prototype as Record<string, () => unknown>)[method],
    getClass: () => controller,
    switchToHttp: () => ({ getRequest: () => request }),
  }) as unknown as ExecutionContext;

const fakeRequest = () =>
  ({
    cookies: {},
    get: (header: string) => (header.toLowerCase() === 'authorization' ? 'Bearer token' : undefined),
  }) as Record<string, unknown>;

describe('global AuthGuard', () => {
  it('is registered as APP_GUARD by the AuthModule', () => {
    const providers = Reflect.getMetadata('providers', AuthModule) as unknown[];
    expect(providers).toContainEqual({ provide: APP_GUARD, useExisting: AuthGuard });
  });

  it('authenticates a route that is not @Public()', async () => {
    const authenticate = { handle: vi.fn().mockRejectedValue(new Error('no token')) };
    const guard = new AuthGuard(authenticate as unknown as AuthenticateUseCase, new Reflector());

    await expect(guard.canActivate(contextFor(UserController, 'getAllUsers', fakeRequest()))).rejects.toThrow();
    expect(authenticate.handle).toHaveBeenCalledOnce();
  });

  it('lets a @Public() route through without a token', async () => {
    const authenticate = { handle: vi.fn() };
    const guard = new AuthGuard(authenticate as unknown as AuthenticateUseCase, new Reflector());

    await expect(guard.canActivate(contextFor(WebAuthController, 'google', fakeRequest()))).resolves.toBe(true);
    expect(authenticate.handle).not.toHaveBeenCalled();
  });

  it('does not authenticate a request twice', async () => {
    const authenticate = { handle: vi.fn() };
    const guard = new AuthGuard(authenticate as unknown as AuthenticateUseCase, new Reflector());
    const request = { ...fakeRequest(), auth: { user: { id: 'u-1' } } };

    await expect(guard.canActivate(contextFor(UserController, 'getAllUsers', request))).resolves.toBe(true);
    expect(authenticate.handle).not.toHaveBeenCalled();
  });
});

describe('platform administration routes', () => {
  const guard = new RolesGuard(new Reflector());
  const routes: Array<[string, ControllerClass, string]> = [
    ['GET /users', UserController, 'getAllUsers'],
    ['PATCH /users/:userId/status', UserController, 'updateUserStatus'],
    ['GET /event-logs', EventLogController, 'list'],
    ['GET /event-logs/aggregate/:entityType/:entityId', EventLogController, 'findByAggregate'],
    ['GET /event-logs/:id', EventLogController, 'findOne'],
  ];
  const asRole = (globalRole: GlobalRole) => ({ auth: { user: { id: 'u-1', globalRole } } });

  it.each(routes)('%s answers 403 to a USER', (_label, controller, method) => {
    expect(() => guard.canActivate(contextFor(controller, method, asRole(GlobalRole.USER)))).toThrow(
      InsufficientRoleException,
    );
  });

  it.each(routes)('%s lets a SUPER_ADMIN through', (_label, controller, method) => {
    expect(guard.canActivate(contextFor(controller, method, asRole(GlobalRole.SUPER_ADMIN)))).toBe(true);
  });
});

describe('@Public() routes', () => {
  // Any new public route must be added here on purpose.
  const EXPECTED_PUBLIC_FILES = [
    'app.controller.ts',
    'modules/auth/infrastructure/api/controllers/mobile-auth.controller.ts',
    'modules/auth/infrastructure/api/controllers/web-auth.controller.ts',
    // Pas de session utilisateur : protégée par le jeton interne du service IA.
    'modules/mediatheque/infrastructure/http/internal-resource.controller.ts',
    'shared/infrastructure/http/health.controller.ts',
  ];

  const root = join(import.meta.dirname, '../../../../..');
  const sources: string[] = [];
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir)) {
      const path = join(dir, entry);
      if (statSync(path).isDirectory()) walk(path);
      else if (path.endsWith('.ts') && !path.endsWith('.spec.ts')) sources.push(path);
    }
  };
  walk(root);

  it('are limited to the sign-in flows and the root endpoint', () => {
    const publicFiles = sources
      .filter((path) => /^\s*@Public\(\)\s*$/m.test(readFileSync(path, 'utf8')))
      .map((path) => relative(root, path))
      .sort();
    expect(publicFiles).toEqual(EXPECTED_PUBLIC_FILES);
  });
});
