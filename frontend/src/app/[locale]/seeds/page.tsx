import type { Metadata } from 'next';
import Link from 'next/link';
import { Compass, Sparkles, MapPin } from 'lucide-react';
import Header from '@/components/Header';
import Footer from '@/components/Footer';
import communitySeeds from '@/data/community_seeds.json';

export function generateStaticParams() {
  return [{ locale: 'ar' }, { locale: 'en' }];
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  const isEn = locale === 'en';
  const title = isEn
    ? 'Curated Minecraft Java 1.18–1.21.4 Seeds & Glitches Catalog'
    : 'موسوعة بذور ماين كرافت المميزة والقلتشات (1.18–1.21.4)';
  const description = isEn
    ? 'Explore Cubiomes-verified Minecraft Java seeds: Cherry Calderas, Triple Village Hubs, Deep Dark Ancient Cities, Strongholds, and mathematical Worldgen Glitches.'
    : 'تصفح أفضل بذور ماين كرافت جافا الموثقة عبر Cubiomes: فوهات الكرز، تجمعات القرى، المدن القديمة، بوابات الإند، وبذور القلتشات الأسطورية مع الإحداثيات.';

  return {
    title,
    description,
    alternates: {
      canonical: `/${locale}/seeds`,
      languages: {
        ar: '/ar/seeds',
        en: '/en/seeds',
      },
    },
    openGraph: { title, description },
  };
}

export default async function SeedsCatalogPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  const isAr = locale !== 'en';
  const baseHref = isAr ? '/ar' : '/en';

  return (
    <div className="flex flex-col min-h-screen bg-[#D0D0D0] dark:bg-[#121316] text-[#1E1E1E] dark:text-[#E2E8F0]">
      <Header />
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6">
        <div className="mc-gui-panel p-6 space-y-3">
          <div className="inline-flex items-center gap-2 px-2.5 py-1 bg-[#5E4325] text-[#FADB44] font-mc-mono text-xs font-bold">
            <Sparkles className="w-3.5 h-3.5" />
            <span>
              {isAr
                ? 'موسوعة بذور SeedLens الموثقة (Java 1.18.2 – 1.21.4)'
                : 'SeedLens Curated Catalog (Java 1.18.2 – 1.21.4)'}
            </span>
          </div>
          <h1 className="font-mc-heading text-2xl sm:text-3xl font-bold text-[#1E1E1E] dark:text-[#F1F5F9]">
            {isAr
              ? 'أفضل بذور ماين كرافت الموثقة وقلتشات التوليد'
              : 'Verified Best Minecraft Seeds & Worldgen Anomalies'}
          </h1>
          <p className="text-sm text-[#333333] dark:text-[#CBD5E1] max-w-3xl leading-relaxed">
            {isAr
              ? 'كل بذرة هنا مفحوصة رياضياً عبر محرك Cubiomes مع تقييمات الجمالية والبناء والإحداثيات الدقيقة. اختر أي بذرة لاستعراض صفحتها التفصيلية أو تحليلها مباشرة على خريطة البيومات.'
              : 'Every seed listed below is verified through the Cubiomes C/WASM engine with scenic/building scores and exact coordinates. Open any seed page or launch live analysis on the biome map.'}
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {communitySeeds.map((item) => (
            <article
              key={item.id}
              className="mc-gui-panel p-5 flex flex-col justify-between gap-4"
            >
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2 font-mc-mono text-[11px]">
                  <span className="px-2 py-0.5 bg-[#5E4325] text-[#FADB44] font-bold">
                    {isAr ? item.archetype_ar : item.archetype_en}
                  </span>
                  <span className="text-[#333333] dark:text-[#CBD5E1] font-bold">
                    v{item.version}
                  </span>
                </div>

                <h2 className="font-mc-heading text-base font-bold text-[#1E1E1E] dark:text-[#F1F5F9]">
                  {isAr ? item.title_ar : item.title_en}
                </h2>

                <div
                  className="mc-slot px-2.5 py-1 text-xs font-mc-mono font-bold text-[#FADB44] truncate"
                  dir="ltr"
                >
                  Seed: {item.seed}
                </div>

                <p className="text-xs text-[#333333] dark:text-[#CBD5E1] leading-relaxed">
                  {isAr ? item.highlight_ar : item.highlight_en}
                </p>
              </div>

              <div className="space-y-3 pt-3 border-t border-[#A8A8A8] dark:border-[#2E3342]">
                <div className="flex items-center justify-between text-[11px] font-mc-mono font-bold text-[#2E4B14] dark:text-[#89BD44]">
                  <span>
                    {isAr
                      ? `الجمال ${item.scenic_score}% · البناء ${item.building_score}%`
                      : `Scenic ${item.scenic_score}% · Build ${item.building_score}%`}
                  </span>
                  <span className="inline-flex items-center gap-1" dir="ltr">
                    <MapPin className="w-3 h-3" />
                    {item.coordinates.x}, {item.coordinates.z}
                  </span>
                </div>

                <div className="flex items-center gap-2">
                  <Link
                    href={`${baseHref}/seeds/${item.id}`}
                    className="flex-1 mc-button py-2 px-3 text-center text-xs font-mc-heading font-bold text-[#1E1E1E] dark:text-[#F1F5F9]"
                  >
                    {isAr ? 'التفاصيل والإحداثيات' : 'Details & Coords'}
                  </Link>
                  <Link
                    href={`${baseHref}?seed=${encodeURIComponent(item.seed)}&version=1.21.4`}
                    className="flex-1 mc-btn-green py-2 px-3 text-center text-xs font-mc-heading font-bold inline-flex items-center justify-center gap-1.5"
                  >
                    <Compass className="w-3.5 h-3.5" />
                    <span>{isAr ? 'تحليل حي' : 'Analyze Live'}</span>
                  </Link>
                </div>
              </div>
            </article>
          ))}
        </div>
      </main>
      <Footer />
    </div>
  );
}
