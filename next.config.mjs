import os from 'node:os'

/**
 * Origins allowed to load the dev server (phone over LAN / Tailscale).
 * - All IPv4 addresses of this machine are added automatically (LAN + Tailscale 100.x).
 * - Add more (MagicDNS names, other hosts) with DEV_ALLOWED_ORIGINS="host1,host2".
 *   Needed inside Docker, where the container cannot see the host's network interfaces.
 */
const localIps = Object.values(os.networkInterfaces())
  .flat()
  .filter((iface) => iface && iface.family === 'IPv4' && !iface.internal)
  .map((iface) => iface.address)

const extraOrigins = (process.env.DEV_ALLOWED_ORIGINS ?? '')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean)

/** @type {import('next').NextConfig} */
const nextConfig = {
  output: 'standalone',
  poweredByHeader: false,
  compress: true,
  experimental: {
    // Import only the icons/functions that are used (smaller client bundles, faster dev compile)
    optimizePackageImports: ['lucide-react', 'recharts', 'date-fns', 'react-day-picker'],
  },
  allowedDevOrigins: [...new Set([...localIps, ...extraOrigins, '*.ts.net', '*.local'])],
  eslint: {
    ignoreDuringBuilds: true,
  },
  typescript: {
    ignoreBuildErrors: true,
  },
  images: {
    unoptimized: true,
  },
  // Suppress React warnings in development
  reactStrictMode: false,
  // Or suppress specific warnings
  env: {
    SUPPRESS_REACT_WARNINGS: 'true',
  },
}

export default nextConfig
