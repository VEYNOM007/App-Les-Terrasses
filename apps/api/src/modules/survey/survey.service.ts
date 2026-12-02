import { BadRequestException, Injectable } from '@nestjs/common';
import { PrismaService } from '../../common/prisma/prisma.service';
import { Prisma } from '@prisma/client';
import { ALLOWED_OTHER_ANSWERS_KEYS, CreateSurveyDto } from './dto/create-survey.dto';
import type { ListSurveyQueryDto } from './dto/list-survey-query.dto';
import { sanitizeSource, SURVEY_CONSENT_VERSION } from './survey.constants';
import { funnelEnabled, recordFunnelStep } from './survey-funnel';

@Injectable()
export class SurveyService {
  constructor(private readonly prisma: PrismaService) {}

  async create(dto: CreateSurveyDto): Promise<{ id: string }> {
    try {
      return await this.createOnce(dto);
    } catch (error) {
      if (!dto.submissionKey || !(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== 'P2002') {
        throw error;
      }
      const existing = await this.prisma.surveyResponse.findUnique({
        where: { submissionKey: dto.submissionKey }, select: { id: true },
      });
      if (!existing) throw error;
      return existing;
    }
  }

  private async createOnce(dto: CreateSurveyDto): Promise<{ id: string }> {
    if (dto.blockers.includes('AUCUN') && dto.blockers.length > 1) {
      throw new BadRequestException('Aucun frein particulier doit être sélectionné seul.');
    }

    const email = dto.contact?.email?.trim().toLowerCase() ?? null;
    const whatsapp = dto.contact?.whatsapp?.trim() ?? null;
    const hasContact = email !== null || whatsapp !== null;

    // Le contact est facultatif, mais son enregistrement exige un
    // consentement explicite — vérifié aussi côté serveur.
    if (hasContact && dto.contact?.consent !== true) {
      throw new BadRequestException(
        'Le consentement est requis pour enregistrer un contact.',
      );
    }

    return this.prisma.$transaction(async (tx) => {
      const sanitizeText = (value: unknown): string | null => {
        if (typeof value !== 'string') return null;
        const cleaned = value.replace(/[\u0000-\u001F\u007F-\u009F]/g, '').trim();
        if (cleaned.length === 0) return null;
        return cleaned.slice(0, 200);
      };

      let otherAnswers: Record<string, string> | undefined;
      if (dto.otherAnswers && typeof dto.otherAnswers === 'object') {
        const cleaned: Record<string, string> = {};
        for (const [key, value] of Object.entries(dto.otherAnswers)) {
          if (!ALLOWED_OTHER_ANSWERS_KEYS.has(key)) continue;
          if (key === 'residence' && !['EUROPE_AUTRE', 'AUTRE'].includes(dto.residence)) continue;
          const text = sanitizeText(value);
          if (!text) continue;
          if (key === 'freins') {
            if (!Array.isArray(dto.blockers) || !dto.blockers.includes('AUTRE')) continue;
          }
          if (key === 'decision') {
            if (!Array.isArray(dto.decisionMakers) || !dto.decisionMakers.includes('AUTRE')) continue;
          }
          if (key === 'reassurances') {
            if (!Array.isArray(dto.reassurances) || !dto.reassurances.includes('AUTRE')) continue;
          }
          cleaned[key] = text.slice(0, 200);
        }
        if (Object.keys(cleaned).length > 0) {
          otherAnswers = cleaned;
        }
      }

      const response = await tx.surveyResponse.create({
        data: {
          source: sanitizeSource(dto.source),
          submissionKey: dto.submissionKey,
          residence: dto.residence,
          togoLink: dto.togoLink,
          projectGoal: dto.projectGoal,
          preference: dto.preference,
          whyText: dto.whyText?.trim() || null,
          budget: dto.budget,
          budgetCurrency: dto.budgetCurrency,
          size: dto.size,
          acquisitionHorizon: dto.acquisitionHorizon,
          livingArea: dto.livingArea,
          financingMode: dto.financingMode,
          decisionMakers: dto.decisionMakers,
          blockers: dto.blockers,
          reassurances: dto.reassurances,
          experienceText: dto.experienceText?.trim() || null,
          intentBefore: typeof dto.intentBefore === 'number' ? dto.intentBefore : null,
          intentAfter: typeof dto.intentAfter === 'number' ? dto.intentAfter : null,
          topAtouts: Array.isArray(dto.topAtouts) ? dto.topAtouts : [],
          remainingBlockers: dto.remainingBlockers?.trim() || null,
          otherAnswers: otherAnswers ?? undefined,
        },
      });

      if (hasContact) {
        await tx.surveyContact.create({
          data: {
            responseId: response.id,
            email,
            whatsapp,
            consent: true,
            consentAt: new Date(),
            consentVersion: SURVEY_CONSENT_VERSION,
          },
        });
      }

      if (dto.funnelVisitId && funnelEnabled()) {
        await recordFunnelStep(tx, dto.funnelVisitId, dto.source, hasContact ? 'CONTACT' : 'SUBMIT');
      }

      return { id: response.id };
    });
  }

  private sourceFilter({ source, withoutSource }: ListSurveyQueryDto): Prisma.SurveyResponseWhereInput {
    if (withoutSource === 'true') return { OR: [{ source: null }, { source: '' }] };
    if (!source) return {};
    const normalized = sanitizeSource(source);
    return normalized ? { source: normalized } : { id: { in: [] } };
  }

  async list(query: ListSurveyQueryDto) {
    const rows = await this.prisma.surveyResponse.findMany({
      where: this.sourceFilter(query),
      orderBy: { createdAt: 'desc' },
      include: {
        contact: {
          select: { email: true, whatsapp: true, consent: true },
        },
      },
    });
    return rows.map(({ contact, submissionKey: _submissionKey, ...row }) => ({
      ...row,
      contact: contact?.consent ? contact : null,
    }));
  }

  listForCsv(query: ListSurveyQueryDto) {
    return this.prisma.surveyResponse.findMany({
      where: this.sourceFilter(query),
      orderBy: { createdAt: 'desc' },
    });
  }

  listForArchitect() {
    return this.prisma.surveyResponse.findMany({
      select: {
        residence: true, source: true, projectGoal: true, preference: true,
        budget: true, size: true, blockers: true, reassurances: true,
        acquisitionHorizon: true, livingArea: true, financingMode: true,
        topAtouts: true, intentBefore: true, intentAfter: true,
      },
    });
  }

  listContacts(query: ListSurveyQueryDto) {
    return this.prisma.surveyContact.findMany({
      where: {
        response: this.sourceFilter(query),
        consent: true,
        consentAt: { not: null },
        OR: [{ email: { not: null } }, { whatsapp: { not: null } }],
      },
      select: { email: true, whatsapp: true, consentAt: true, consentVersion: true },
      orderBy: { consentAt: 'desc' },
    });
  }
}
