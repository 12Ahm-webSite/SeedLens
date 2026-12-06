'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import {
  Compass,
  ArrowRight,
  ArrowLeft,
  X,
  AlertCircle,
  Sparkles,
  Dices,
  Copy,
  Check,
} from 'lucide-react';
import {
  SUPPORTED_VERSIONS,
  formatVersionOptionLabel,
  validateAndResolveSeed,
} from '@/lib/validation';
import { useLanguage } from '@/context/LanguageContext';

interface SeedInputProps {
  onAnalyze: (seed: string, version: string) => void;
  isLoading: boolean;
  selectedVersion: string;
  onVersionChange: (version: string) => void;
  edition?: 'java' | 'bedrock';
  onEditionChange?: (edition: 'java' | 'bedrock') => void;
  initialSeed?: string;
  errorMessage?: string | null;
}

export default function SeedInput({
  onAnalyze,
  isLoading,
  selectedVersion,
  onVersionChange,
  edition = 'java',
  onEditionChange,
  initialSeed = '',
  errorMessage,
}: SeedInputProps) {
  const { t, dir, locale } = useLanguage();
  const [seed, setSeed] = useState(initialSeed);
  const [prevInitialSeed, setPrevInitialSeed] = useState(initialSeed);
  const [clientError, setClientError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [textConversionNote, setTextConversionNote] = useState<string | null>(
    null
  );


  if (initialSeed !== prevInitialSeed) {
    setPrevInitialSeed(initialSeed);
    setSeed(initialSeed);
  }

  const handleInputChange = (val: string) => {
    setSeed(val);
    if (clientError) setClientError(null);

    const trimmed = val.trim();
    if (!trimmed) {
      setTextConversionNote(null);
      return;
    }

    if (!/^-?\d+$/.test(trimmed)) {
      const res = validateAndResolveSeed(trimmed);
      if (res.valid && res.seedString) {
        setTextConversionNote(
          `${t.textSeedNotePrefix}${trimmed}${t.textSeedNoteSuffix}${res.seedString}`
        );
      } else {
        setTextConversionNote(null);
      }
    } else {
      setTextConversionNote(null);
    }
  };

  const handleRandomize = () => {
    // Generate a valid 64-bit signed integer strictly within Minecraft bounds [-2^63, 2^63 - 1]
    let randSeed: string;
    if (typeof window !== 'undefined' && window.crypto && window.crypto.getRandomValues) {
      const buf = new BigInt64Array(1);
      window.crypto.getRandomValues(buf);
      randSeed = buf[0].toString();
    } else {
      const high = BigInt(Math.floor(Math.random() * 0x7fffffff));
      const mid = BigInt(Math.floor(Math.random() * 0xffffffff));
      let val = (high << BigInt(32)) | mid;
      if (Math.random() > 0.5) val = -val;
      randSeed = val.toString();
    }
    setSeed(randSeed);
    setTextConversionNote(null);
    if (clientError) setClientError(null);
  };

  const handleCopy = () => {
    if (!seed) return;
    navigator.clipboard.writeText(seed);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  const handleSubmit = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (isLoading) return;

    const trimmed = seed.trim();
    if (!trimmed) {
      setClientError(t.errorEmptySeed);
      return;
    }

    const validation = validateAndResolveSeed(trimmed);
    if (!validation.valid) {
      if (validation.errorCode === 'OUT_OF_RANGE') {
        setClientError(t.errorOutOfRange);
      } else {
        setClientError(validation.error || t.errorInvalidSeed);
      }
      return;
    }

    setClientError(null);
    onAnalyze(trimmed, selectedVersion);
  };

  const displayError = clientError || errorMessage;
  const isOutOfRange =
    Boolean(displayError && (
      displayError === t.errorOutOfRange ||
      displayError.includes('64-bit') ||
      displayError.includes('64-بت')
    ));
  const ArrowIcon = dir === 'rtl' ? ArrowLeft : ArrowRight;

  return (
    <div className="w-full">

      {/* Crafting Cartography Table Console */}
      <form onSubmit={handleSubmit} className="w-full mc-gui-panel p-4">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-center">
          {/* Input Well: Seed Value */}
          <div className="lg:col-span-5 flex flex-col gap-1">
            <label
              htmlFor="seed-input"
              className="font-mc-heading text-[11px] text-[#333333] dark:text-[#CBD5E1] font-bold flex items-center justify-between gap-2"
            >
              <span>{t.seedLabel} / {locale === 'ar' ? 'كلمة مفتاحية' : 'Keyphrase'}</span>
              <span className="text-[#3D5E1F] dark:text-[#89BD44] font-bold">
                {locale === 'ar' ? 'محرك Java 64-بت قطعي (Cubiomes)' : 'JAVA 64-BIT DETERMINISTIC'}
              </span>
            </label>
            <div className="relative flex items-center mc-slot px-3 py-1.5 min-h-[44px]">
              <span className="font-mc-mono text-[#FADB44] font-bold me-2 select-none text-base shrink-0">
                #
              </span>
              <input
                id="seed-input"
                name="seed"
                type="text"
                value={seed}
                onChange={(e) => handleInputChange(e.target.value)}
                disabled={isLoading}
                placeholder={t.inputPlaceholder}
                className="min-w-0 flex-1 bg-transparent text-[#FFFFFF] font-mc-mono text-sm font-semibold placeholder-[#CBD5E1] truncate"
                dir={seed ? 'ltr' : dir}
              />
              <div className="flex items-center gap-0.5 shrink-0">
                {seed && !isLoading && (
                  <button
                    type="button"
                    onClick={() => {
                      setSeed('');
                      setTextConversionNote(null);
                      setClientError(null);
                    }}
                    className="p-2 min-w-[36px] min-h-[36px] flex items-center justify-center text-[#E0E0E0] hover:text-[#E03B24] cursor-pointer"
                    title={t.clearInput}
                    aria-label={t.clearInput}
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleRandomize}
                  disabled={isLoading}
                  className="p-2 min-w-[36px] min-h-[36px] flex items-center justify-center text-[#E0E0E0] hover:text-[#FADB44] transition-colors cursor-pointer"
                  title={locale === 'ar' ? 'بذرة عشوائية' : 'Random Seed'}
                  aria-label={locale === 'ar' ? 'بذرة عشوائية' : 'Random Seed'}
                >
                  <Dices className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={handleCopy}
                  className="p-2 min-w-[36px] min-h-[36px] flex items-center justify-center text-[#E0E0E0] hover:text-[#17B85E] transition-colors cursor-pointer"
                  title={locale === 'ar' ? 'نسخ البذرة' : 'Copy Seed'}
                  aria-label={locale === 'ar' ? 'نسخ البذرة' : 'Copy Seed'}
                >
                  {copied ? <Check className="w-4 h-4 text-[#17B85E]" /> : <Copy className="w-4 h-4" />}
                </button>
              </div>
            </div>
          </div>

          {/* Version & Edition Selector */}
          <div className="lg:col-span-4 flex flex-col gap-1">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="version-select"
                className="font-mc-heading text-[11px] text-[#333333] dark:text-[#CBD5E1] font-bold flex items-center gap-1.5"
              >
                <span className="w-2 h-2 bg-[#4A7225]"></span>
                <span>{t.versionLabel} {locale === 'ar' ? 'المولّد' : 'Generator'}</span>
              </label>

              {/* Edition Switcher Pill */}
              <div className="flex items-center bg-[#252830] p-0.5 border border-[#444855] shadow-inner">
                <button
                  type="button"
                  onClick={() => onEditionChange && onEditionChange('java')}
                  className={`px-2 py-1 min-h-[32px] font-mc-mono text-[10px] font-bold transition-all cursor-pointer ${edition === 'java'
                    ? 'bg-[#4A7225] text-white shadow-[1px_1px_0_#2A4413]'
                    : 'text-[#CBD5E1] hover:text-[#FFFFFF]'
                    }`}
                >
                  ☕ Java
                </button>
                <button
                  type="button"
                  disabled
                  aria-disabled="true"
                  className="px-2 py-1 min-h-[32px] font-mc-mono text-[10px] font-bold text-[#94A3B8] opacity-65 cursor-not-allowed line-through"
                  title={locale === 'ar'
                    ? 'غير مدعوم حالياً: المحرك يحسب بذور Java فقط بدقة ولا يدعي حساب هياكل أو نقاط بدء Bedrock.'
                    : 'Unsupported: SeedLens Cubiomes engine verifies Java Edition only.'}
                >
                  🪨 Bedrock ({locale === 'ar' ? 'غير مدعوم' : 'N/A'})
                </button>
              </div>
            </div>

            <div className="relative mc-slot px-3 py-1.5 min-h-[44px] flex items-center">
              <select
                id="version-select"
                name="version"
                value={selectedVersion}
                onChange={(e) => onVersionChange(e.target.value)}
                disabled={isLoading}
                className="w-full min-h-[28px] bg-transparent text-[#FFFFFF] font-mc-mono text-xs font-semibold cursor-pointer"
              >
                {SUPPORTED_VERSIONS.map((v) => (
                  <option key={v} value={v} className="bg-[#4A4A4A] dark:bg-[#1E2128] text-[#FFFFFF]">
                    {formatVersionOptionLabel(v)}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Emerald Action Button */}
          <div className="lg:col-span-3 flex flex-col justify-end">
            <button
              type="submit"
              disabled={isLoading}
              className="w-full mc-btn-green font-mc-heading text-base uppercase px-4 py-2.5 flex items-center justify-center gap-2 transition-all font-bold cursor-pointer disabled:opacity-60"
            >
              {isLoading ? (
                <>
                  <div className="w-4 h-4 border-2 border-[#FFFFFF]/30 border-t-[#FFFFFF] rounded-full animate-spin" />
                  <span>{t.analyzingButton}</span>
                </>
              ) : (
                <>
                  <Compass className="w-5 h-5 shrink-0" />
                  <span>{t.analyzeButton}</span>
                  <ArrowIcon className="w-4 h-4" />
                </>
              )}
            </button>
          </div>
        </div>

        {/* Text Conversion Preview */}
        {textConversionNote && (
          <div className="mt-3 flex items-center gap-2 px-3 py-1.5 bg-[#4A4A4A] border-t-2 border-l-2 border-[#1A1C20] border-b-2 border-r-2 border-[#555555] text-xs text-[#4DEDF4] font-mc-mono">
            <Sparkles className="w-3.5 h-3.5 shrink-0 text-[#FADB44]" />
            <span>{textConversionNote}</span>
          </div>
        )}

        {/* Bedrock Parity Notice */}
        {edition === 'bedrock' && (
          <div className="mt-3 flex items-center gap-2 px-3 py-1.5 bg-[#0284C7]/20 border border-[#0284C7]/50 text-xs text-[#38BDF8] font-mc-mono">
            <span className="shrink-0 text-sm">🪨</span>
            <span>
              {locale === 'ar'
                ? 'إصدار Bedrock: تتوافق التضاريس الكبرى والبيومات والفوهات الجبلية مع Java لنفس البذور 64-بت (منذ 1.18)، بينما تختلف الهياكل وتفاصيل السطح الدقيقة.'
                : 'Bedrock Edition: Macro-terrain, calderas, lakes, and biomes match 64-bit Java seeds (1.18+), while structures and local surface details differ.'}
            </span>
          </div>
        )}

        {/* Quick 1-Click Demo Seeds (Fixes cold-start friction) */}
        <div className="mt-3 pt-3 border-t border-[#A8A8A8] dark:border-[#2E3342] flex flex-wrap items-center justify-between gap-2 text-xs font-mc-mono">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[#4E4E4E] dark:text-[#94A3B8] font-bold">
              {locale === 'ar' ? 'جرّب فوراً:' : 'Try Instant Seed:'}
            </span>
            {[
              { seed: '739208174635920481', ver: '1.21.4', ar: '🌸 فوهة كرز', en: '🌸 Cherry Caldera' },
              { seed: '2026', ver: '1.21.4', ar: '💎 4 هياكل متقاربة', en: '💎 Quad Hub (2026)' },
              { seed: '123456789', ver: '1.21.4', ar: '🏘️ 3 قرى ومخفر', en: '🏘️ 3 Villages & Outpost' },
              { seed: '107038380838084', ver: '1.21.4', ar: '🌀 قلتش مناجم', en: '🌀 Mineshaft Glitch' },
            ].map((demo) => (
              <button
                key={demo.seed}
                type="button"
                disabled={isLoading}
                onClick={() => {
                  setSeed(demo.seed);
                  setTextConversionNote(null);
                  setClientError(null);
                  onVersionChange(demo.ver);
                  onAnalyze(demo.seed, demo.ver);
                }}
                className="mc-button px-2.5 py-1 text-[11px] font-bold text-[#1E1E1E] dark:text-[#E2E8F0] hover:text-[#2E4B14] dark:hover:text-[#89BD44] cursor-pointer disabled:opacity-50"
              >
                {locale === 'ar' ? demo.ar : demo.en}
              </button>
            ))}
          </div>
          <Link
            href={locale === 'en' ? '/en/seeds' : '/ar/seeds'}
            className="text-[11px] font-bold text-[#2E4B14] dark:text-[#89BD44] hover:underline"
          >
            {locale === 'ar' ? 'تصفح موسوعة البذور ←' : 'Browse Seed Catalog →'}
          </Link>
        </div>

        {/* Error message */}
        {displayError && (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-3 px-3 py-2 bg-[#7A1E11] text-[#FFFFFF] font-mc-mono text-xs border-t-2 border-l-2 border-[#A83222] border-b-2 border-r-2 border-[#3D0A04]">
            <div className="flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 text-[#FADB44]" />
              <span className="font-bold">{displayError}</span>
            </div>
            {isOutOfRange && (
              <button
                type="button"
                onClick={handleRandomize}
                className="mc-btn-green px-3 py-1.5 text-xs font-bold text-white flex items-center gap-1.5 shrink-0 cursor-pointer shadow-[1px_1px_0_#2A4413] animate-pulse"
              >
                <Dices className="w-3.5 h-3.5 text-[#FADB44]" />
                <span>{t.generateRandomSeedBtn}</span>
              </button>
            )}
          </div>
        )}
      </form>
    </div>
  );
}
