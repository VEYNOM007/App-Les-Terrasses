import { Body, Controller, HttpCode, Post } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { PrismaService } from '../../common/prisma/prisma.service';
import { funnelEnabled, recordFunnelStep, SurveyFunnelEventDto } from './survey-funnel';
import { CreateSurveyDto } from './dto/create-survey.dto';
import { SurveyService } from './survey.service';

@Controller('survey')
export class SurveyController {
  constructor(private readonly surveyService: SurveyService, private readonly prisma: PrismaService) {}

  @Post('funnel')
  @HttpCode(204)
  async trackFunnel(@Body() dto: SurveyFunnelEventDto): Promise<void> {
    if (!funnelEnabled()) return;
    await recordFunnelStep(this.prisma, dto.visitId, dto.source, dto.step);
  }

  /**
   * Public et anonyme. Limite dédiée (5/min/IP) plus stricte que le
   * throttler global : un questionnaire ne s'envoie qu'une fois.
   */
  @Post()
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  create(@Body() dto: CreateSurveyDto) {
    return this.surveyService.create(dto);
  }
}
