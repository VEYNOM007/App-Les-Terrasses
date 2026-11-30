/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  swcMinify: true,
  // Build autonome (apps/web/Dockerfile) : sortie .next/standalone avec un
  // serveur Node minimal — nécessaire pour l'image de production.
  output: 'standalone',
  images: {
    unoptimized: true
  },
  async redirects() {
    return [
      {
        source: '/i/instagram',
        destination: '/avis?src=instagram-bio',
        permanent: false,
      },
      {
        source: '/i/whatsapp',
        destination: '/avis?src=whatsapp',
        permanent: false,
      },
      {
        source: '/i/facebook',
        destination: '/avis?src=facebook-groupe',
        permanent: false,
      },
      {
        source: '/i/tiktok',
        destination: '/avis?src=tiktok',
        permanent: false,
      },
      {
        source: '/i/youtube',
        destination: '/avis?src=youtube',
        permanent: false,
      },
    ];
  }
};

module.exports = nextConfig;
