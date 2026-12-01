import type { CatalogUnit, TypologyGroup, TypologyUnit, UnitMedia } from '../api';

export interface UnitCard {
  type: string;
  id: string;
  name: string;
  blockName: string;
  floor: number;
  surface: number;
  priceXOF: number;
  priceFormatted: string;
  availableUnitsCount: number;
  totalUnitsCount: number;
  isSoldOut: boolean;
  statusBadge: string | null;
  media: UnitMedia[];
}

export const TYPE_LABELS: Record<string, string> = {
  STUDIO: 'Studio',
  T2: 'Appartement T2',
  T3: 'Appartement T3',
  T4: 'Appartement T4',
  T5: 'Appartement T5',
  COMMERCE: 'Local Commercial',
};

export interface TypeFilter {
  key: string;
  label: string;
}

/**
 * Filtres de typologie affichés au-dessus de la grille.
 *
 * Source unique : les cartes réellement chargées. Une typologie sans aucun
 * lot (ex. COMMERCE tant qu'aucun local n'existe) n'a donc jamais de filtre.
 */
export function buildTypeFilters(cards: Pick<UnitCard, 'type'>[]): TypeFilter[] {
  const types = Array.from(new Set(cards.map((card) => card.type)));
  return [
    { key: 'ALL', label: 'Tous' },
    ...types.map((type) => ({ key: type, label: TYPE_LABELS[type] ?? type })),
  ];
}

/**
 * Point de passage unique pour convertir un montant (Decimal Prisma) reçu en
 * string depuis l'API. Échoue bruyamment sur un format inattendu plutôt que de
 * propager un NaN silencieux.
 */
export function toNumber(value: string): number {
  if (value.trim() === '') {
    throw new RangeError(`Montant invalide reçu de l'API : "${value}"`);
  }
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) {
    throw new RangeError(`Montant invalide reçu de l'API : "${value}"`);
  }
  return parsed;
}

export function formatXOF(value: number): string {
  return `${new Intl.NumberFormat('fr-FR').format(value)} FCFA`;
}

/**
 * Unité représentative d'une typologie : la moins chère disponible, sinon
 * la première de la liste (typologie épuisée) — elle reste interrogeable.
 */
export function selectRepresentativeUnit(units: TypologyUnit[]): TypologyUnit | null {
  if (units.length === 0) return null;
  return units.find((u) => u.status === 'DISPONIBLE') ?? units[0];
}

/**
 * Vignette de la carte, par ordre de confiance : PHOTO_REELLE (photo réelle
 * post-livraison) > RENDU_3D (vue d'artiste) > premier autre non-PLAN.
 * Une PHOTO_REELLE désactive donc le badge "Vue d'artiste" même si un rendu
 * traîne encore dans la galerie.
 */
export function thumbnailMedia(media: UnitMedia[], unavailableUrls: readonly string[] = []): UnitMedia | null {
  const available = media.filter((item) => item.url && !unavailableUrls.includes(item.url));
  return (
    available.find((item) => item.type === 'PHOTO_REELLE') ??
    available.find((item) => item.type === 'RENDU_3D') ??
    available.find((item) => item.type !== 'PLAN') ??
    null
  );
}

export function mapTypologyToCard(group: TypologyGroup, unit: CatalogUnit): UnitCard {
  const priceXOF = toNumber(unit.price);
  const isSoldOut = group.availableUnits === 0;
  return {
    type: group.type,
    id: unit.id,
    name: TYPE_LABELS[group.type] ?? group.type,
    blockName: unit.block.name,
    floor: unit.floor,
    surface: unit.surface,
    priceXOF,
    priceFormatted: formatXOF(priceXOF),
    availableUnitsCount: group.availableUnits,
    totalUnitsCount: group.totalUnits,
    isSoldOut,
    statusBadge: isSoldOut ? 'Complet' : null,
    media: unit.media,
  };
}

export function buildCards(groups: TypologyGroup[], units: CatalogUnit[]): UnitCard[] {
  return groups.flatMap((group) => {
    const representative = selectRepresentativeUnit(group.units);
    if (!representative) return [];
    const unit = units.find((u) => u.id === representative.id);
    if (!unit) return [];
    return [mapTypologyToCard(group, unit)];
  });
}
