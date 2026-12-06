import type { MetadataRoute } from 'next';
import { getSiteUrl } from '@/lib/siteUrl';
import communitySeeds from '@/data/community_seeds.json';

export const dynamic = 'force-static';

export default function sitemap(): MetadataRoute.Sitemap {
  const siteUrl = getSiteUrl();
  const lastModified = new Date();

  // Generates absolute URLs if siteUrl is resolved, or relative paths if pending configuration
  const baseUrl = siteUrl || '';

  const seedDetailEntries: MetadataRoute.Sitemap = communitySeeds.flatMap((item) => [
    {
      url: `${baseUrl}/ar/seeds/${item.id}`,
      lastModified,
      changeFrequency: 'monthly' as const,
      priority: 0.7,
      alternates: {
        languages: {
          ar: `${baseUrl}/ar/seeds/${item.id}`,
          en: `${baseUrl}/en/seeds/${item.id}`,
        },
      },
    },
    {
      url: `${baseUrl}/en/seeds/${item.id}`,
      lastModified,
      changeFrequency: 'monthly' as const,
      priority: 0.7,
      alternates: {
        languages: {
          ar: `${baseUrl}/ar/seeds/${item.id}`,
          en: `${baseUrl}/en/seeds/${item.id}`,
        },
      },
    },
  ]);

  return [
    {
      url: `${baseUrl}/ar`,
      lastModified,
      changeFrequency: 'daily',
      priority: 1.0,
      alternates: {
        languages: {
          ar: `${baseUrl}/ar`,
          en: `${baseUrl}/en`,
        },
      },
    },
    {
      url: `${baseUrl}/en`,
      lastModified,
      changeFrequency: 'daily',
      priority: 1.0,
      alternates: {
        languages: {
          ar: `${baseUrl}/ar`,
          en: `${baseUrl}/en`,
        },
      },
    },
    {
      url: `${baseUrl}/ar/seeds`,
      lastModified,
      changeFrequency: 'weekly',
      priority: 0.9,
      alternates: {
        languages: {
          ar: `${baseUrl}/ar/seeds`,
          en: `${baseUrl}/en/seeds`,
        },
      },
    },
    {
      url: `${baseUrl}/en/seeds`,
      lastModified,
      changeFrequency: 'weekly',
      priority: 0.9,
      alternates: {
        languages: {
          ar: `${baseUrl}/ar/seeds`,
          en: `${baseUrl}/en/seeds`,
        },
      },
    },
    {
      url: `${baseUrl}/ar/documentation`,
      lastModified,
      changeFrequency: 'weekly',
      priority: 0.8,
      alternates: {
        languages: {
          ar: `${baseUrl}/ar/documentation`,
          en: `${baseUrl}/en/documentation`,
        },
      },
    },
    {
      url: `${baseUrl}/en/documentation`,
      lastModified,
      changeFrequency: 'weekly',
      priority: 0.8,
      alternates: {
        languages: {
          ar: `${baseUrl}/ar/documentation`,
          en: `${baseUrl}/en/documentation`,
        },
      },
    },
    ...seedDetailEntries,
  ];
}
