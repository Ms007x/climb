import type { NextConfig } from 'next';

// NATIVE=1 builds a static bundle for the iOS/Mac app (Capacitor). It drops the server-only
// .ts route files (push API, web manifest); the native app schedules reminders on the device instead.
const native = process.env.NATIVE === '1';

const nextConfig: NextConfig = {
  cacheComponents: !native, // export mode can't prerender partially
  partialPrefetching: !native,
  ...(native && { output: 'export', trailingSlash: true, pageExtensions: ['tsx'] }),
  // The native app's pages live at capacitor://localhost, so its calls here are cross-origin. Only that origin, and only the routes
  // the app itself calls; each still needs the user's own token, and no cookies are involved.
  ...(!native && { headers: async () => [{
    source: '/api/:route(coach|ai|meal|study)',
    headers: [
      { key: 'Access-Control-Allow-Origin', value: 'capacitor://localhost' },
      { key: 'Access-Control-Allow-Methods', value: 'POST' },
      { key: 'Access-Control-Allow-Headers', value: 'Authorization, Content-Type' },
      { key: 'Access-Control-Max-Age', value: '86400' },
    ],
  }] }),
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
