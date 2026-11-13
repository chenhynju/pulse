/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  async rewrites() { return [{source:'/api/v1/:path*',destination:`${process.env.API_INTERNAL_URL || 'http://127.0.0.1:3001'}/api/v1/:path*`}]; },
  // Docker 部署用：产物自带 node_modules 裁剪，next start 免装依赖
  output: process.platform === 'win32' ? undefined : 'standalone',
};
module.exports = nextConfig;
