'use client';

import { useEffect, useRef, useState } from 'react';
import { ArrowRight, X } from 'lucide-react';
import { fetchStudyTypologies } from '../../lib/api';
import {
  presentStudyTypologies,
  studySurfaceLabel,
  type StudyType,
  type StudyTypology,
  type StudyTypologiesResponse,
} from '../../lib/catalog/study-typologies';
import { SURVEY_PATH } from '../../lib/market-mode';

const NOTICE = 'Les surfaces, la distribution intérieure et les caractéristiques architecturales sont indicatives et seront précisées lors des études de conception.';
const CTA = 'Participez à notre étude de marché';
const MOTIFS: Record<StudyType, string> = {
  STUDIO: 'M53 7C31 7 15 23 15 42s15 32 33 32 33-14 33-31S69 16 53 16 25 28 25 42s10 23 23 23',
  T2: 'M48 52C20 52 6 36 14 22s30-12 44 2 20 34 8 44-31 6-39-6c-9-13 .5-31 16-38 17-8 36-2 41 10s-8 26-28 26',
  T3: 'M10 19c12 0 17 10 29 10s19-10 33-10h14M10 39c12 0 17 10 29 10s19-10 33-10h14M10 59c12 0 17 10 29 10s19-10 33-10h14',
  T4: 'M11 70C11 37 26 9 48 9s37 28 37 61M21 70c0-27 11-49 27-49s27 22 27 49M31 70c0-18 7-36 17-36s17 18 17 36M41 70c0-10 2-20 7-20s7 10 7 20',
  T5: 'M20 68C32 55 38 38 38 14M34 70c10-15 17-40 16-61M48 71c13-19 20-40 18-61M62 71c12-17 17-35 16-53M74 72c8-12 12-24 13-38',
};

function Motif({ type, className }: { type: StudyType; className: string }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 96 80" className={className} fill="none"
      stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      <path d={MOTIFS[type]} />
    </svg>
  );
}

