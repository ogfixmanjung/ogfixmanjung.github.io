import type { NextConfig } from 'next';

// Dibina sebagai fail statik dan dihoskan di GitHub Pages: https://ogfixmanjung.github.io/osms/
const nextConfig: NextConfig = {
  output: 'export',
  basePath: '/osms',
  trailingSlash: true,
  images: { unoptimized: true },
  distDir: 'out-build',
};

export default nextConfig;
