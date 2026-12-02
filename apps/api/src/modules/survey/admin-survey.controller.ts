import { Controller, Get, Header, Query, Res, UseGuards } from '@nestjs/common';
import type { Response } from 'express';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { Roles } from '../../common/decorators/roles.decorator';
import { ListSurveyQueryDto } from './dto/list-survey-query.dto';
import { toArchitectCsv, toContactsCsv, toCsv } from './survey-csv';
import { PrismaService } from '../../common/prisma/prisma.service';
import { getFunnelStats, SurveyFunnelStatsDto } from './survey-funnel';
import { SurveyService } from './survey.service';

@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('ADMIN')
@Controller('admin/surveys')
export class AdminSurveyController {
  constructor(private readonly surveyService: SurveyService, private readonly prisma: PrismaService) {}

  @Get()
  list(@Query() query: ListSurveyQueryDto) {
    return this.surveyService.list(query);
  }

  @Get('funnel')
  @Header('Cache-Control', 'no-store')
  funnelStats(@Query() query: SurveyFunnelStatsDto) {
    return getFunnelStats(this.prisma, query);
  }

  @Get('export.csv')
  async exportCsv(
    @Query() query: ListSurveyQueryDto,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.attachment(res, 'avis-terrasses-interne', toCsv(await this.surveyService.listForCsv(query)));
  }

  @Get('export-architecte.csv')
  async exportArchitect(@Res({ passthrough: true }) res: Response) {
    return this.attachment(res, 'etude-de-marche-architecte', toArchitectCsv(await this.surveyService.listForArchitect()));
  }

  @Get('export-contacts.csv')
  async exportContacts(
    @Query() query: ListSurveyQueryDto,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.attachment(res, 'contacts-volontaires', toContactsCsv(await this.surveyService.listContacts(query)));
  }

  private attachment(res: Response, filename: string, csv: string) {
    res.setHeader('Cache-Control', 'no-store');
    const date = new Date().toISOString().slice(0, 10);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${filename}-${date}.csv"`,
    );
    return csv;
  }
}
