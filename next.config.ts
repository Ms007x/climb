import type { NextConfig } from 'next';

// NATIVE=1 builds a static bundle for the iOS/Mac app (Capacitor). It drops the server-only
// .ts route files (push API, web manifest); the native app schedules reminders on the device instead.
const native = process.env.NATIVE === '1';

const nextConfig: NextConfig = {
  cacheComponents: !native, // export mode can't prerender partially
  partialPrefetching: !native,
  ...(native && { output: 'export', trailingSlash: true, pageExtensions: ['tsx'] }),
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
