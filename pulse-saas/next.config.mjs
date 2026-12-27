/** @type {import('next').NextConfig} */
const nextConfig = {
  // Keep the dynamic page description and canonical in the initial document head.
  htmlLimitedBots: /.*/,
  images: {
    remotePatterns: [{ protocol: "https", hostname: "assets.cmssy.io" }],
  },
};

export default nextConfig;
