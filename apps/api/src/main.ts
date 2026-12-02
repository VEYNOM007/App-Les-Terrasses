import { isIP } from 'node:net';
import { Logger, ValidationPipe } from '@nestjs/common';
import { ValidationExceptionFilter } from './common/filters/validation-exception.filter';
import { NestFactory } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import { AppModule } from './app.module';

const DEFAULT_CORS_ORIGINS = 'http://localhost:3000';

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    rawBody: true, // rawBody requis pour le webhook Stripe
  });

  app.enableShutdownHooks();

  const trustedProxies = (process.env.TRUSTED_PROXY_IPS ?? '').split(',').map((ip) => ip.trim()).filter(Boolean);
  if (trustedProxies.some((ip) => !isIP(ip))) {
    throw new Error('TRUSTED_PROXY_IPS doit contenir uniquement des adresses IP.');
  }
  app.set('trust proxy', trustedProxies.length > 0 ? trustedProxies : false);

  app.setGlobalPrefix('v1');

  // Cookies JWT httpOnly : parser des cookies entrants (access/refresh tokens)
  app.use(cookieParser());

  // Sécurité de base : en-têtes HTTP (X-Frame-Options, CSP, HSTS, …)
  app.use(helmet());

  // CORS restreint aux origines explicites (jamais `*`). En Phase 1 les
  // cookies httpOnly exigent `credentials: true`.
  const allowedOrigins = (process.env.CORS_ORIGINS ?? DEFAULT_CORS_ORIGINS)
    .split(',')
    .map((o) => o.trim())
    .filter((o) => o.length > 0);
  app.enableCors({ origin: allowedOrigins, credentials: true });

  // Validation globale : whitelist (ignore les champs inconnus), rejet des
  // champs non déclarés (forbidNonWhitelisted) et conversion de types (DTO).
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );

  // Filet de sécurité : transforme les erreurs de validation (class-validator,
  // message en tableau) en messages français lisibles. Les erreurs métier
  // (message en string, déjà rédigées pour l'utilisateur) restent intactes.
  app.useGlobalFilters(new ValidationExceptionFilter());

  const port = process.env.PORT ?? 3001;
  const host = process.env.BIND_HOST;
  if (host) await app.listen(port, host);
  else await app.listen(port);
  Logger.log(`API démarrée sur :${port}`, 'Bootstrap');
}
bootstrap();
