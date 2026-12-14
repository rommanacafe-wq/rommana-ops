import type { MetadataRoute } from 'next'

// Makes "Add to Home Screen" use the Rommana logo and open full-screen on the dashboard.
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'Rommana Ops',
    short_name: 'Rommana Ops',
    description: 'Rommana Café operations',
    start_url: '/dashboard',
    display: 'standalone',
    background_color: '#610b0a',
    theme_color: '#620b0b',
    icons: [
      { src: '/icon-192.png', sizes: '192x192', type: 'image/png' },
      { src: '/icon-512.png', sizes: '512x512', type: 'image/png' },
      { src: '/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  }
}
