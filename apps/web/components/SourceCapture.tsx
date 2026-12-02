'use client';

import { usePathname } from 'next/navigation';
import { useEffect } from 'react';
import { getStudyVisit, trackStudyVisit } from '../lib/survey/funnel';
import { readSourceCookie, writeSourceCookie } from '../lib/survey/source';

const STUDY_PATHS = new Set(['/', '/catalogue', '/artisans', '/confidentialite', '/avis']);

/**
 * Capte `?src=` (QR code, flyer, affiche…) dès l'arrivée et le conserve en
 * cookie 90 jours. Monté une seule fois dans le layout racine.
 */
export default function SourceCapture() {
  const pathname = usePathname();
  useEffect(() => {
    const source = new URLSearchParams(window.location.search).get('src');
    const attribution = source ? writeSourceCookie(source) : readSourceCookie();
    if (!STUDY_PATHS.has(pathname)) return;
    const visit = getStudyVisit();
    if (visit) trackStudyVisit(visit, pathname === '/avis' ? 'OPEN' : 'VISIT', attribution);
  }, [pathname]);

  return null;
}
