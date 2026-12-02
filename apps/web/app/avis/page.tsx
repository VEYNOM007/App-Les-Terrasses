'use client';

import Link from 'next/link';
import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  Loader2,
  ShieldCheck,
} from 'lucide-react';
import Brand from '../../components/Brand';
import {
  BUDGET_OPTIONS,
  OPTIONAL_QUESTIONS,
  type OptionalQuestionKey,
  initialAnswers,
  SURVEY_STEPS,
  TOTAL_QUESTIONS,
  type SurveyAnswers,
  type SurveyStep,
} from '../../lib/survey/questions';
import {
  buildSubmission,
  contactError,
  isStepComplete,
  stepErrorMessage,
} from '../../lib/survey/validation';
import { getStudyVisit, trackStudyVisit } from '../../lib/survey/funnel';
import { readSourceCookie } from '../../lib/survey/source';
import { submitSurvey } from '../../lib/api';

type Phase = 'intro' | 'form' | 'done';

const OPTIONAL_FIELD_BY_STEP: Partial<Record<SurveyStep['key'], OptionalQuestionKey>> = {
  projectGoal: 'acquisitionHorizon',
  budget: 'financingMode',
  size: 'livingArea',
};

/**
 * La note « champs facultatifs » ne s'affiche que sur les écrans qui
 * contiennent réellement un champ facultatif : les textes libres et les
 * écrans à choix proposant une option « Autre… » (dont la précision est
 * facultative). Les écrans purement obligatoires (atouts, budget, notes
 * d'intention…) n'en ont pas besoin.
 */
function stepHasOptionalField(step: SurveyStep): boolean {
  if (step.kind === 'contact') return false;
  if (step.kind === 'text' || step.kind === 'remainingBlockers') return true;
  if (step.kind === 'single' || step.kind === 'multi') {
    return step.options.some(
      (option) =>
        option.value.toUpperCase() === 'AUTRE' ||
        option.label.toLowerCase().includes('autre'),
    );
  }
  return false;
}

