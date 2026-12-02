const WINDOW_MS = 30 * 60 * 1000;
const STORAGE_KEY = 'lt_study_visit';
const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

interface StudyVisit {
  id: string;
  submissionKey: string;
  expires: number;
}

const MARKETING_SOURCES = new Set([
  'instagram-bio', 'instagram-story', 'carrousel-instagram', 'facebook-groupe',
  'whatsapp', 'tiktok', 'youtube', 'ambassade', 'pub-instagram',
]);

type EarlyStep = 'VISIT' | 'OPEN' | 'START';

let memoryVisit: StudyVisit | undefined;

export function getStudyVisit(): StudyVisit | undefined {
  if (process.env.NEXT_PUBLIC_SURVEY_FUNNEL_ENABLED !== 'true' || typeof window === 'undefined') return;
  if (!window.crypto?.randomUUID) return;

  const now = Date.now();
  if (memoryVisit && memoryVisit.expires > now) return memoryVisit;

  try {
    const raw = window.sessionStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed: Partial<StudyVisit> | null = JSON.parse(raw);
      if (typeof parsed?.id === 'string' && UUID_V4.test(parsed.id)
        && typeof parsed.submissionKey === 'string' && UUID_V4.test(parsed.submissionKey)
        && typeof parsed.expires === 'number' && parsed.expires > now
        && parsed.expires <= now + WINDOW_MS) {
        memoryVisit = { id: parsed.id, submissionKey: parsed.submissionKey, expires: parsed.expires };
        return memoryVisit;
      }
    }
  } catch {
    // Le parcours fonctionne aussi quand le navigateur bloque le stockage.
  }

  memoryVisit = {
    id: window.crypto.randomUUID(),
    submissionKey: window.crypto.randomUUID(),
    expires: now + WINDOW_MS,
  };
  try {
    window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(memoryVisit));
  } catch {
    // L'identifiant reste valable pour le document courant.
  }
  return memoryVisit;
}

export function trackStudyVisit(visit: StudyVisit, step: EarlyStep, source: string | null): void {
  const attribution = source && !MARKETING_SOURCES.has(source) ? 'other' : source;
  const base = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001';
  void fetch(`${base}/v1/survey/funnel`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
    body: JSON.stringify({ visitId: visit.id, step, source: attribution }),
    keepalive: true,
  }).catch(() => undefined);
}
