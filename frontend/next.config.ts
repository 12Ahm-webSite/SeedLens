import type { NextConfig } from "next";

const isStaticExport = process.env.STATIC_EXPORT === '1';

const nextConfig: NextConfig = {
  ...(isStaticExport
    ? {
        output: 'export' as const,
        trailingSlash: true,
      }
    : {}),
  images: {
    unoptimized: true,
    dangerouslyAllowSVG: false,
  },
  ...(!isStaticExport
    ? {
        async headers() {
          return [
            {
              source: "/my-admin/:path*",
              headers: [
                {
                  key: "X-Robots-Tag",
                  value: "noindex, nofollow, noarchive",
                },
              ],
            },
            {
              source: "/api/:path*",
              headers: [
                {
                  key: "X-Robots-Tag",
                  value: "noindex, nofollow, noarchive",
                },
              ],
            },
          ];
        },
      }
    : {}),
};

export default nextConfig;