export default function AvisPage() {
  const [phase, setPhase] = useState<Phase>('intro');
  const [stepIndex, setStepIndex] = useState(0);
  const [answers, setAnswers] = useState<SurveyAnswers>(initialAnswers);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState(false);
  const visit = useRef<ReturnType<typeof getStudyVisit>>(undefined);
  const submissionKey = useRef<string | undefined>(undefined);

  const steps = SURVEY_STEPS;
  const step = steps[stepIndex];
  const optionalKey = OPTIONAL_FIELD_BY_STEP[step.key];
  const progress = phase === 'done' ? 100 : ((stepIndex + 1) / TOTAL_QUESTIONS) * 100;
  /** L'écran des atouts ne permet pas de revenir à la note « avant ». */
  const canGoBack = stepIndex > 0 && step?.kind !== 'atouts';

  useEffect(() => {
    if (phase === 'form') window.scrollTo({ top: 0, behavior: 'auto' });
  }, [phase, stepIndex]);

  function update<K extends keyof SurveyAnswers>(key: K, value: SurveyAnswers[K]) {
    setAnswers((previous) => ({ ...previous, [key]: value }));
    setError(null);
  }

  function toggleMulti(
    key: 'decisionMakers' | 'blockers' | 'reassurances',
    value: string,
  ) {
    const current = answers[key];
    const isAdding = !current.includes(value);
    let next = isAdding ? [...current, value] : current.filter((item) => item !== value);
    if (key === 'blockers' && isAdding) {
      next = value === 'AUCUN' ? [value] : next.filter((item) => item !== 'AUCUN');
    }
    update(key, next);
    if (current.includes('AUTRE') && !next.includes('AUTRE')) {
      const otherKey = getOtherKeyForMulti(key);
      if (otherKey && answers.otherAnswers[otherKey]) {
        const updated = { ...answers.otherAnswers };
        delete updated[otherKey];
        update('otherAnswers', updated);
      }
    }
  }

  function updateOtherAnswer(key: string, value: string) {
    const cleaned = value.slice(0, 200);
    update('otherAnswers', { ...answers.otherAnswers, [key]: cleaned });
  }

  function getOtherKeyForMulti(key: 'decisionMakers' | 'blockers' | 'reassurances'): string | null {
    if (key === 'blockers') return 'freins';
    if (key === 'decisionMakers') return 'decision';
    return null;
  }

  function getOtherKeyForStep(stepKey: string): string | null {
    if (stepKey === 'blockers') return 'freins';
    if (stepKey === 'decisionMakers') return 'decision';
    if (stepKey === 'residence') return 'residence';
    if (stepKey === 'togoLink') return 'togoLink';
    if (stepKey === 'projectGoal') return 'projectGoal';
    if (stepKey === 'preference') return 'preference';
    if (stepKey === 'size') return 'size';
    if (stepKey === 'reassurances') return 'reassurances';
    return null;
  }

  function setIntent(key: 'intentBefore' | 'intentAfter', value: number) {
    update(key, value);
    setError(null);
  }

  function toggleTopAtouts(value: string) {
    const current = answers.topAtouts;
    if (current.includes(value)) {
      update('topAtouts', current.filter((item) => item !== value));
      setError(null);
      return;
    }
    if (current.length >= 3) {
      setError('Sélectionnez au maximum 3 atouts.');
      return;
    }
    update('topAtouts', [...current, value]);
    setError(null);
  }

  async function submit() {
    setSubmitting(true);
    setSubmitError(false);
    try {
      submissionKey.current ??= visit.current?.submissionKey ?? globalThis.crypto?.randomUUID?.();
      await submitSurvey({
        ...buildSubmission(answers, readSourceCookie()),
        submissionKey: submissionKey.current,
        funnelVisitId: visit.current?.id,
      });
      setPhase('done');
    } catch (cause) {
      console.warn('[avis] envoi impossible :', cause);
      setSubmitError(true);
    } finally {
      setSubmitting(false);
    }
  }

  function goNext() {
    if (!step) return;
    if (!isStepComplete(step, answers)) {
      setError(
        step.kind === 'contact'
          ? (contactError(answers) ?? stepErrorMessage(step))
          : stepErrorMessage(step),
      );
      return;
    }
    if (stepIndex === SURVEY_STEPS.length - 1) {
      void submit();
      return;
    }
    setError(null);
    setStepIndex((index) => index + 1);
  }

  function goBack() {
    setError(null);
    if (step?.kind === 'atouts') return;
    if (stepIndex === 0) {
      setPhase('intro');
      return;
    }
    setStepIndex((index) => index - 1);
  }

  return (
    <main className="min-h-screen bg-cream text-body">
      <header className="border-b border-line bg-cream/95 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-3xl items-center justify-between px-4 sm:px-6">
          <Link prefetch={false} href="/" aria-label="Accueil">
            <Brand compact />
          </Link>
          <Link prefetch={false} href="/" className="text-xs font-medium text-muted hover:text-ink">
            Retour au site
          </Link>
        </div>
      </header>

      <div className="mx-auto max-w-3xl px-4 py-6 sm:px-6 sm:py-12">
        {phase === 'intro' && (
          <section className="card p-5 sm:p-10">
            <p className="eyebrow text-laterite-dark">Étude de marché · ≈ 3 min</p>
            <h1 className="mt-3 font-serif text-3xl font-semibold leading-tight text-ink sm:text-4xl">
              Les Terrasses : donnez votre avis
            </h1>
            <p className="mt-5 text-base leading-relaxed text-muted">
              Projet à l&apos;étude, sans engagement ni paiement.
            </p>
            <p className="mt-4 text-sm leading-relaxed text-muted">
              Vos réponses servent à comprendre la demande et à adapter le projet.
              Vous pouvez participer sans laisser vos coordonnées.
            </p>

            <ul className="mt-7 space-y-3 text-sm text-ink/80">
              <li className="flex items-center gap-2.5">
                <Check className="h-4 w-4 text-lagoon" /> {TOTAL_QUESTIONS} étapes, une par écran
              </li>
              <li className="flex items-center gap-2.5">
                <Check className="h-4 w-4 text-lagoon" /> Aucune vente, aucun paiement
              </li>
              <li className="flex items-center gap-2.5">
                <Check className="h-4 w-4 text-lagoon" /> Contact facultatif pour être informé du lancement
              </li>
            </ul>

            <button
              onClick={() => {
                visit.current ??= getStudyVisit();
                if (visit.current) trackStudyVisit(visit.current, 'START', readSourceCookie());
                setPhase('form');
                setStepIndex(0);
                setError(null);
              }}
              className="btn-primary mt-8 w-full sm:w-auto"
            >
              Commencer <ArrowRight className="h-4 w-4" />
            </button>

            <p className="mt-4 text-xs text-muted">
              Les réponses sont conservées pendant l&apos;étude. Vous pouvez exercer vos droits
              en écrivant à immo.les.terrasses@gmail.com.{' '}
              <a href="/confidentialite" className="underline underline-offset-4 hover:text-ink">
                En savoir plus
              </a>
            </p>
          </section>
        )}

        {phase === 'form' && step && (
          <section>
            {/* Progression */}
            <div className="mb-4 sm:mb-6">
              <div className="flex items-center justify-between text-xs text-muted">
                <span className="font-medium">
                  Étape {stepIndex + 1} sur {TOTAL_QUESTIONS}
                </span>
                <span>≈ 3 min</span>
              </div>
              <div
                className="mt-2 h-2 w-full overflow-hidden rounded-full bg-cream-deep"
                role="progressbar"
                aria-valuemin={1}
                aria-valuemax={TOTAL_QUESTIONS}
                aria-valuenow={stepIndex + 1}
                aria-label="Progression du questionnaire"
              >
                <div
                  className="h-full rounded-full bg-laterite transition-all duration-300"
                  style={{ width: `${progress}%` }}
                />
              </div>
            </div>

            <div className="card p-5 sm:p-8">
              <p className="eyebrow text-laterite-dark">
                {step.kind === 'contact' ? 'Dernière étape' : 'Votre avis'}
              </p>
              <h1 className="mt-2 font-serif text-xl font-semibold leading-tight text-ink sm:text-3xl">
                {step.title}
              </h1>
              {step.kind !== 'atouts' && 'hint' in step && step.hint && (
                <p className="mt-2 text-sm text-muted">{step.hint}</p>
              )}

              <div className="mt-6">
                {(step.kind === 'single' || step.kind === 'multi') && (
                  <fieldset>
                    <legend className="sr-only">{step.title}</legend>
                    <div className="space-y-2.5 pb-2">
                      {step.options.map((option) => {
                        const checked =
                          step.kind === 'single'
                            ? answers[step.key] === option.value
                            : answers[step.key].includes(option.value);
                        const isOtherOption =
                          option.value.toUpperCase() === 'AUTRE' ||
                          option.label.toLowerCase().includes('autre');
                        const otherKey = getOtherKeyForStep(step.key);
                        const showOther =
                          isOtherOption &&
                          checked &&
                          otherKey &&
                          (step.kind === 'single' || step.kind === 'multi');

                        return (
                          <React.Fragment key={option.value}>
                            <label
                              className={`flex cursor-pointer items-start gap-3 rounded-xl border p-3.5 transition-all focus-within:ring-2 focus-within:ring-laterite/30 ${
                                checked
                                  ? 'border-laterite bg-laterite/5'
                                  : 'border-line bg-white hover:border-ink/20'
                              }`}
                            >
                              <input
                                type={step.kind === 'single' ? 'radio' : 'checkbox'}
                                name={String(step.key)}
                                value={option.value}
                                checked={checked}
                                onChange={() => {
                                  if (step.kind === 'single') {
                                    update(step.key, option.value);
                                    if (
                                      (option.value.toUpperCase() === 'AUTRE' ||
                                        option.label.toLowerCase().includes('autre')) &&
                                      otherKey
                                    ) {
                                      // keep other answer if switching to autre? or allow; will show field
                                    } else if (otherKey && answers.otherAnswers[otherKey]) {
                                      const updated = { ...answers.otherAnswers };
                                      delete updated[otherKey];
                                      update('otherAnswers', updated);
                                    }
                                  } else {
                                    toggleMulti(step.key, option.value);
                                  }
                                }}
                                className="sr-only"
                              />
                              <span
                                className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center border ${
                                  step.kind === 'single' ? 'rounded-full' : 'rounded'
                                } ${
                                  checked
                                    ? 'border-laterite bg-laterite text-white'
                                    : 'border-line bg-white'
                                }`}
                                aria-hidden="true"
                              >
                                {checked && <Check className="h-3 w-3" />}
                              </span>
                              <span>
                                <span className="block text-sm font-medium text-ink">
                                  {option.label}
                                </span>
                                {option.description && (
                                  <span className="mt-1 block text-xs leading-relaxed text-muted">
                                    {option.description}
                                  </span>
                                )}
                              </span>
                            </label>
                            {showOther && otherKey && (
                              <div className="ml-8 mt-2">
                                <label
                                  htmlFor={`other-${otherKey}`}
                                  className="mb-1.5 block text-xs font-medium text-ink"
                                >
                                  Précisez
                                </label>
                                <input
                                  id={`other-${otherKey}`}
                                  type="text"
                                  maxLength={200}
                                  value={answers.otherAnswers[otherKey] || ''}
                                  onChange={(event) => updateOtherAnswer(otherKey, event.target.value)}
                                  placeholder="Précisez votre réponse"
                                  className="w-full rounded-xl border border-line bg-white p-3 text-sm text-ink placeholder:text-muted/60 focus:border-laterite focus:outline-none focus:ring-2 focus:ring-laterite/20"
                                />
                                <div className="mt-1 text-right text-[11px] text-muted">
                                  {(answers.otherAnswers[otherKey] || '').length} / 200
                                </div>
                              </div>
                            )}
                          </React.Fragment>
                        );
                      })}
                    </div>
                  </fieldset>
                )}

                {step.kind === 'text' && (
                  <div>
                    <label htmlFor={`question-${String(step.key)}`} className="sr-only">
                      {step.title}
                    </label>
                    <textarea
                      id={`question-${String(step.key)}`}
                      value={answers[step.key]}
                      onChange={(event) => update(step.key, event.target.value)}
                      maxLength={step.maxLength}
                      rows={step.rows ?? 4}
                      placeholder={step.placeholder}
                      className="w-full rounded-xl border border-line bg-white p-4 text-sm text-ink placeholder:text-muted/60 focus:border-laterite focus:outline-none focus:ring-2 focus:ring-laterite/20"
                    />
                    <div className="mt-1 text-right text-[11px] text-muted">
                      {answers[step.key].length} / {step.maxLength}
                    </div>
                  </div>
                )}

                {step.kind === 'intent' && (
                  <div>
                    <fieldset>
                      <legend className="sr-only">{step.title}</legend>
                      <div className="grid grid-cols-5 gap-2">
                        {[1, 2, 3, 4, 5].map((note) => {
                          const checked = answers[step.key] === note;
                          return (
                            <label
                              key={note}
                              className={`flex cursor-pointer flex-col items-center justify-center rounded-xl border py-3 transition-all focus-within:ring-2 focus-within:ring-laterite/30 ${
                                checked
                                  ? 'border-laterite bg-laterite/5'
                                  : 'border-line bg-white hover:border-ink/20'
                              }`}
                            >
                              <input
                                type="radio"
                                name={String(step.key)}
                                value={note}
                                checked={checked}
                                onChange={() => setIntent(step.key, note)}
                                className="sr-only"
                              />
                              <span className="text-base font-semibold text-ink">{note}</span>
                            </label>
                          );
                        })}
                      </div>
                      <div className="mt-2 flex justify-between text-[11px] text-muted">
                        <span>1 = pas du tout</span>
                        <span>5 = très intéressé(e)</span>
                      </div>
                    </fieldset>
                  </div>
                )}

                {step.kind === 'atouts' && (
                  <div>
                    <ul className="space-y-3">
                      {step.items.map((item) => (
                        <li key={item} className="flex items-start gap-2.5 text-sm text-ink/80">
                          <Check className="mt-0.5 h-4 w-4 shrink-0 text-lagoon" />
                          <span>{item}</span>
                        </li>
                      ))}
                    </ul>
                    <p className="mt-5 text-xs leading-relaxed text-muted">{step.footnote}</p>
                  </div>
                )}

                {step.kind === 'topAtouts' && (
                  <div>
                    <fieldset>
                      <legend className="sr-only">{step.title}</legend>
                      <div className="space-y-2.5 pb-2">
                        {step.options.map((option) => {
                          const checked = answers.topAtouts.includes(option.value);
                          return (
                            <label
                              key={option.value}
                              className={`flex cursor-pointer items-start gap-3 rounded-xl border p-3.5 transition-all focus-within:ring-2 focus-within:ring-laterite/30 ${
                                checked
                                  ? 'border-laterite bg-laterite/5'
                                  : 'border-line bg-white hover:border-ink/20'
                              }`}
                            >
                              <input
                                type="checkbox"
                                name="topAtouts"
                                value={option.value}
                                checked={checked}
                                onChange={() => toggleTopAtouts(option.value)}
                                className="sr-only"
                              />
                              <span
                                className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded border ${
                                  checked
                                    ? 'border-laterite bg-laterite text-white'
                                    : 'border-line bg-white'
                                }`}
                                aria-hidden="true"
                              >
                                {checked && <Check className="h-3 w-3" />}
                              </span>
                              <span className="block text-sm font-medium text-ink">
                                {option.label}
                              </span>
                            </label>
                          );
                        })}
                      </div>
                      <p className="text-[11px] text-muted">
                        {answers.topAtouts.length} / 3 sélectionnés
                      </p>
                    </fieldset>
                  </div>
                )}

                {step.kind === 'remainingBlockers' && (
                  <div>
                    <label htmlFor="remaining-blockers" className="sr-only">
                      {step.title}
                    </label>
                    <textarea
                      id="remaining-blockers"
                      value={answers.remainingBlockers}
                      onChange={(event) => update('remainingBlockers', event.target.value)}
                      maxLength={step.maxLength}
                      rows={5}
                      placeholder={step.placeholder}
                      className="w-full rounded-xl border border-line bg-white p-4 text-sm text-ink placeholder:text-muted/60 focus:border-laterite focus:outline-none focus:ring-2 focus:ring-laterite/20"
                    />
                    <div className="mt-1 text-right text-[11px] text-muted">
                      {answers.remainingBlockers.length} / {step.maxLength}
                    </div>
                  </div>
                )}

                {step.kind === 'budget' && (
                  <div>
                    <div className="mb-4 inline-flex rounded-xl border border-line bg-white p-1">
                      {(['XOF', 'EUR'] as const).map((currency) => (
                        <button
                          key={currency}
                          onClick={() => update('budgetCurrency', currency)}
                          className={`rounded-lg px-4 py-2 text-xs font-semibold transition-all ${
                            answers.budgetCurrency === currency
                              ? 'bg-laterite text-white'
                              : 'text-muted hover:text-ink'
                          }`}
                        >
                          {currency === 'XOF' ? 'FCFA' : '€'}
                        </button>
                      ))}
                    </div>
                    <fieldset>
                      <legend className="sr-only">{step.title}</legend>
                      <div className="space-y-2.5 pb-2">
                        {BUDGET_OPTIONS.map((option) => {
                          const checked = answers.budget === option.value;
                          return (
                            <label
                              key={option.value}
                              className={`flex cursor-pointer items-center gap-3 rounded-xl border p-3.5 transition-all focus-within:ring-2 focus-within:ring-laterite/30 ${
                                checked
                                  ? 'border-laterite bg-laterite/5'
                                  : 'border-line bg-white hover:border-ink/20'
                              }`}
                            >
                              <input
                                type="radio"
                                name="budget"
                                value={option.value}
                                checked={checked}
                                onChange={() => update('budget', option.value)}
                                className="sr-only"
                              />
                              <span
                                className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border ${
                                  checked
                                    ? 'border-laterite bg-laterite text-white'
                                    : 'border-line bg-white'
                                }`}
                                aria-hidden="true"
                              >
                                {checked && <Check className="h-3 w-3" />}
                              </span>
                              <span className="text-sm font-medium text-ink">
                                {answers.budgetCurrency === 'XOF' ? option.xof : option.eur}
                              </span>
                            </label>
                          );
                        })}
                      </div>
                    </fieldset>
                  </div>
                )}

                {optionalKey && (
                  <div className="space-y-2 border-t border-line pt-4">
                    <label htmlFor={optionalKey} className="block text-sm font-medium text-ink">
                      {OPTIONAL_QUESTIONS[optionalKey].title} <span className="text-muted">(facultatif)</span>
                    </label>
                    <select
                      id={optionalKey}
                      value={answers[optionalKey]}
                      onChange={(event) => update(optionalKey, event.target.value)}
                      className="w-full rounded-xl border border-line bg-white px-3 py-3 text-sm text-ink focus:border-laterite focus:outline-none"
                    >
                      <option value="">Choisir une réponse</option>
                      {OPTIONAL_QUESTIONS[optionalKey].options.map(({ value, label }) => (
                        <option key={value} value={value}>{label}</option>
                      ))}
                    </select>
                    {optionalKey === 'financingMode' && (
                      <p className="text-xs text-muted">
                        Ces réponses ne constituent ni un engagement d&apos;achat ni une offre de financement.
                      </p>
                    )}
                  </div>
                )}

                {step.kind === 'contact' && (
                  <div className="space-y-5">
                    <div className="grid gap-4 sm:grid-cols-2">
                      <div>
                        <label htmlFor="contact-email" className="mb-1.5 block text-xs font-medium text-ink">
                          E-mail (facultatif)
                        </label>
                        <input
                          id="contact-email"
                          type="email"
                          autoComplete="email"
                          value={answers.contactEmail}
                          onChange={(event) => update('contactEmail', event.target.value)}
                          placeholder="vous@exemple.com"
                          className="w-full rounded-xl border border-line bg-white p-3 text-sm text-ink placeholder:text-muted/60 focus:border-laterite focus:outline-none focus:ring-2 focus:ring-laterite/20"
                        />
                      </div>
                      <div>
                        <label htmlFor="contact-whatsapp" className="mb-1.5 block text-xs font-medium text-ink">
                          WhatsApp (facultatif)
                        </label>
                        <input
                          id="contact-whatsapp"
                          type="tel"
                          autoComplete="tel"
                          value={answers.contactWhatsapp}
                          onChange={(event) => update('contactWhatsapp', event.target.value)}
                          placeholder="+228 90 12 34 56"
                          className="w-full rounded-xl border border-line bg-white p-3 text-sm text-ink placeholder:text-muted/60 focus:border-laterite focus:outline-none focus:ring-2 focus:ring-laterite/20"
                        />
                      </div>
                    </div>

                    <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-line bg-cream p-4">
                      <input
                        type="checkbox"
                        checked={answers.consent}
                        onChange={(event) => update('consent', event.target.checked)}
                        className="mt-0.5 h-4 w-4 shrink-0 accent-[#B5502E]"
                      />
                      <span className="text-xs leading-relaxed text-muted">
                        J&apos;accepte que mon e-mail ou mon numéro WhatsApp soit
                        conservé pour être informé(e) du lancement du projet. Je
                        peux demander leur suppression à tout moment.{' '}
                        <a href="/confidentialite" className="underline underline-offset-2 hover:text-ink">
                          Politique de confidentialité
                        </a>
                      </span>
                    </label>

                    <p className="flex items-start gap-2 text-xs text-muted">
                      <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-lagoon" />
                      Vous pouvez envoyer vos réponses sans cocher cette case.
                      Vos coordonnées sont enregistrées uniquement si vous donnez votre accord.
                    </p>
                  </div>
                )}
              </div>

              {error && (
                <p role="alert" className="mt-4 rounded-lg border border-laterite/20 bg-laterite/5 px-3 py-2 text-xs text-laterite">
                  {error}
                </p>
              )}

              {submitError && (
                <p role="alert" className="mt-4 rounded-lg border border-laterite/20 bg-laterite/5 px-3 py-2 text-xs text-laterite">
                  L&apos;envoi a échoué. Vos réponses sont conservées : réessayez
                  dans un instant.
                </p>
              )}

              {(optionalKey || stepHasOptionalField(step)) && (
                <p className="mt-4 text-center text-[11px] text-muted">
                  Les champs marqués comme facultatifs peuvent rester vides.
                </p>
              )}

              <div
                className={`sticky bottom-0 z-10 -mx-5 -mb-5 mt-6 flex items-center gap-2.5 border-t border-line bg-white/95 px-4 py-2.5 backdrop-blur sm:static sm:mx-0 sm:mb-0 sm:gap-3 sm:border-0 sm:bg-transparent sm:px-0 sm:py-0 ${
                  stepIndex === 0 ? 'sm:justify-end' : 'sm:justify-between'
                }`}
                style={{ paddingBottom: 'calc(env(safe-area-inset-bottom, 0px) + 0.625rem)' }}
              >
                <div
                  className="pointer-events-none absolute inset-x-0 -top-6 h-6 bg-gradient-to-t from-white to-transparent sm:hidden"
                  aria-hidden="true"
                />
                {canGoBack && (
                  <button
                    onClick={goBack}
                    className="btn-outline flex-1 !px-3 !py-2.5 !text-xs sm:flex-none sm:!px-5 sm:!py-3"
                    disabled={submitting}
                  >
                    <ArrowLeft className="h-4 w-4" /> Retour
                  </button>
                )}
                <button
                  onClick={goNext}
                  disabled={submitting}
                  className="btn-primary flex-1 !px-3 !py-2.5 !text-xs disabled:cursor-not-allowed disabled:opacity-60 sm:flex-none sm:!px-5 sm:!py-3"
                >
                  {submitting ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" /> Envoi…
                    </>
                  ) : stepIndex === TOTAL_QUESTIONS - 1 ? (
                    <>
                      <span className="sm:hidden">Envoyer</span>
                      <span className="hidden sm:inline">Envoyer mes réponses</span>
                      <ArrowRight className="h-4 w-4" />
                    </>
                  ) : (
                    <>
                      Suivant <ArrowRight className="h-4 w-4" />
                    </>
                  )}
                </button>
              </div>

            </div>

            <p className="mt-4 text-center text-[11px] text-muted">
              Vos réponses ne sont jamais vendues.
            </p>
          </section>
        )}

        {phase === 'done' && (
          <section className="card p-8 text-center sm:p-12">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-lagoon/10 text-lagoon">
              <CheckCircle2 className="h-8 w-8" />
            </div>
            <h1 className="mt-5 font-serif text-3xl font-semibold text-ink">
              Merci !
            </h1>
            <p className="mt-3 text-base text-muted">
              Les inscrits seront prévenus en priorité.
            </p>
            <div className="mt-8 flex flex-col justify-center gap-3 sm:flex-row">
              <a href="/catalogue" className="btn-primary">
                Voir le catalogue 3D
              </a>
              <Link prefetch={false} href="/" className="btn-outline">
                Retour à l&apos;accueil
              </Link>
            </div>
          </section>
        )}
      </div>
    </main>
  );
}