export default function StudyTypologies({ preview = false }: { preview?: boolean }) {
  const [data, setData] = useState<StudyTypologiesResponse | null>(null);
  const [filter, setFilter] = useState<StudyType | 'ALL'>('ALL');
  const [selectedType, setSelectedType] = useState<StudyType | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    let ignore = false;
    fetchStudyTypologies()
      .then((response) => {
        if (!ignore) setData(response);
      })
      .catch(() => {
        if (!ignore) setData({ typologies: [], status: 'unavailable' });
      });
    return () => { ignore = true; };
  }, []);

  useEffect(() => {
    if (selectedType && dialog.current && !dialog.current.open) dialog.current.showModal();
  }, [selectedType]);

  const typologies = presentStudyTypologies(data ?? undefined);
  const selected: StudyTypology | undefined = typologies.find((item) => item.type === selectedType);
  const ItemHeading = preview ? 'h3' : 'h2';
  const visible = filter === 'ALL' ? typologies : typologies.filter((item) => item.type === filter);
  const issueText = data?.status === 'unavailable' ? 'Les données de surface sont momentanément indisponibles.' : '';

  return (
    <section id={preview ? 'catalogue' : 'grille-biens'} aria-labelledby="study-typologies-title"
      className="scroll-mt-24 bg-cream">
      <div className={preview ? 'mx-auto max-w-7xl px-4 py-16 sm:px-6 sm:py-24 lg:px-8' : 'mx-auto max-w-7xl px-4 pb-14 pt-10 sm:px-6 sm:pb-20 sm:pt-14 lg:px-8'}>
        {preview ? (
          <div className="flex flex-col justify-between gap-5 sm:flex-row sm:items-end">
            <div className="max-w-2xl">
              <p className="eyebrow text-laterite-dark">Les typologies</p>
              <h2 id="study-typologies-title" className="mt-3 font-serif text-3xl font-semibold leading-tight text-ink sm:text-4xl">
                Des typologies du Studio au T5
              </h2>
              <p className="mt-3 text-base leading-relaxed text-muted">
                Les surfaces sont indicatives. Vos réponses aideront à préciser les typologies envisagées.
              </p>
            </div>
            <a href="/catalogue" className="btn-outline self-start sm:shrink-0 sm:self-auto">
              Découvrir les typologies <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </a>
          </div>
        ) : (
          <div className="grid items-end gap-6 border-b border-line pb-7 lg:grid-cols-[1.55fr_1fr] lg:gap-16">
            <div>
              <h1 id="study-typologies-title" className="max-w-3xl text-balance font-serif text-[2.4rem] font-semibold leading-[1.07] tracking-tight text-ink sm:text-5xl lg:text-[3.55rem]">
                Imaginons ensemble votre futur lieu de vie.
              </h1>
              <p className="mt-4 max-w-xl text-base leading-relaxed text-muted">
                Découvrez les typologies actuellement à l’étude. Votre avis contribuera à définir les futurs logements des Terrasses.
              </p>
              <a href={SURVEY_PATH} className="btn-primary mt-5">
                {CTA} <ArrowRight className="h-4 w-4 shrink-0" aria-hidden="true" />
              </a>
            </div>
            <p className="max-w-md rounded-xl border-l-2 border-laterite bg-cream-dim px-4 py-3.5 text-sm leading-relaxed text-ink sm:px-5">
              {NOTICE}
            </p>
          </div>
        )}

        {!preview && (
          <div role="group" aria-label="Filtrer les typologies" className="mt-5 flex flex-wrap gap-2">
            <button type="button" aria-pressed={filter === 'ALL'} onClick={() => setFilter('ALL')}
              className="rounded-full border border-line bg-white px-4 py-2 text-sm font-medium text-ink hover:border-ink/40 aria-pressed:border-ink aria-pressed:bg-ink aria-pressed:text-white">
              Toutes les typologies
            </button>
            {typologies.map((item) => (
              <button key={item.type} type="button" aria-pressed={filter === item.type} onClick={() => setFilter(item.type)}
                className="min-w-11 rounded-full border border-line bg-white px-3 py-2 text-sm font-medium text-ink hover:border-ink/40 aria-pressed:border-ink aria-pressed:bg-ink aria-pressed:text-white">
                {item.type === 'STUDIO' ? item.label : item.type}
              </button>
            ))}
          </div>
        )}

        {issueText && <p role="status" className="mt-4 text-sm text-muted">{issueText}</p>}

        <div role="group" aria-label="Typologies envisagées" className="mt-5 flex flex-wrap justify-center gap-3 sm:gap-4">
          {visible.map((item) => (
            <article key={item.type} className="card flex w-full flex-col border border-line bg-white px-5 py-4 sm:w-[calc((100%_-_1rem)/2)] sm:px-6 lg:w-[calc((100%_-_2rem)/3)]">
              <div className="flex items-center justify-between gap-4">
                <ItemHeading className="font-serif text-2xl font-semibold text-ink">{item.label}</ItemHeading>
                <Motif type={item.type} className="h-11 w-[3.25rem] shrink-0 text-laterite" />
              </div>
              <p className="mt-1 flex-1 text-sm leading-relaxed text-ink">{item.description}</p>
              <p className="mt-2 text-sm font-medium text-muted">{studySurfaceLabel(item.surface)}</p>
              {!preview && (
                <button type="button" onClick={() => setSelectedType(item.type)}
                  aria-label={`Découvrir cette typologie — ${item.label}`}
                  className="mt-3 flex w-full items-center justify-between gap-2 border-t border-line pt-3 text-left text-sm font-semibold text-laterite-dark hover:underline">
                  Découvrir cette typologie <ArrowRight className="h-4 w-4 shrink-0" aria-hidden="true" />
                </button>
              )}
            </article>
          ))}
        </div>
      </div>

      {!preview && (
        <dialog ref={dialog} onClose={() => setSelectedType(null)} aria-labelledby="study-typology-name"
          className="m-auto max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-lg overflow-auto rounded-2xl border border-line bg-cream p-0 text-ink shadow-lift backdrop:bg-ink/65">
          {selected && (
            <div className="p-5 sm:p-8">
              <button type="button" aria-label="Fermer la fiche" onClick={() => dialog.current?.close()}
                className="ml-auto flex h-10 w-10 items-center justify-center rounded-full border border-line bg-white hover:bg-cream-dim">
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
              <div className="flex items-center justify-between gap-4">
                <h2 id="study-typology-name" className="font-serif text-4xl font-semibold tracking-tight sm:text-5xl">
                  {selected.label}
                </h2>
                <Motif type={selected.type} className="h-16 w-20 shrink-0 text-laterite" />
              </div>
              <p className="mt-3 text-base leading-relaxed">{selected.description}</p>
              <p className="mt-3 font-semibold">{studySurfaceLabel(selected.surface)}</p>
              <p className="mt-5 border-t border-line pt-4 text-sm leading-relaxed text-muted">{NOTICE}</p>
              <a href={SURVEY_PATH} className="btn-primary mt-5 w-full sm:w-auto">
                {CTA} <ArrowRight className="h-4 w-4 shrink-0" aria-hidden="true" />
              </a>
            </div>
          )}
        </dialog>
      )}
    </section>
  );
}
