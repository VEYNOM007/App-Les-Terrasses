import { describe, expect, it } from 'vitest';
import nextConfig from '../next.config.js';
import { sanitizeSource } from './survey/validation';
import { getRedirectStatus } from 'next/dist/lib/redirect-status';

interface ExpectedRedirect {
  source: string;
  destination: string;
  expectedSourceParam: string;
}

const EXPECTED_SHORT_LINKS: ExpectedRedirect[] = [
  {
    source: '/i/instagram',
    destination: '/avis?src=instagram-bio',
    expectedSourceParam: 'instagram-bio',
  },
  {
    source: '/i/whatsapp',
    destination: '/avis?src=whatsapp',
    expectedSourceParam: 'whatsapp',
  },
  {
    source: '/i/facebook',
    destination: '/avis?src=facebook-groupe',
    expectedSourceParam: 'facebook-groupe',
  },
  {
    source: '/i/tiktok',
    destination: '/avis?src=tiktok',
    expectedSourceParam: 'tiktok',
  },
  {
    source: '/i/youtube',
    destination: '/avis?src=youtube',
    expectedSourceParam: 'youtube',
  },
];

describe('Next.js Short Links Redirects (/i/*)', () => {
  it('définit une méthode redirects() asynchrone dans next.config.js', async () => {
    expect(typeof nextConfig.redirects).toBe('function');
    const redirects = await nextConfig.redirects!();
    expect(Array.isArray(redirects)).toBe(true);
  });

  EXPECTED_SHORT_LINKS.forEach(({ source, destination, expectedSourceParam }) => {
    describe(`Redirection ${source}`, () => {
      it(`redirige vers ${destination} avec un code 307 temporaire (jamais permanent)`, async () => {
        const redirects = await nextConfig.redirects!();
        const found = redirects.find((r: { source: string }) => r.source === source);

        expect(found).toBeDefined();
        expect(found!.destination).toBe(destination);
        expect(found!.permanent).toBe(false);

        const statusCode = getRedirectStatus(found as any);
        expect(statusCode).toBe(307);
      });

      it(`garantit que sanitizeSource conserve la valeur exacte de ?src=${expectedSourceParam}`, () => {
        const url = new URL(destination, 'https://immo-les-terrasse.com');
        const rawSrc = url.searchParams.get('src');

        expect(rawSrc).toBe(expectedSourceParam);
        expect(sanitizeSource(rawSrc)).toBe(expectedSourceParam);
      });
    });
  });
});
