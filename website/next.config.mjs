import { createMDX } from 'fumadocs-mdx/next';

/** @type {import('next').NextConfig} */
const config = {
  output: 'export',
  reactStrictMode: true,
  images: { unoptimized: true },
  // this folder has its own lockfile inside the repository of the protocol
  turbopack: { root: import.meta.dirname },
};

export default createMDX()(config);
