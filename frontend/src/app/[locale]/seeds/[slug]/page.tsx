import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Compass, MapPin, ArrowLeft, ArrowRight, Sparkles } from 'lucide-react';
import Header from '@/components/Header';
import Footer from '@/components/Footer';
import communitySeeds from '@/data/community_seeds.json';

export function generateStaticParams() {
  const params: { locale: string; slug: string }[] = [];
  for (const locale of ['ar', 'en']) {
    for (const item of communitySeeds) {
      params.push({ locale, slug: item.id });
    }
  }
  return params;
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string; slug: string }>;
}): Promise<Metadata> {
  const { locale, slug } = await params;
  const item = communitySeeds.find((c) => c.id === slug);
  if (!item) {
    return { title: 'Seed Not Found' };
  }
  const isEn = locale === 'en';
  const title = isEn
    ? `${item.title_en} — Seed ${item.seed}`
    : `${item.title_ar} — بذرة ${item.seed}`;
  const description = isEn ? item.highlight_en : item.highlight_ar;

  return {
    title,
    description,
    alternates: {
      canonical: `/${locale}/seeds/${item.id}`,
      languages: {
        ar: `/ar/seeds/${item.id}`,
        en: `/en/seeds/${item.id}`,
      },
    },
    openGraph: { title, description },
  };
}

export default async function SeedDetailPage({
  params,
}: {
  params: Promise<{ locale: string; slug: string }>;
}) {
  const { locale, slug } = await params;
  const item = communitySeeds.find((c) => c.id === slug);
  if (!item) notFound();

  const isAr = locale !== 'en';
  const baseHref = isAr ? '/ar' : '/en';
  const BackArrow = isAr ? ArrowRight : ArrowLeft;
  const tpCommand = `/tp ${item.coordinates.x} ${item.coordinates.y} ${item.coordinates.z}`;
  const related = communitySeeds.filter((c) => c.id !== item.id).slice(0, 3);

  return (
    <div className="flex flex-col min-h-screen bg-[#D0D0D0] dark:bg-[#121316] text-[#1E1E1E] dark:text-[#E2E8F0]">
      <Header />
      <main className="flex-1 max-w-5xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6">
        <Link
          href={`${baseHref}/seeds`}
          className="inline-flex items-center gap-1.5 mc-button px-3 py-1.5 text-xs font-mc-mono font-bold text-[#1E1E1E] dark:text-[#E2E8F0]"
        >
          <BackArrow className="w-3.5 h-3.5" />
          <span>{isAr ? 'العودة إلى موسوعة البذور' : 'Back to Seed Catalog'}</span>
        </Link>

        <section className="mc-gui-panel p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-[#5E4325] text-[#FADB44] font-mc-mono text-xs font-bold">
              <Sparkles className="w-3.5 h-3.5" />
              <span>{isAr ? item.archetype_ar : item.archetype_en}</span>
            </span>
            <span className="px-2.5 py-1 bg-[#2563EB] text-white font-mc-mono text-xs font-bold">
              {item.edition_parity} · v{item.version}
            </span>
          </div>

          <h1 className="font-mc-heading text-2xl sm:text-3xl font-bold text-[#1E1E1E] dark:text-[#F1F5F9]">
            {isAr ? item.title_ar : item.title_en}
          </h1>

          <p className="text-sm sm:text-base text-[#2E2E2E] dark:text-[#CBD5E1] leading-relaxed">
            {isAr ? item.highlight_ar : item.highlight_en}
          </p>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 font-mc-mono">
            <div className="mc-slot p-3 text-white">
              <div className="text-[10px] text-[#CBD5E1] uppercase">Seed Number</div>
              <div className="text-sm font-bold text-[#FADB44] mt-0.5 select-all" dir="ltr">
                {item.seed}
              </div>
            </div>
            <div className="mc-slot p-3 text-white">
              <div className="text-[10px] text-[#CBD5E1] uppercase">Teleport Command</div>
              <div className="text-sm font-bold text-[#34D399] mt-0.5 select-all" dir="ltr">
                {tpCommand}
              </div>
            </div>
            <div className="mc-slot p-3 text-white">
              <div className="text-[10px] text-[#CBD5E1] uppercase">
                {isAr ? 'التقييمات' : 'Engine Scores'}
              </div>
              <div className="text-sm font-bold mt-0.5">
                {isAr
                  ? `الجمال ${item.scenic_score}% · البناء ${item.building_score}%`
                  : `Scenic ${item.scenic_score}% · Build ${item.building_score}%`}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {item.tags.map((tg) => (
              <span
                key={tg}
                className="px-2 py-0.5 bg-[#B8B8B8] dark:bg-[#181B22] border border-[#7B7B7B] text-[11px] font-mc-mono font-bold text-[#222222] dark:text-[#CBD5E1]"
                dir="ltr"
              >
                #{tg}
              </span>
            ))}
          </div>

          <div className="pt-2">
            <Link
              href={`${baseHref}?seed=${encodeURIComponent(item.seed)}&version=1.21.4`}
              className="mc-btn-green inline-flex items-center gap-2 px-5 py-3 text-sm font-mc-heading font-bold uppercase"
            >
              <Compass className="w-4 h-4" />
              <span>
                {isAr
                  ? 'افتح هذه البذرة على الخريطة التفاعلية وحللها الآن'
                  : 'Open on Live Biome Map & Analyze Seed'}
              </span>
            </Link>
          </div>
        </section>

        <section className="space-y-3">
          <h2 className="font-mc-heading text-lg font-bold text-[#1E1E1E] dark:text-[#F1F5F9]">
            {isAr ? 'بذور مميزة أخرى قد تعجبك' : 'More Curated Seeds'}
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            {related.map((rel) => (
              <Link
                key={rel.id}
                href={`${baseHref}/seeds/${rel.id}`}
                className="mc-stone-card p-4 flex flex-col justify-between gap-2 hover:border-[#5B8731] transition-colors"
              >
                <div className="font-mc-heading text-sm font-bold text-[#1E1E1E] dark:text-[#F1F5F9]">
                  {isAr ? rel.title_ar : rel.title_en}
                </div>
                <div className="font-mc-mono text-xs text-[#2E4B14] dark:text-[#89BD44] font-bold flex items-center gap-1" dir="ltr">
                  <MapPin className="w-3 h-3" />
                  <span>{rel.seed}</span>
                </div>
              </Link>
            ))}
          </div>
        </section>
      </main>
      <Footer />
    </div>
  );
}
