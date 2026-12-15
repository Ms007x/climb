import type { MetadataRoute } from 'next';

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'Climb',
    short_name: 'Climb',
    description: 'Tasks, schedule, study, money and food. One minute of study is one metre up.',
    start_url: '/',
    display: 'standalone',
    background_color: '#141B2D',
    theme_color: '#141B2D',
    icons: [
      { src: '/icon-192.png', sizes: '192x192', type: 'image/png' },
      { src: '/icon-512.png', sizes: '512x512', type: 'image/png' },
      { src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  };
}
