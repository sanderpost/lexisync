import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  transpilePackages: ['lexisync', 'lexisync-react'],
  experimental: {
    serverActions: {
      bodySizeLimit: '4mb',
    },
  },
};

export default nextConfig;