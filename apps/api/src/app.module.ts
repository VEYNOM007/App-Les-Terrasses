import { Module } from '@nestjs/common';
import { BullModule } from '@nestjs/bullmq';
import { APP_FILTER, APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { PrismaModule } from './common/prisma/prisma.module';
import { RedisModule } from './common/redis/redis.module';
import { EmailModule } from './common/email/email.module';
import { StorageModule } from './common/storage/storage.module';
import { MultipartExceptionFilter } from './common/upload/multipart-exception.filter';

import { AuthModule } from './modules/auth/auth.module';
import { CatalogModule } from './modules/catalog/catalog.module';
import { ProjectModule } from './modules/project/project.module';
import { ReservationModule } from './modules/reservation/reservation.module';
import { PaymentModule } from './modules/payment/payment.module';
import { ConstructionModule } from './modules/construction/construction.module';
import { PortalModule } from './modules/portal/portal.module';
import { NotificationModule } from './modules/notification/notification.module';
import { ArtisanModule } from './modules/artisan/artisan.module';
import { ContractModule } from './modules/contract/contract.module';
import { LaunchModule } from './modules/launch/launch.module';
import { AdminModule } from './modules/admin/admin.module';
import { KycModule } from './modules/kyc/kyc.module';
import { SurveyModule } from './modules/survey/survey.module';

@Module({
  imports: [
    BullModule.forRoot({ connection: { url: process.env.REDIS_URL } }),
    // Rate limiting global : 100 req/min/IP. Les webhooks providers
    // (serveur-à-serveur) sont exemptés via @SkipThrottle().
    ThrottlerModule.forRoot({ throttlers: [{ ttl: 60_000, limit: 100 }] }),
    PrismaModule,
    RedisModule,
    EmailModule,
    StorageModule, // global : stockage B2 accessible partout (KYC, contrats, signatures)
    NotificationModule, // global, doit être importé tôt
    AuthModule,
    CatalogModule,
    ProjectModule,
    ReservationModule,
    PaymentModule,
    ConstructionModule,
    PortalModule,
    ArtisanModule,
    ContractModule,
    LaunchModule,
    AdminModule,
    KycModule,
    SurveyModule,
  ],
  providers: [
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    { provide: APP_FILTER, useClass: MultipartExceptionFilter },
  ],
})
export class AppModule {}
