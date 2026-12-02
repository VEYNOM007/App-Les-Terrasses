import { describe, expect, it } from 'vitest';
import type { CatalogUnit, TypologyGroup, TypologyUnit, UnitMedia } from '../api';
import { buildTypeFilters, mapTypologyToCard, thumbnailMedia } from './catalogue-grid';
import { publicCatalogUnit, renderNotice } from '../market-mode';

function media(type: UnitMedia['type'], sortOrder: number): UnitMedia {
  return { id: `m-${type}-${sortOrder}`, type, url: `/${type}.jpg`, altText: type, sortOrder };
}

function typologyUnit(id: string, status: TypologyUnit['status'] = 'DISPONIBLE'): TypologyUnit {
  return {
    id,
    blockName: 'Bloc A',
    blockFrontage: 'FACADE_SECONDAIRE',
    floor: 2,
    surface: 45,
    price: '29500000',
    status,
    hasRendu3D: false,
  };
}

function unit(overrides: Partial<CatalogUnit> = {}): CatalogUnit {
  return {
    id: 'unit-real-cuid',
    type: 'T2',
    surface: 45,
    floor: 2,
    price: '29500000',
    status: 'DISPONIBLE',
    currency: 'XOF',
    planImage: null,
    virtualTourUrl: null,
    marketingDescription: null,
    highlights: [],
    block: { name: 'Bloc A', frontage: 'FACADE_SECONDAIRE' },
    media: [],
    ...overrides,
  };
}

function group(type: TypologyGroup['type'], units: TypologyUnit[]): TypologyGroup {
  return {
    type,
    totalUnits: units.length,
    availableUnits: units.filter((u) => u.status === 'DISPONIBLE').length,
    minPrice: '1000',
    units,
  };
}

describe('buildTypeFilters', () => {
  it('n’expose jamais un filtre Commerce quand aucun lot commerce n’existe', () => {
    const filters = buildTypeFilters([
      { type: 'STUDIO' },
      { type: 'T2' },
      { type: 'T3' },
      { type: 'T4' },
      { type: 'T5' },
    ]);

    expect(filters.map((filter) => filter.key)).toEqual(['ALL', 'STUDIO', 'T2', 'T3', 'T4', 'T5']);
    expect(filters.some((filter) => filter.key === 'COMMERCE')).toBe(false);
  });

  it('dédoublonne les typologies et ajoute « Tous » en tête', () => {
    const filters = buildTypeFilters([{ type: 'T2' }, { type: 'T2' }, { type: 'T3' }]);

    expect(filters).toEqual([
      { key: 'ALL', label: 'Tous' },
      { key: 'T2', label: 'Appartement T2' },
      { key: 'T3', label: 'Appartement T3' },
    ]);
  });

  it('affiche le filtre Commerce dès qu’un lot commerce est chargé', () => {
    const filters = buildTypeFilters([{ type: 'T2' }, { type: 'COMMERCE' }]);

    expect(filters).toContainEqual({ key: 'COMMERCE', label: 'Local Commercial' });
  });

  it('ne retourne que « Tous » sur une grille vide', () => {
    expect(buildTypeFilters([])).toEqual([{ key: 'ALL', label: 'Tous' }]);
  });
});

describe('thumbnailMedia', () => {
  it('préfère le RENDU_3D même en dernière position de sortOrder', () => {
    const mediaList = [media('PLAN', 0), media('PHOTO', 1), media('RENDU_3D', 2)];
    expect(thumbnailMedia(mediaList)?.type).toBe('RENDU_3D');
  });

  it('retombe sur la première PHOTO quand il n’y a pas de rendu 3D', () => {
    const mediaList = [media('PLAN', 0), media('PHOTO', 1)];
    expect(thumbnailMedia(mediaList)?.type).toBe('PHOTO');
  });

  it('retourne null si seul un PLAN est présent', () => {
    expect(thumbnailMedia([media('PLAN', 0)])).toBeNull();
  });

  it('retourne null sur une liste vide', () => {
    expect(thumbnailMedia([])).toBeNull();
  });

  it('essaie le prochain visuel du même logement quand le premier échoue', () => {
    const broken = media('RENDU_3D', 0);
    const fallback = { ...media('RENDU_3D', 1), url: '/illustration-t5.jpg' };
    const plan = media('PLAN', 2);
    expect(thumbnailMedia([broken, fallback, plan], [broken.url])).toBe(fallback);
    expect(thumbnailMedia([broken, fallback, plan], [broken.url, fallback.url])).toBeNull();
  });
});

describe('publicCatalogUnit', () => {
  it('écarte les photos de stock du T5 et conserve les médias du logement', () => {
    const stock = { ...media('RENDU_3D', 0), url: 'https://images.unsplash.com/photo-exemple' };
    const plan = media('PLAN', 1);
    const original = unit({ type: 'T5', media: [stock, plan] });
    expect(publicCatalogUnit(original).media).toEqual([plan]);
    expect(original.media).toEqual([stock, plan]);
    expect(publicCatalogUnit(unit({ type: 'T2', media: [stock] })).media).toEqual([
      { ...stock, altText: 'Photo d’illustration' },
    ]);
  });
});

describe('renderNotice', () => {
  it('distingue un rendu architectural d’une photo d’illustration déjà au catalogue', () => {
    expect(renderNotice('/masterplan-les-terrasses.jpg')).toBe('Vue d’artiste — Projet à l’étude');
    expect(renderNotice('https://images.unsplash.com/photo-exemple')).toBe(
      'Image d’illustration — Projet à l’étude',
    );
  });
});

describe('mapTypologyToCard', () => {
  it('active le badge Vue d’artiste quand la miniature est un RENDU_3D', () => {
    const u = unit({
      media: [media('PHOTO', 0), media('PLAN', 1), media('RENDU_3D', 2)],
    });
    const card = mapTypologyToCard(group('T2', [typologyUnit(u.id)]), u);
    expect(thumbnailMedia(card.media)).toMatchObject({ type: 'RENDU_3D', url: '/RENDU_3D.jpg' });
  });

  it('désactive le badge quand la miniature est une PHOTO', () => {
    const u = unit({ media: [media('PHOTO', 0), media('PLAN', 1)] });
    const card = mapTypologyToCard(group('T2', [typologyUnit(u.id)]), u);
    expect(thumbnailMedia(card.media)).toMatchObject({ type: 'PHOTO', url: '/PHOTO.jpg' });
  });
});
