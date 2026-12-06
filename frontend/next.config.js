const path = require('path')

/** @type {import('next').NextConfig} */
const nextConfig = {
  // Produces a minimal, self-contained Node server for Electron packaging.
  output: 'standalone',
  experimental: {
    // This repo is an npm workspace, so dependencies are hoisted to the
    // monorepo root node_modules. Next must trace from the workspace root,
    // otherwise the standalone output omits node_modules and the packaged
    // Electron app fails with "Cannot find module 'next'".
    outputFileTracingRoot: path.join(__dirname, '..'),
  },
  images: {
    remotePatterns: [
      { protocol: 'https', hostname: '**' },
      { protocol: 'http', hostname: '127.0.0.1' },
      { protocol: 'http', hostname: 'localhost' },
    ],
  },
  // Allow the local backend to serve uploaded images via /uploads/*
  async rewrites() {
    const apiBase = process.env.NEXT_PUBLIC_API_URL?.replace('/api', '') || 'http://127.0.0.1:3001'
    return [
      {
        source: '/uploads/:path*',
        destination: `${apiBase}/uploads/:path*`,
      },
    ]
  },
}

module.exports = nextConfig
