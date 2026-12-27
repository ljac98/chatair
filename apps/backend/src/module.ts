import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { APP_GUARD } from '@nestjs/core';
import { ApiController, AuthGuard } from './routes';
import { RealtimeGateway } from './realtime';
import { DbService } from './db';
import { FcmService } from './notifications';

@Module({
  imports: [JwtModule.register({ global: true }), ThrottlerModule.forRoot([{ ttl: 60000, limit: 120 }])],
  controllers: [ApiController], providers: [DbService, FcmService, AuthGuard, RealtimeGateway, { provide: APP_GUARD, useClass: ThrottlerGuard }],
})
export class AppModule {}
