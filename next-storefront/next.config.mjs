/** @type {import('next').NextConfig} */
const nextConfig = {
  outputFileTracingIncludes: {
    "/robots.txt": ["./build/product-sitemap.json"],
    "/product-sitemaps/sitemap/*": ["./build/product-sitemap.json"],
  },
  async rewrites() {
    return process.env.CMSSY_PRODUCT_SITEMAP === "build"
      ? [
          {
            source: "/sitemap-products-:id(\\d+).xml",
            destination: "/product-sitemaps/sitemap/:id.xml",
          },
        ]
      : [];
  },
  images: {
    loader: "custom",
    loaderFile: "./lib/image-loader.ts",
    deviceSizes: [640, 800, 1080, 1440, 1920],
  },
};

export default nextConfig;
