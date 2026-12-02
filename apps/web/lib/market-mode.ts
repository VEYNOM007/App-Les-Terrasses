import type { CatalogUnit } from './api';

/**
 * Mode « étude de marché ».
 *
 * Le site sert à mesurer la demande avant la création de l'entité légale :
 * aucune vente, aucun paiement. Le code de vente (réservation, paiement,
 * échéancier, simulateur, VEFA) reste intégralement dans le dépôt — il est
 * seulement masqué côté interface et refusé côté API.
 *
 * Pour rouvrir la vente : passer NEXT_PUBLIC_MARKET_STUDY_MODE=false côté web
 * ET MARKET_STUDY_MODE=false côté API, puis redéployer. Aucune suppression.
 *
 * Valeur par défaut : true (le projet est à l'étude tant que le flag n'est pas
 * explicitement désactivé).
 */
export const MARKET_STUDY_MODE =
  process.env.NEXT_PUBLIC_MARKET_STUDY_MODE !== 'false';

export const MARKET_STUDY_LABEL = "Projet à l'étude";

export const MARKET_STUDY_DISCLAIMER =
  'Projet à l’étude · aucune vente en cours';

export const ARCHITECTURAL_RENDER_NOTICE = 'Vue d’artiste — Projet à l’étude';

export function isStockImage(url: string): boolean {
  return /^https?:\/\/images\.unsplash\.com\//i.test(url);
}

// Les photos de banque d’images déjà au catalogue restent des illustrations.
export function renderNotice(url: string): string {
  return isStockImage(url) ? 'Image d’illustration — Projet à l’étude' : ARCHITECTURAL_RENDER_NOTICE;
}

export function publicCatalogUnit(unit: CatalogUnit): CatalogUnit {
  if (!MARKET_STUDY_MODE) return unit;

  // Le T5 n’a plus de visuel pertinent parmi ses photos de stock.
  const media = unit.media
    .filter((item) => unit.type !== 'T5' || !isStockImage(item.url))
    .map((item) => isStockImage(item.url) ? { ...item, altText: 'Photo d’illustration' } : item);

  return {
    ...unit,
    planImage: unit.planImage && isStockImage(unit.planImage) ? null : unit.planImage,
    media,
  };
}

export const MARKET_STUDY_NOTICE =
  "Aucune vente n'est en cours. Aucun paiement n'est accepté.";

export const SURVEY_PATH = '/avis';
