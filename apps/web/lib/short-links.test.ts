import { afterEach, describe, expect, it, vi } from 'vitest';
import nextConfig from '../next.config.js';
import { readSourceCookie, writeSourceCookie } from './survey/source';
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
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it.each(EXPECTED_SHORT_LINKS)(
    '$source répond en 307 vers $destination et conserve la source',
    async ({ source, destination, expectedSourceParam }) => {
      if (!nextConfig.redirects) throw new Error('Configuration des redirections absente');
      const redirects = await nextConfig.redirects();
      const redirect = redirects.find((route) => route.source === source);
      if (!redirect) throw new Error(`Redirection absente pour ${source}`);

      expect(redirect.destination).toBe(destination);
      expect(redirect.permanent).toBe(false);
      expect(getRedirectStatus(redirect)).toBe(307);

      const url = new URL(redirect.destination, 'http://localhost');
      vi.stubGlobal('window', { location: url });
      vi.stubGlobal('document', { cookie: '' });

      writeSourceCookie(url.searchParams.get('src'));
      expect(readSourceCookie()).toBe(expectedSourceParam);
    },
  );
});
