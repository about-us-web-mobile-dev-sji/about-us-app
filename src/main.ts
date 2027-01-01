import { NestFactory } from '@nestjs/core';
import cookieParser from 'cookie-parser';
import { AppModule, ObserveInstrument } from './app.module.js';
import { registerBodyParsers } from './shared/infrastructure/http/body-limits.js';
import { corsOriginAllowed } from './shared/infrastructure/http/cors.js';

async function bootstrap() {
  const app = await NestFactory.create(AppModule, {
    instrument: ObserveInstrument,
    bodyParser: false,
  });

  registerBodyParsers(app);
  app.use(cookieParser());
  app.enableShutdownHooks();

  app.enableCors({
    // Liste blanche : portail web (AUTH_WEB_ORIGIN) et CORS_ORIGINS ; voir cors.ts.
    origin: (
      origin: string | undefined,
      callback: (err: Error | null, allow?: boolean) => void,
    ) => callback(null, corsOriginAllowed(origin)),
    credentials: true,
    methods: 'GET,HEAD,PUT,PATCH,POST,DELETE',
    preflightContinue: false,
    optionsSuccessStatus: 204,
  });

  await app.listen(process.env.PORT ?? 3000);
}
await bootstrap();
