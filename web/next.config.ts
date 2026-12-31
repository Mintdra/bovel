import type { NextConfig } from 'next';

const apiInternalUrl = process.env.API_INTERNAL_URL ?? 'http://api:3001';

const nextConfig: NextConfig = {
  experimental: {
    agentFeedback: true,
    agentUpgrade: 'security',
    // Next 16 buffers rewrite/proxy request bodies at 10 MB by default; 25 MB uploads need more.
    proxyClientMaxBodySize: '30mb',
    // Full Gutenberg catalog refresh goes through the /api rewrite; default 30s is too tight.
    proxyTimeout: 180_000,
  },
  cacheComponents: true,
  partialPrefetching: true,
  async rewrites() {
    return [
      {
        source: '/api/:path*',
        destination: `${apiInternalUrl}/:path*`,
      },
    ];
  },
  turbopack: {
    rules: {
      '*.css': {
        loaders: ['@tailwindcss/turbopack'],
        as: '*.css',
      },
    },
  },
};

export default nextConfig;
