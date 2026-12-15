// Renders the app icon to public/*.png. Run: node scripts/icons.mjs
import { ImageResponse } from 'next/og.js';
import { writeFileSync } from 'node:fs';
import { createElement as h } from 'react';

const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
<rect width="512" height="512" fill="#F4F6F7"/>
<path d="M0 512 L150 290 L215 360 L330 170 L512 440 L512 512Z" fill="#23292E"/>
<path d="M330 170 L294 230 L312 220 L330 238 L350 222 L370 230Z" fill="#F4F6F7"/>
<g transform="translate(229 52) scale(4.6)">
<circle cx="22" cy="16" r="10" fill="#E8B48F"/><path d="M12 15 A10 10 0 0 1 32 15 Z" fill="#F2622E"/><circle cx="22" cy="4.5" r="3" fill="#23292E"/>
<ellipse cx="18.5" cy="18.6" rx="1.4" ry="1.6" fill="#23292E"/><ellipse cx="25.5" cy="18.6" rx="1.4" ry="1.6" fill="#23292E"/>
<path d="M18.5 21.5 Q22 24.5 25.5 21.5" stroke="#23292E" stroke-width="1.4" fill="none" stroke-linecap="round"/></g></svg>`;
const src = 'data:image/svg+xml;base64,' + Buffer.from(svg).toString('base64');

for (const [name, size] of [['icon-192.png', 192], ['icon-512.png', 512], ['apple-touch-icon.png', 180], ['../ios/App/App/Assets.xcassets/AppIcon.appiconset/AppIcon-512@2x.png', 1024]]) {
  const img = new ImageResponse(h('img', { src, width: size, height: size }), { width: size, height: size });
  writeFileSync('public/' + name, Buffer.from(await img.arrayBuffer()));
  console.log('wrote', name);
}

// iOS launch screen: the icon centred on snow.
const splash = new ImageResponse(
  h('div', { style: { width: '100%', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#F4F6F7' } },
    h('img', { src, width: 560, height: 560, style: { borderRadius: 120 } })),
  { width: 2732, height: 2732 });
const buf = Buffer.from(await splash.arrayBuffer());
for (const n of ['splash-2732x2732.png', 'splash-2732x2732-1.png', 'splash-2732x2732-2.png']) writeFileSync('ios/App/App/Assets.xcassets/Splash.imageset/' + n, buf);
console.log('wrote splash');
