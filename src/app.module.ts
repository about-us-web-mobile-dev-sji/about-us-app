import { NotificationModule } from './modules/notification/notification.module.js';
import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { DatabaseModule } from './shared/infrastructure/database/database.module.js';
import { createObserveModule } from '@nestjs/observe';

import { AppController } from './app.controller.js';
import { HealthController } from './shared/infrastructure/http/health.controller.js';
import { AppService } from './app.service.js';
import { SchoolModule } from './modules/school/school.module.js';
import { SpacesModule } from './modules/spaces/spaces.module.js';
import { MediathequeModule } from './modules/mediatheque/mediatheque.module.js';
import { ChatModule } from './modules/chat/chat.module.js';
import { DashboardModule } from './modules/dashboard/dashboard.module.js';
import { SearchModule } from './modules/search/search.module.js';
import superAdminConfig from './config/super-admin.config.js';
import databaseConfig from './config/data-base.config.js';
import { EventEmitterModule } from '@nestjs/event-emitter';

import { AuthModule } from './modules/auth/auth.module.js';
import { UserModule } from './modules/user/user.module.js';
import { EventModule } from './modules/event/event.module.js';
import { APP_FILTER, APP_GUARD, Reflector } from '@nestjs/core';
import { RateLimitGuard } from './shared/infrastructure/http/rate-limit.js';
import { GlobalExceptionFilter } from './shared/infrastructure/http/global-exception.filter.js';

export const { ObserveModule, ObserveInstrument } = createObserveModule();

const observeEnabled =
  process.env.OBSERVE_APP_KEY !== undefined &&
  process.env.OBSERVE_APP_SECRET !== undefined;

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      load: [superAdminConfig, databaseConfig],
    }),

    DatabaseModule,

    EventEmitterModule.forRoot(),

    UserModule,
    AuthModule,
    SchoolModule,
    SpacesModule,
    EventModule,
    NotificationModule,
    MediathequeModule,
    ChatModule,
    DashboardModule,
    SearchModule,

    ...(observeEnabled
      ? [
          ObserveModule.forRoot({
            appKey: process.env.OBSERVE_APP_KEY!,
            appSecret: process.env.OBSERVE_APP_SECRET!,
            serviceId: 'about-us',
          }),
        ]
      : []),
  ],

  controllers: [AppController, HealthController],
  providers: [
    AppService,
    { provide: APP_FILTER, useClass: GlobalExceptionFilter },
    { provide: APP_GUARD, useFactory: (reflector: Reflector) => new RateLimitGuard(reflector), inject: [Reflector] },
  ],
})
export class AppModule {}
