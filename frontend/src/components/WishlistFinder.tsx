'use client';

import React, { useState, useRef, useMemo } from 'react';
import {
  Sparkles,
  Search,
  Check,
  Copy,
  RotateCcw,
  AlertTriangle,
  CheckCircle2,
  XCircle,
  MapPin,
  ArrowRight,
  ArrowLeft,
  ShieldAlert,
  Loader2,
  ChevronDown,
  ChevronUp,
  Lightbulb,
  SlidersHorizontal,
  Eye,
  Layers,
} from 'lucide-react';
import { useLanguage } from '@/context/LanguageContext';
import { SUPPORTED_VERSIONS, getVersionFeatures, validateVersion } from '@/lib/validation';
import { findEndPortalSeed } from '@/lib/api';
import EndPortalFrameGrid from '@/components/EndPortalFrameGrid';
import type { EndPortalFindResult, EndPortalSearchProgress } from '@/types/seedlens';
import {
  BIOME_CATALOG,
  STRUCTURE_CATALOG,
  executeSmartSeedSearch,
  type CardinalDirection,
  type MinecraftEdition,
  type ParsedSearchCriteria,
  type SmartSearchCandidateResult,
  type SupportedBiomeId,
  type SupportedStructureId,
} from '@/lib/smartSeedSearch';

interface WishlistFinderProps {
  selectedVersion: string;
  onVersionChange?: (version: string) => void;
  onSelectSeed: (seed: string, version: string) => void;
}

interface QuickCombo {
  id: string;
  ar: string;
  en: string;
  structures: SupportedStructureId[];
  biomes: SupportedBiomeId[];
  maxDistance: number;
  wantsAnomaly?: boolean;
}

const QUICK_COMBOS: QuickCombo[] = [
  {
    id: 'village_cherry',
    ar: '🌸 قرية + غابة كرز',
    en: '🌸 Village + Cherry Grove',
    structures: ['Village'],
    biomes: ['cherry_grove'],
    maxDistance: 2000,
  },
  {
    id: 'mansion_close',
    ar: '🏰 قصر الغابة + قرية',
    en: '🏰 Mansion + Village',
    structures: ['Woodland Mansion', 'Village'],
    biomes: [],
    maxDistance: 1000,
  },
  {
    id: 'stronghold_village',
    ar: '👁️ بوابة الإند + قرية',
    en: '👁️ Stronghold + Village',
    structures: ['Stronghold', 'Village'],
    biomes: [],
    maxDistance: 1800,
  },
  {
    id: 'trial_ancient',
    ar: '⚔️ غرف محاكمة + مدينة قديمة',
    en: '⚔️ Trial Chambers + Ancient City',
    structures: ['Trial Chambers', 'Ancient City'],
    biomes: [],
    maxDistance: 2000,
  },
  {
    id: 'island_village',
    ar: '🏝️ جزيرة نجاة + قرية',
    en: '🏝️ Survival Island + Village',
    structures: ['Village'],
    biomes: ['isolated_island'],
    maxDistance: 2000,
  },
  {
    id: 'glitch',
    ar: '🌀 بذرة قلتش نادرة',
    en: '🌀 Rare Glitch Seed',
    structures: [],
    biomes: [],
    maxDistance: 2000,
    wantsAnomaly: true,
  },
];

const RANGE_PRESETS = [500, 1000, 2000, 4000] as const;

const BIOME_ICONS: Record<SupportedBiomeId, string> = {
  cherry_grove: '🌸',
  pale_garden: '🌫️',
  isolated_island: '🏝️',
  mountain_crater: '🏔️',
  epic_clifftop: '⛰️',
  prime_building_basin: '🌾',
  deep_chasm_lake: '🕳️',
};

const STRUCTURE_ICONS: Record<SupportedStructureId, string> = {
  Village: '🏘️',
  Stronghold: '👁️',
  'Woodland Mansion': '🏰',
  'Ancient City': '🏛️',
  'Trial Chambers': '⚔️',
  'Desert Pyramid': '🏜️',
  'Jungle Temple': '🌿',
  'Pillager Outpost': '🚩',
  'Ocean Monument': '🔱',
  Shipwreck: '⛵',
  'Trail Ruins': '🏺',
};

export default function WishlistFinder({ selectedVersion, onVersionChange, onSelectSeed }: WishlistFinderProps) {
  const { locale } = useLanguage();
  const isAr = locale === 'ar';

  const [finderMode, setFinderMode] = useState<'worlds' | 'end_portal'>('worlds');
  const [edition, setEdition] = useState<MinecraftEdition>('java');
  const [version, setVersion] = useState<string>(() => validateVersion(selectedVersion).version || '1.21.4');
  const [selectedStructures, setSelectedStructures] = useState<SupportedStructureId[]>(['Village']);
  const [selectedBiomes, setSelectedBiomes] = useState<SupportedBiomeId[]>(['cherry_grove']);
  const [maxDistance, setMaxDistance] = useState<number>(2000);
  const [coLocateInOneArea, setCoLocateInOneArea] = useState<boolean>(true);
  const [highlightOnMap, setHighlightOnMap] = useState<boolean>(true);
  const [showAdvanced, setShowAdvanced] = useState<boolean>(false);

  const [direction, setDirection] = useState<'any' | CardinalDirection>('any');
  const [spawnNear, setSpawnNear] = useState<boolean>(true);
  const [mandatoryDistance, setMandatoryDistance] = useState<boolean>(false);
  const [wantsAnomaly, setWantsAnomaly] = useState<boolean>(false);

  // End Portal Finder state (Java Edition only)
  const [portalActivatedOnly, setPortalActivatedOnly] = useState<boolean>(false);
  const [portalMinEyes, setPortalMinEyes] = useState<number>(4);
  const [portalScanStrongholds, setPortalScanStrongholds] = useState<number>(9);
  const [portalRequireSplit, setPortalRequireSplit] = useState<boolean>(false);
  const [portalMaxSpawnDist, setPortalMaxSpawnDist] = useState<number>(3000);
  const [showPortalAdvanced, setShowPortalAdvanced] = useState<boolean>(false);
  const [portalProgress, setPortalProgress] = useState<EndPortalSearchProgress | null>(null);
  const [portalResult, setPortalResult] = useState<EndPortalFindResult | null>(null);
  const [portalError, setPortalError] = useState<string | null>(null);

  const [isSearching, setIsSearching] = useState(false);
  const [progress, setProgress] = useState<{
    checked: number;
    total: number;
    seed: string;
    engineScanned: number;
  } | null>(null);
  const [results, setResults] = useState<SmartSearchCandidateResult[]>([]);
  const [scanMeta, setScanMeta] = useState<{ scanned: number; elapsedMs: number } | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const features = useMemo(() => getVersionFeatures(version), [version]);

  const isStructureAllowed = (id: SupportedStructureId) => {
    if (id === 'Ancient City' && !features.hasAncientCity) return false;
    if (id === 'Trial Chambers' && !features.hasTrialChambers) return false;
    if (id === 'Trail Ruins' && !features.hasTrailRuins) return false;
    return true;
  };

  const isBiomeAllowed = (id: SupportedBiomeId) => {
    if (id === 'cherry_grove' && !features.hasCherryGroves) return false;
    if (id === 'pale_garden' && !features.hasPaleGarden) return false;
    return true;
  };

  const toggleStructure = (id: SupportedStructureId) => {
    if (!isStructureAllowed(id)) return;
    setSelectedStructures((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const toggleBiome = (id: SupportedBiomeId) => {
    if (!isBiomeAllowed(id)) return;
    setSelectedBiomes((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const handleVersionSelect = (nextVer: string) => {
    setVersion(nextVer);
    onVersionChange?.(nextVer);
    const nf = getVersionFeatures(nextVer);
    setSelectedStructures((prev) =>
      prev.filter((id) => {
        if (id === 'Ancient City' && !nf.hasAncientCity) return false;
        if (id === 'Trial Chambers' && !nf.hasTrialChambers) return false;
        if (id === 'Trail Ruins' && !nf.hasTrailRuins) return false;
        return true;
      })
    );
    setSelectedBiomes((prev) =>
      prev.filter((id) => {
        if (id === 'cherry_grove' && !nf.hasCherryGroves) return false;
        if (id === 'pale_garden' && !nf.hasPaleGarden) return false;
        return true;
      })
    );
  };

  const applyQuickCombo = (combo: QuickCombo) => {
    setSelectedStructures(combo.structures.filter(isStructureAllowed));
    setSelectedBiomes(combo.biomes.filter(isBiomeAllowed));
    setMaxDistance(combo.maxDistance);
    setCoLocateInOneArea(true);
    setSpawnNear(true);
    setDirection('any');
    setMandatoryDistance(false);
    setWantsAnomaly(Boolean(combo.wantsAnomaly));
    setResults([]);
    setScanMeta(null);
  };

  const handleReset = () => {
    abortRef.current?.abort();
    setSelectedStructures([]);
    setSelectedBiomes([]);
    setDirection('any');
    setMaxDistance(2000);
    setCoLocateInOneArea(true);
    setSpawnNear(true);
    setMandatoryDistance(false);
    setWantsAnomaly(false);
    setResults([]);
    setScanMeta(null);
    setProgress(null);
    setPortalResult(null);
    setPortalProgress(null);
    setPortalError(null);
  };

  const handleStartPortalSearch = async () => {
    abortRef.current?.abort();
    const ctrl = new AbortController();
    abortRef.current = ctrl;

    setIsSearching(true);
    setPortalResult(null);
    setPortalError(null);
    setPortalProgress({
      seedsScanned: 0,
      strongholdsChecked: 0,
      ratePerSec: 0,
      bestEyesSeen: 0,
      workersActive: 1,
    });

    try {
      const res = await findEndPortalSeed(
        {
          version,
          minEyes: portalActivatedOnly ? 12 : portalMinEyes,
          activatedOnly: portalActivatedOnly,
          splitAnomalyOnly: portalRequireSplit,
          scanStrongholds: portalScanStrongholds,
          maxSpawnDistance: portalMaxSpawnDist,
          maxSeedsToScan: portalMinEyes >= 7 && !portalActivatedOnly ? 200000 : 80000,
        },
        (prog) => setPortalProgress(prog),
        ctrl.signal
      );
      if (!ctrl.signal.aborted) {
        setPortalResult(res);
      }
    } catch (err) {
      if (!ctrl.signal.aborted) {
        setPortalError(err instanceof Error ? err.message : 'End Portal search failed');
      }
    } finally {
      if (!ctrl.signal.aborted) setIsSearching(false);
    }
  };

  const selectedCount = selectedStructures.length + selectedBiomes.length + (wantsAnomaly ? 1 : 0);

  const buildCriteria = (): ParsedSearchCriteria => {
    let presetHint: ParsedSearchCriteria['presetHint'];
    if (wantsAnomaly) presetHint = 'glitch_hunter';
    else if (selectedBiomes.includes('cherry_grove')) presetHint = 'aesthetic_creator';
    else if (selectedBiomes.includes('isolated_island')) presetHint = 'castaway_survivor';
    else if (selectedBiomes.includes('prime_building_basin')) presetHint = 'mega_builder';
    else if (selectedStructures.some((s) => s === 'Trial Chambers' || s === 'Ancient City')) presetHint = 'dungeon_raider';
    else if (selectedStructures.includes('Village')) presetHint = 'economy_mogul';

    const warnings: { ar: string; en: string }[] = [];
    if (edition === 'bedrock' && selectedStructures.length > 0) {
      warnings.push({
        ar: 'ملاحظة لـ Bedrock: البيومات والتضاريس متطابقة 100% مع Java في 1.18+، لكن إحداثيات الهياكل تخص Java ولا تُعد موثقة لـ Bedrock.',
        en: 'Bedrock note: Biomes/terrain match Java 1.18+, while structure coordinates are Java-only.',
      });
    }

    return {
      rawPrompt: '',
      edition,
      editionExplicit: true,
      version,
      versionExplicit: true,
      structures: selectedStructures.map((type) => ({
        type,
        maxDistance,
        mandatoryDistance,
        direction: direction === 'any' ? undefined : direction,
      })),
      biomes: selectedBiomes,
      spawnNear,
      spawnRadius: Math.min(maxDistance, 1000),
      closeTogether: coLocateInOneArea && selectedStructures.length + selectedBiomes.length >= 2,
      maxDistance,
      wantsAnomaly,
      presetHint,
      unsupportedMentions: [],
      clarifications: [],
      warnings,
    };
  };

  const handleStartSearch = async () => {
    if (selectedCount === 0) return;
    abortRef.current?.abort();
    const ctrl = new AbortController();
    abortRef.current = ctrl;

    setIsSearching(true);
    setResults([]);
    setScanMeta(null);
    setProgress({ checked: 0, total: 24, seed: '...', engineScanned: 0 });

    try {
      const res = await executeSmartSeedSearch(
        buildCriteria(),
        (checked, total, seed, engineScanned = 0) =>
          setProgress({ checked, total, seed, engineScanned }),
        ctrl.signal
      );
      if (!ctrl.signal.aborted) {
        setResults(res.results);
        setScanMeta({ scanned: res.seedsScanned, elapsedMs: res.elapsedMs });
      }
    } finally {
      if (!ctrl.signal.aborted) setIsSearching(false);
    }
  };

  const handleCopy = (key: string, text: string) => {
    navigator.clipboard.writeText(text);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 1600);
  };

  const tierStyle = (tier: SmartSearchCandidateResult['matchTier']) => {
    if (tier === 'Exact Match') {
      return 'bg-[#5B8731] text-white border-t-2 border-l-2 border-[#82B948] border-r-2 border-b-2 border-[#2A4413]';
    }
    if (tier === 'Strong Match') {
      return 'bg-[#0284C7] text-white border-t-2 border-l-2 border-[#38BDF8] border-r-2 border-b-2 border-[#075985]';
    }
    return 'bg-[#D97706] text-white border-t-2 border-l-2 border-[#FBBF24] border-r-2 border-b-2 border-[#92400E]';
  };

  return (
    <div className="w-full max-w-4xl mx-auto text-start space-y-4">
      {/* Main Cartography Seed Finder Panel */}
      <div className="w-full mc-gui-panel p-4 sm:p-5 space-y-4">
        {/* Header + Clear */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b-2 border-[#C0C0C0] dark:border-[#334155] pb-3">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 bg-[#5B8731] border-t-2 border-l-2 border-[#82B948] border-r-2 border-b-2 border-[#2A4413] flex items-center justify-center text-[#FADB44] shadow-[1px_1px_0_#000]">
              <Sparkles className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm sm:text-base font-mc-heading uppercase tracking-wider text-[#1E1E1E] dark:text-[#F1F5F9]">
                {isAr ? 'مكتشف البذور العكسي (Seed Finder)' : 'Seed Finder'}
              </h3>
              <p className="text-[11px] font-medium text-[#555555] dark:text-[#94A3B8]">
                {isAr
                  ? 'اختر البيومات والهياكل المطلوبة وسيتم التحقق منها فعلياً في محرك Cubiomes'
                  : 'Select biomes & structures to find verified seeds where they generate together'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleReset}
            className="mc-button px-2.5 py-1.5 text-[11px] font-mc-heading uppercase tracking-wider text-[#444] dark:text-[#CBD5E1] inline-flex items-center gap-1 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            {isAr ? 'تفريغ' : 'Clear'}
          </button>
        </div>

        {/* Mode Switcher: Worlds & Biomes vs End Portal Discovery */}
        <div className="grid grid-cols-2 gap-2 p-1 bg-[#252830] border border-[#444855]">
          <button
            type="button"
            onClick={() => {
              abortRef.current?.abort();
              setIsSearching(false);
              setFinderMode('worlds');
            }}
            className={`px-3 py-2 text-xs font-mc-heading uppercase tracking-wider flex items-center justify-center gap-2 cursor-pointer transition-colors ${
              finderMode === 'worlds'
                ? 'bg-[#5B8731] text-white shadow-[1px_1px_0_#2A4413]'
                : 'text-[#CBD5E1] hover:text-white'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5 text-[#FADB44]" />
            <span>{isAr ? 'العوالم والبيومات' : 'Worlds & Biomes'}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              abortRef.current?.abort();
              setIsSearching(false);
              setFinderMode('end_portal');
            }}
            className={`px-3 py-2 text-xs font-mc-heading uppercase tracking-wider flex items-center justify-center gap-2 cursor-pointer transition-colors ${
              finderMode === 'end_portal'
                ? 'bg-[#047857] text-white shadow-[1px_1px_0_#022C22]'
                : 'text-[#CBD5E1] hover:text-white'
            }`}
          >
            <Eye className="w-3.5 h-3.5 text-[#34D399]" />
            <span>{isAr ? 'بوابات الإند (12/12)' : 'End Portal Discovery'}</span>
          </button>
        </div>

        {finderMode === 'end_portal' ? (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mc-mono bg-[#022C22]/85 border border-[#10B981] px-3 py-2 text-[#D1FAE5]">
              <span>
                {isAr
                  ? '☕ متاح لإصدار Java Edition (1.18.2 – 26.4): يستخدم 1.19.4–26.2 معامل 40019، بينما يستخدم 26.3–26.4 معامل 40037 لبوابات الإند.'
                  : '☕ Java Edition (1.18.2 – 26.4): 1.19.4–26.2 uses salt 40019, while 26.3–26.4 uses salt 40037 for End Portal eye RNG.'}
              </span>
              <span className="px-2 py-0.5 bg-[#064E3B] text-[#34D399] font-bold">JAVA ONLY</span>
            </div>

            {/* Quick Eye Presets */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              <button
                type="button"
                onClick={() => {
                  setPortalActivatedOnly(true);
                  setPortalMinEyes(12);
                }}
                className={`p-2.5 text-start cursor-pointer border-2 transition-colors ${
                  portalActivatedOnly || portalMinEyes === 12
                    ? 'bg-[#B45309] border-[#FDE047] text-white'
                    : 'mc-button text-[#1E1E1E] dark:text-[#E2E8F0]'
                }`}
              >
                <div className="text-xs font-mc-heading font-bold">✦ 12/12 {isAr ? 'مفعّلة' : 'Lit'}</div>
                <div className="text-[10px] opacity-85 mt-0.5">
                  {isAr ? 'سجل موثق + فحص Cubiomes' : 'Verified Registry + C Check'}
                </div>
              </button>

              {[
                { eyes: 4, labelAr: '⚡ +4 عيون', labelEn: '⚡ 4+ Eyes', subAr: 'بحث حي سريع', subEn: 'Fast Live RNG' },
                { eyes: 6, labelAr: '🔥 +6 عيون', labelEn: '🔥 6+ Eyes', subAr: 'بحث حي نادر', subEn: 'Rare Live RNG' },
                { eyes: 8, labelAr: '💎 +8 عيون', labelEn: '💎 8+ Eyes', subAr: 'بحث عميق بالـ Workers', subEn: 'Deep Multi-Worker' },
              ].map((preset) => (
                <button
                  key={preset.eyes}
                  type="button"
                  onClick={() => {
                    setPortalActivatedOnly(false);
                    setPortalMinEyes(preset.eyes);
                  }}
                  className={`p-2.5 text-start cursor-pointer border-2 transition-colors ${
                    !portalActivatedOnly && portalMinEyes === preset.eyes
                      ? 'bg-[#047857] border-[#34D399] text-white'
                      : 'mc-button text-[#1E1E1E] dark:text-[#E2E8F0]'
                  }`}
                >
                  <div className="text-xs font-mc-heading font-bold">{isAr ? preset.labelAr : preset.labelEn}</div>
                  <div className="text-[10px] opacity-85 mt-0.5">{isAr ? preset.subAr : preset.subEn}</div>
                </button>
              ))}
            </div>

            {/* Eye Count Slider & Version */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mc-stone-card p-3">
              <div>
                <div className="flex items-center justify-between text-xs font-mc-mono font-bold mb-1">
                  <label htmlFor="portal-min-eyes">
                    {isAr ? 'الحد الأدنى للعيون الجاهزة:' : 'Minimum Pre-Existing Eyes:'}
                  </label>
                  <span className="text-[#047857] dark:text-[#34D399]">
                    {portalActivatedOnly ? 12 : portalMinEyes} / 12
                  </span>
                </div>
                <input
                  id="portal-min-eyes"
                  type="range"
                  min={1}
                  max={12}
                  value={portalActivatedOnly ? 12 : portalMinEyes}
                  onChange={(e) => {
                    const v = Number(e.target.value);
                    setPortalMinEyes(v);
                    setPortalActivatedOnly(v >= 12);
                  }}
                  className="w-full accent-[#10B981] cursor-pointer"
                />
              </div>

              <div>
                <label htmlFor="portal-version" className="block font-mc-mono text-[11px] font-bold uppercase text-[#555555] dark:text-[#94A3B8] mb-1">
                  {isAr ? 'إصدار Java' : 'Java Version'}
                </label>
                <select
                  id="portal-version"
                  dir="ltr"
                  value={version}
                  onChange={(e) => handleVersionSelect(e.target.value)}
                  className="w-full mc-slot px-2.5 py-1.5 text-xs font-mc-mono text-white outline-none"
                >
                  {SUPPORTED_VERSIONS.map((v) => (
                    <option key={v} value={v} className="bg-[#1E293B]">
                      {v === '1.21.4' ? '1.21.4 – 26.2' : v}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {(portalActivatedOnly || portalMinEyes >= 12) && (
              <div className="p-2.5 bg-[#FFFBEB] dark:bg-[#451A03]/60 border border-[#F59E0B] text-xs text-[#92400E] dark:text-[#FDE68A]">
                {isAr
                  ? 'ملاحظة: احتمال التوليد العشوائي لـ 12/12 عيناً هو ~1 من 10^12، لذلك يختار المحرك من السجل الموثق ثم يعيد فحص البذرة والإحداثيات والعيون الـ 12 حياً عبر Cubiomes.'
                  : 'Note: Natural 12/12 probability is ~1 in 10^12. This mode selects a verified 12-eye seed and re-validates all coordinates and 12 frames live in Cubiomes.'}
              </div>
            )}

            {/* Collapsible Portal Advanced Options */}
            <div>
              <button
                type="button"
                onClick={() => setShowPortalAdvanced((v) => !v)}
                className="font-mc-mono text-[11px] font-bold uppercase text-[#555555] dark:text-[#94A3B8] hover:text-[#1E1E1E] dark:hover:text-white inline-flex items-center gap-1.5 cursor-pointer"
              >
                <SlidersHorizontal className="w-3.5 h-3.5" />
                <span>{isAr ? 'خيارات متقدمة للبوابة (128 حصن، انقسام التشانك، المسافة)' : 'Advanced Portal Options (128 Strongholds, Chunk Split, Distance)'}</span>
                {showPortalAdvanced ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
              </button>

              {showPortalAdvanced && (
                <div className="mt-2.5 mc-stone-card p-3 space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label htmlFor="portal-scan-limit" className="block font-mc-mono text-[11px] font-bold uppercase text-[#555555] dark:text-[#94A3B8] mb-1">
                        {isAr ? 'نطاق فحص الحصون لكل بذرة' : 'Strongholds per Seed'}
                      </label>
                      <select
                        id="portal-scan-limit"
                        value={portalScanStrongholds}
                        onChange={(e) => setPortalScanStrongholds(Number(e.target.value))}
                        className="w-full mc-slot px-2.5 py-1.5 text-xs font-mc-mono text-white outline-none"
                      >
                        <option value={3} className="bg-[#1E293B]">Ring 1 Only (3 Strongholds)</option>
                        <option value={9} className="bg-[#1E293B]">Rings 1-2 (9 Strongholds - Default)</option>
                        <option value={128} className="bg-[#1E293B]">All 8 Rings (128 Strongholds)</option>
                      </select>
                    </div>
                    <div>
                      <label htmlFor="portal-max-dist" className="block font-mc-mono text-[11px] font-bold uppercase text-[#555555] dark:text-[#94A3B8] mb-1">
                        {isAr ? 'أقصى بُعد عن نقطة البداية' : 'Max Distance from Spawn'}
                      </label>
                      <select
                        id="portal-max-dist"
                        value={portalMaxSpawnDist}
                        onChange={(e) => setPortalMaxSpawnDist(Number(e.target.value))}
                        className="w-full mc-slot px-2.5 py-1.5 text-xs font-mc-mono text-white outline-none"
                      >
                        <option value={1500} className="bg-[#1E293B]">≤ 1,500m</option>
                        <option value={3000} className="bg-[#1E293B]">≤ 3,000m</option>
                        <option value={5000} className="bg-[#1E293B]">≤ 5,000m</option>
                        <option value={25000} className="bg-[#1E293B]">≤ 25,000m (Rings 1-8)</option>
                      </select>
                    </div>
                  </div>
                  <label className="inline-flex items-center gap-2 text-xs font-semibold text-[#7C3AED] dark:text-[#C4B5FD] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={portalRequireSplit}
                      onChange={(e) => setPortalRequireSplit(e.target.checked)}
                      className="accent-[#7C3AED]"
                    />
                    <Layers className="w-3.5 h-3.5" />
                    <span>
                      {isAr
                        ? 'بوابات منقسمة عبر أكثر من Chunk فقط (Chunk-Split Anomaly)'
                        : 'Multi-chunk Split Portals Only (Chunk-Split Anomaly)'}
                    </span>
                  </label>
                </div>
              )}
            </div>

            {portalError && (
              <div className="p-2.5 bg-[#450A0A] border border-[#EF4444] text-xs font-mc-mono text-[#FCA5A5]">
                {portalError}
              </div>
            )}

            {/* Portal Search CTA & Progress */}
            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <div className="font-mc-mono text-[11px] font-bold text-[#555555] dark:text-[#94A3B8]">
                {isAr
                  ? `الهدف: ${portalActivatedOnly ? '12/12 مفعّلة' : `${portalMinEyes}+ عيون`} · ${portalScanStrongholds} حصون/بذرة`
                  : `Target: ${portalActivatedOnly ? '12/12 Activated' : `${portalMinEyes}+ Eyes`} · ${portalScanStrongholds} strongholds/seed`}
              </div>

              <div className="flex items-center gap-2">
                {isSearching && (
                  <button
                    type="button"
                    onClick={() => {
                      abortRef.current?.abort();
                      setIsSearching(false);
                    }}
                    className="mc-button px-3.5 py-2 text-xs font-mc-heading uppercase tracking-wider text-[#333] dark:text-[#E2E8F0] cursor-pointer"
                  >
                    {isAr ? 'إيقاف' : 'Stop'}
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleStartPortalSearch}
                  disabled={isSearching}
                  className="mc-btn-green px-5 py-2.5 text-xs font-mc-heading uppercase tracking-wider shadow-[2px_2px_0_#000] flex items-center gap-2 cursor-pointer disabled:opacity-40"
                >
                  {isSearching ? <Loader2 className="w-4 h-4 animate-spin" /> : <Eye className="w-4 h-4 text-[#FADB44]" />}
                  <span>{isAr ? 'ابدأ البحث عن البوابة' : 'Find End Portal'}</span>
                </button>
              </div>
            </div>

            {isSearching && portalProgress && (
              <div className="space-y-1">
                <div className="flex flex-wrap justify-between gap-2 font-mc-mono text-[11px] text-[#555555] dark:text-[#94A3B8]" dir="ltr">
                  <span>
                    {portalProgress.seedsScanned.toLocaleString('en-US')} seeds · {portalProgress.ratePerSec}/s · {portalProgress.workersActive} worker(s)
                  </span>
                  <span className="text-[#047857] dark:text-[#34D399] font-bold">
                    Best: {portalProgress.bestEyesSeen}/12
                  </span>
                </div>
                <div className="h-2 w-full bg-[#252830] border border-[#444855]">
                  <div
                    className="h-full bg-[#10B981] transition-all duration-300"
                    style={{ width: `${Math.min(100, Math.max(10, Math.round((portalProgress.bestEyesSeen / 12) * 100)))}%` }}
                  />
                </div>
              </div>
            )}
          </div>
        ) : (
          <>
        {/* Quick Presets */}
        <div className="flex flex-wrap gap-1.5">
          {QUICK_COMBOS.map((combo) => (
            <button
              key={combo.id}
              type="button"
              onClick={() => applyQuickCombo(combo)}
              className="mc-button px-2.5 py-1 text-[11px] font-bold text-[#333333] dark:text-[#E2E8F0] cursor-pointer hover:text-[#5B8731] dark:hover:text-[#82B948]"
            >
              {isAr ? combo.ar : combo.en}
            </button>
          ))}
        </div>

        {/* 1. Biomes Wanted */}
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <label className="font-mc-mono text-[11px] text-[#333333] dark:text-[#CBD5E1] font-bold uppercase flex items-center gap-1.5">
              <span className="w-2 h-2 bg-[#0284C7]" />
              <span>{isAr ? 'Biomes wanted — البيومات والمعالم المطلوبة' : 'Biomes wanted'}</span>
            </label>
            {selectedBiomes.length > 0 && (
              <span className="font-mc-mono text-[11px] text-[#0284C7] dark:text-[#38BDF8] font-bold">
                [{selectedBiomes.length}]
              </span>
            )}
          </div>
          <div className="flex flex-wrap gap-1.5">
            {BIOME_CATALOG.map((b) => {
              const allowed = isBiomeAllowed(b.id);
              const checked = selectedBiomes.includes(b.id);
              return (
                <button
                  key={b.id}
                  type="button"
                  disabled={!allowed}
                  onClick={() => toggleBiome(b.id)}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-bold transition-transform duration-100 cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed active:translate-x-[1px] active:translate-y-[1px] ${
                    checked
                      ? 'bg-[#0284C7] text-white border-t-2 border-l-2 border-[#38BDF8] border-r-2 border-b-2 border-[#075985] shadow-[1px_1px_0_#000]'
                      : 'mc-button text-[#333333] dark:text-[#CBD5E1]'
                  }`}
                >
                  <span>{BIOME_ICONS[b.id]}</span>
                  <span>{isAr ? b.ar : b.en}</span>
                  {checked && <Check className="w-3.5 h-3.5 text-[#FADB44]" />}
                </button>
              );
            })}
          </div>
        </div>

        {/* 2. Structures Wanted */}
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <label className="font-mc-mono text-[11px] text-[#333333] dark:text-[#CBD5E1] font-bold uppercase flex items-center gap-1.5">
              <span className="w-2 h-2 bg-[#5B8731]" />
              <span>{isAr ? 'Structures wanted — الهياكل المطلوبة' : 'Structures wanted'}</span>
            </label>
            {selectedStructures.length > 0 && (
              <span className="font-mc-mono text-[11px] text-[#5B8731] dark:text-[#82B948] font-bold">
                [{selectedStructures.length}]
              </span>
            )}
          </div>
          <div className="flex flex-wrap gap-1.5">
            {STRUCTURE_CATALOG.map((st) => {
              const allowed = isStructureAllowed(st.id);
              const checked = selectedStructures.includes(st.id);
              return (
                <button
                  key={st.id}
                  type="button"
                  disabled={!allowed}
                  onClick={() => toggleStructure(st.id)}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-bold transition-transform duration-100 cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed active:translate-x-[1px] active:translate-y-[1px] ${
                    checked
                      ? 'bg-[#5B8731] text-white border-t-2 border-l-2 border-[#82B948] border-r-2 border-b-2 border-[#2A4413] shadow-[1px_1px_0_#000]'
                      : 'mc-button text-[#333333] dark:text-[#CBD5E1]'
                  }`}
                >
                  <span>{STRUCTURE_ICONS[st.id]}</span>
                  <span>{isAr ? st.ar : st.en}</span>
                  {checked && <Check className="w-3.5 h-3.5 text-[#FADB44]" />}
                </button>
              );
            })}
          </div>
        </div>

        {/* 3. Range + Co-location + Highlight */}
        <div className="pt-3 border-t-2 border-[#C0C0C0] dark:border-[#334155] flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="font-mc-mono text-[11px] font-bold uppercase text-[#555555] dark:text-[#94A3B8] me-1">
              {isAr ? 'النطاق:' : 'Range:'}
            </span>
            {RANGE_PRESETS.map((r) => (
              <button
                key={r}
                type="button"
                onClick={() => setMaxDistance(r)}
                className={`px-2.5 py-1 font-mc-mono text-xs font-bold cursor-pointer ${
                  maxDistance === r
                    ? 'bg-[#5B8731] text-white border-t-2 border-l-2 border-[#82B948] border-r-2 border-b-2 border-[#2A4413] shadow-[1px_1px_0_#000]'
                    : 'mc-button text-[#444] dark:text-[#CBD5E1]'
                }`}
              >
                {r}m
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-4">
            <label className="inline-flex items-center gap-2 text-xs font-bold text-[#1E1E1E] dark:text-[#E2E8F0] cursor-pointer select-none">
              <input
                type="checkbox"
                checked={coLocateInOneArea}
                onChange={(e) => setCoLocateInOneArea(e.target.checked)}
                className="accent-[#5B8731] w-3.5 h-3.5"
              />
              <span>{isAr ? '📍 جمعها جنب بعض (≤ 280m)' : '📍 Right next to each other (≤ 280m)'}</span>
            </label>

            <label className="inline-flex items-center gap-2 text-xs font-bold text-[#1E1E1E] dark:text-[#E2E8F0] cursor-pointer select-none">
              <input
                type="checkbox"
                checked={highlightOnMap}
                onChange={(e) => setHighlightOnMap(e.target.checked)}
                className="accent-[#0284C7] w-3.5 h-3.5"
              />
              <span>{isAr ? '🗺️ تمييز على الخريطة' : '🗺️ Highlight on Map'}</span>
            </label>
          </div>
        </div>

        {/* 4. Collapsible Advanced Options */}
        <div>
          <button
            type="button"
            onClick={() => setShowAdvanced((v) => !v)}
            className="font-mc-mono text-[11px] font-bold uppercase text-[#555555] dark:text-[#94A3B8] hover:text-[#1E1E1E] dark:hover:text-white inline-flex items-center gap-1.5 cursor-pointer"
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            <span>{isAr ? 'خيارات متقدمة (النسخة، الإصدار، الاتجاه، القلتشات)' : 'Advanced options (Edition, Version, Direction)'}</span>
            {showAdvanced ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          </button>

          {showAdvanced && (
            <div className="mt-2.5 mc-stone-card p-3 space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block font-mc-mono text-[11px] font-bold uppercase text-[#555555] dark:text-[#94A3B8] mb-1">
                    {isAr ? 'النسخة (Edition)' : 'Edition'}
                  </label>
                  <div className="flex items-center bg-[#252830] p-0.5 border border-[#444855] shadow-inner">
                    <button
                      type="button"
                      onClick={() => setEdition('java')}
                      className="flex-1 px-2 py-1 font-mc-mono text-[11px] font-bold cursor-pointer bg-[#5B8731] text-white shadow-[1px_1px_0_#2A4413]"
                    >
                      ☕ Java
                    </button>
                    <button
                      type="button"
                      disabled
                      aria-disabled="true"
                      className="flex-1 px-2 py-1 font-mc-mono text-[11px] font-bold text-[#64748B] opacity-55 cursor-not-allowed line-through"
                      title={isAr ? 'غير مدعوم حالياً: محرك Cubiomes مخصص لإصدار Java فقط' : 'Unsupported: Cubiomes verifies Java Edition only'}
                    >
                      🪨 Bedrock ({isAr ? 'غير مدعوم' : 'N/A'})
                    </button>
                  </div>
                </div>

                <div>
                  <label htmlFor="wishlist-version" className="block font-mc-mono text-[11px] font-bold uppercase text-[#555555] dark:text-[#94A3B8] mb-1">
                    {isAr ? 'إصدار ماينكرافت' : 'Version'}
                  </label>
                  <select
                    id="wishlist-version"
                    dir="ltr"
                    value={version}
                    onChange={(e) => handleVersionSelect(e.target.value)}
                    className="w-full mc-slot px-2.5 py-1.5 text-xs font-mc-mono text-white outline-none"
                  >
                    {SUPPORTED_VERSIONS.map((v) => (
                      <option key={v} value={v} className="bg-[#1E293B]">
                        {v === '1.21.4' ? '1.21.4 – 26.2' : v}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label htmlFor="wishlist-direction" className="block font-mc-mono text-[11px] font-bold uppercase text-[#555555] dark:text-[#94A3B8] mb-1">
                    {isAr ? 'الاتجاه من البداية' : 'Direction'}
                  </label>
                  <select
                    id="wishlist-direction"
                    value={direction}
                    onChange={(e) => setDirection(e.target.value as 'any' | CardinalDirection)}
                    className="w-full mc-slot px-2.5 py-1.5 text-xs font-mc-mono text-white outline-none"
                  >
                    <option value="any" className="bg-[#1E293B]">{isAr ? 'أي اتجاه' : 'Any'}</option>
                    <option value="north" className="bg-[#1E293B]">{isAr ? 'شمال (North)' : 'North'}</option>
                    <option value="south" className="bg-[#1E293B]">{isAr ? 'جنوب (South)' : 'South'}</option>
                    <option value="east" className="bg-[#1E293B]">{isAr ? 'شرق (East)' : 'East'}</option>
                    <option value="west" className="bg-[#1E293B]">{isAr ? 'غرب (West)' : 'West'}</option>
                  </select>
                </div>
              </div>

              <div className="flex flex-wrap gap-4 pt-1">
                <label className="inline-flex items-center gap-2 text-xs font-semibold text-[#333333] dark:text-[#CBD5E1] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={spawnNear}
                    onChange={(e) => setSpawnNear(e.target.checked)}
                    className="accent-[#5B8731]"
                  />
                  <span>{isAr ? 'قريبة من نقطة البداية (Spawn)' : 'Close to Spawn'}</span>
                </label>

                <label className="inline-flex items-center gap-2 text-xs font-semibold text-[#333333] dark:text-[#CBD5E1] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={mandatoryDistance}
                    onChange={(e) => setMandatoryDistance(e.target.checked)}
                    className="accent-[#5B8731]"
                  />
                  <span>{isAr ? 'فلتر مسافة صارم' : 'Strict distance filter'}</span>
                </label>

                <label className="inline-flex items-center gap-2 text-xs font-semibold text-[#7E22CE] dark:text-[#C084FC] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={wantsAnomaly}
                    onChange={(e) => setWantsAnomaly(e.target.checked)}
                    className="accent-[#A855F7]"
                  />
                  <span>{isAr ? '🌀 بذور قلتشات وخوارق التوليد' : '🌀 Glitch / Worldgen Anomaly'}</span>
                </label>
              </div>
            </div>
          )}
        </div>

        {/* Bedrock Accuracy Warning */}
        {edition === 'bedrock' && selectedStructures.length > 0 && (
          <div className="p-2.5 bg-[#FFFBEB] dark:bg-[#451A03] border-2 border-[#F59E0B] flex items-start gap-2 text-xs text-[#92400E] dark:text-[#FDE68A]">
            <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5 text-[#D97706]" />
            <span>
              {isAr
                ? 'في Bedrock (1.18+): البيومات والتضاريس متطابقة 100% مع Java، بينما مواقع الهياكل تخص Java وتُعلَّم كغير موثقة لـ Bedrock.'
                : 'Bedrock 1.18+: Biomes/terrain match Java 100%, while structure coordinates are Java-only and marked unverified.'}
            </span>
          </div>
        )}

        {/* Primary Search CTA */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <div className="font-mc-mono text-[11px] font-bold text-[#555555] dark:text-[#94A3B8]">
            {selectedCount === 0
              ? isAr
                ? 'اختر بيوماً أو هيكلاً واحداً على الأقل'
                : 'Select at least 1 biome or structure'
              : isAr
                ? `[${selectedCount}] شروط · ${coLocateInOneArea && selectedCount >= 2 ? 'جنب بعض ≤ 280m' : `نطاق ${maxDistance}m`}`
                : `[${selectedCount}] selected · ${coLocateInOneArea && selectedCount >= 2 ? '≤ 280m apart' : `${maxDistance}m range`}`}
          </div>

          <div className="flex items-center gap-2">
            {isSearching && (
              <button
                type="button"
                onClick={() => {
                  abortRef.current?.abort();
                  setIsSearching(false);
                }}
                className="mc-button px-3.5 py-2 text-xs font-mc-heading uppercase tracking-wider text-[#333] dark:text-[#E2E8F0] cursor-pointer"
              >
                {isAr ? 'إيقاف' : 'Stop'}
              </button>
            )}
            <button
              type="button"
              onClick={handleStartSearch}
              disabled={selectedCount === 0 || isSearching}
              className="mc-btn-green px-5 py-2.5 text-xs font-mc-heading uppercase tracking-wider shadow-[2px_2px_0_#000] transition-transform duration-100 active:translate-x-[1px] active:translate-y-[1px] flex items-center gap-2 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
            >
              {isSearching ? <Loader2 className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4 text-[#FADB44]" />}
              <span>{isAr ? 'ابحث عن بذور مطابقة' : 'Find Seeds'}</span>
            </button>
          </div>
        </div>

        {/* Progress Bar */}
        {isSearching && progress && (
          <div className="space-y-1">
            <div className="flex justify-between font-mc-mono text-[11px] text-[#555555] dark:text-[#94A3B8]">
              <span>
                {isAr
                  ? `فحص عشوائي في محرك Cubiomes (${
                      progress.engineScanned > 0
                        ? `${progress.engineScanned.toLocaleString('en-US')} بذرة عشوائية`
                        : 'جاري التوليد'
                    })...`
                  : `Random scan in Cubiomes (${
                      progress.engineScanned > 0
                        ? `${progress.engineScanned.toLocaleString('en-US')} random seeds`
                        : 'generating'
                    })...`}
              </span>
              <span className="text-[#3D5E1F] dark:text-[#89BD44] font-bold" dir="ltr">
                {progress.seed}
              </span>
            </div>
            <div className="h-2 w-full bg-[#252830] border border-[#444855]">
              <div
                className="h-full bg-[#4A7225] transition-all duration-300"
                style={{ width: `${Math.max(8, Math.round((progress.checked / Math.max(1, progress.total)) * 100))}%` }}
              />
            </div>
          </div>
        )}
          </>
        )}
      </div>

      {/* End Portal Search Result */}
      {finderMode === 'end_portal' && portalResult && (
        <div className="space-y-3">
          {!portalResult.found ? (
            <div className="mc-stone-card p-5 text-center space-y-1.5">
              <AlertTriangle className="w-7 h-7 text-[#D97706] mx-auto" />
              <div className="text-sm font-mc-heading uppercase text-[#1E1E1E] dark:text-[#F1F5F9]">
                {isAr ? 'لم يتم العثور على بوابة مطابقة في السقف الحالي' : 'No matching portal found within scan budget'}
              </div>
              <p className="text-xs font-mc-mono text-[#555555] dark:text-[#94A3B8]">
                {isAr
                  ? `تم فحص ${portalResult.seeds_scanned.toLocaleString('en-US')} بذرة · أعلى نتيجة: ${portalResult.best_eyes_seen}/12`
                  : `Scanned ${portalResult.seeds_scanned.toLocaleString('en-US')} seeds · Best seen: ${portalResult.best_eyes_seen}/12 (${portalResult.search_time_ms.toFixed(0)}ms)`}
              </p>
            </div>
          ) : (
            <div className="mc-stone-card p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="px-2.5 py-1 text-[11px] font-mc-heading uppercase bg-[#047857] text-white">
                    {portalResult.source === 'verified_12_eye_registry'
                      ? (isAr ? 'سجل 12-Eye موثق + فحص Cubiomes' : 'Verified 12-Eye + Live C Check')
                      : (isAr ? 'اكتشاف حي فوري' : 'Live RNG Discovery')}
                  </span>
                  <span className="font-mc-mono text-[11px] font-bold text-[#555555] dark:text-[#94A3B8]">
                    ☕ Java {portalResult.version} · {portalResult.seeds_scanned} {isAr ? 'بذرة' : 'seeds'} · {(portalResult.search_time_ms / 1000).toFixed(2)}s
                  </span>
                </div>

                <div className="flex items-center gap-1.5">
                  <code className="mc-slot px-2.5 py-1 text-xs font-mc-mono text-[#FADB44] font-bold" dir="ltr">
                    {portalResult.seed}
                  </code>
                  <button
                    type="button"
                    onClick={() => handleCopy(`portal-seed-${portalResult.seed}`, portalResult.seed)}
                    className="mc-button p-1.5 text-[#333] dark:text-[#CBD5E1] cursor-pointer"
                    title={isAr ? 'نسخ البذرة' : 'Copy seed'}
                  >
                    {copiedKey === `portal-seed-${portalResult.seed}` ? (
                      <Check className="w-3.5 h-3.5 text-[#5B8731]" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                  </button>
                </div>
              </div>

              <EndPortalFrameGrid
                ring={portalResult.stronghold_ring}
                staircaseX={portalResult.staircase_x}
                staircaseZ={portalResult.staircase_z}
                portalX={portalResult.portal_x}
                portalY={portalResult.portal_y}
                portalZ={portalResult.portal_z}
                eyeCount={portalResult.eye_count}
                eyeMask={portalResult.eye_mask}
                chunkSpan={portalResult.chunk_span}
                isActivated={portalResult.is_activated}
                isSplitAnomaly={portalResult.is_split_anomaly}
                status={portalResult.status}
                distanceToSpawn={portalResult.distance_to_spawn}
                sourceTag={portalResult.source}
              />

              <div className="flex justify-end pt-1">
                <button
                  type="button"
                  onClick={() => onSelectSeed(portalResult.seed, portalResult.version)}
                  className="mc-btn-green px-4 py-1.5 text-xs font-mc-heading uppercase tracking-wider shadow-[2px_2px_0_#000] inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <span>{isAr ? 'افتح التحليل الكامل والخريطة' : 'Open Full Analysis & Map'}</span>
                  {isAr ? <ArrowLeft className="w-3.5 h-3.5" /> : <ArrowRight className="w-3.5 h-3.5" />}
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Tips Stone Card */}
      <div className="mc-stone-card p-3 flex items-start gap-2.5 text-[11px] text-[#555555] dark:text-[#94A3B8]">
        <Lightbulb className="w-4 h-4 text-[#D97706] dark:text-[#FBBF24] shrink-0 mt-0.5" />
        <ul className="space-y-0.5 list-disc list-inside">
          <li>
            {isAr
              ? 'وسّع النطاق (2000m أو 4000m) إذا لم تظهر نتائج سريعة.'
              : 'Choose larger ranges (2000m / 4000m) if no exact matches appear quickly.'}
          </li>
          <li>
            {isAr
              ? 'في 1.18+ البيومات الحارة (صحراء) والباردة (ثلوج) لا تتجاور في بقعة صغيرة.'
              : 'In 1.18+, hot desert and cold snow biomes do not generate right next to each other.'}
          </li>
          <li>
            {isAr
              ? 'البحث الفعلي يستهلك جزءاً من معالج الجهاز (CPU) لضمان دقة 100%.'
              : 'Seed finding uses device CPU power for real engine verification.'}
          </li>
        </ul>
      </div>

      {/* Verified Results */}
      {scanMeta && (
        <div className="space-y-3">
          <div className="px-1 font-mc-mono text-[11px] font-bold text-[#555555] dark:text-[#94A3B8]">
            {isAr
              ? `تم فحص ${scanMeta.scanned.toLocaleString('en-US')} بذرة عشوائية خلال ${(scanMeta.elapsedMs / 1000).toFixed(1)} ثانية`
              : `Scanned ${scanMeta.scanned.toLocaleString('en-US')} random seeds in ${(scanMeta.elapsedMs / 1000).toFixed(1)}s`}
          </div>

          {results.length === 0 ? (
            <div className="mc-stone-card p-6 text-center space-y-1.5">
              <AlertTriangle className="w-7 h-7 text-[#D97706] mx-auto" />
              <div className="text-sm font-mc-heading uppercase text-[#1E1E1E] dark:text-[#F1F5F9]">
                {isAr ? 'لم يتم العثور على بذرة تحقق هذه الشروط معاً' : 'No verified seed matched all criteria'}
              </div>
              <p className="text-xs text-[#555555] dark:text-[#94A3B8]">
                {isAr
                  ? 'جرّب زيادة النطاق إلى 4000m أو تقليل عدد الهياكل المختارة.'
                  : 'Try expanding the range to 4000m or selecting fewer combined conditions.'}
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {results.map((res) => (
                <div key={res.seed} className="mc-stone-card p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className={`px-2.5 py-1 text-[11px] font-mc-heading uppercase tracking-wider shadow-[1px_1px_0_#000] ${tierStyle(res.matchTier)}`}>
                        {res.matchTier} · {res.matchPercent}%
                      </span>
                      <span className="font-mc-mono text-xs font-bold text-[#555555] dark:text-[#94A3B8]">
                        {res.edition === 'java' ? '☕ Java' : '🪨 Bedrock'} · {res.version}
                      </span>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <code className="mc-slot px-2.5 py-1 text-xs font-mc-mono text-[#FADB44] font-bold" dir="ltr">
                        {res.seed}
                      </code>
                      <button
                        type="button"
                        onClick={() => handleCopy(`seed-${res.seed}`, res.seed)}
                        className="mc-button p-1.5 text-[#333] dark:text-[#CBD5E1] cursor-pointer"
                        title={isAr ? 'نسخ البذرة' : 'Copy seed'}
                      >
                        {copiedKey === `seed-${res.seed}` ? (
                          <Check className="w-3.5 h-3.5 text-[#5B8731]" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                      </button>
                    </div>
                  </div>

                  {/* Co-location Summary Banner */}
                  {res.locations.length >= 2 && res.clusterCenter && res.clusterSpanMeters !== undefined && (
                    <div
                      className={`p-2.5 border-2 text-xs font-bold flex flex-wrap items-center justify-between gap-2 ${
                        res.coLocated
                          ? 'bg-[#ECFDF5] dark:bg-[#064E3B]/60 border-[#10B981] text-[#047857] dark:text-[#6EE7B7]'
                          : 'bg-[#FFFBEB] dark:bg-[#451A03]/60 border-[#F59E0B] text-[#B45309] dark:text-[#FDE68A]'
                      }`}
                    >
                      <span>
                        {res.coLocated
                          ? isAr
                            ? `📍 جنب بعض في مكان واحد (نطاق ${res.clusterSpanMeters}m) عند X: ${res.clusterCenter.x}, Z: ${res.clusterCenter.z}`
                            : `📍 Right next to each other (${res.clusterSpanMeters}m span) around X: ${res.clusterCenter.x}, Z: ${res.clusterCenter.z}`
                          : isAr
                            ? `↔️ متباعدة بمسافة ${res.clusterSpanMeters}m (أبعد من 280m) حول X: ${res.clusterCenter.x}, Z: ${res.clusterCenter.z}`
                            : `↔️ Spread ${res.clusterSpanMeters}m apart (> 280m) around X: ${res.clusterCenter.x}, Z: ${res.clusterCenter.z}`}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          handleCopy(`center-${res.seed}`, `/tp @s ${res.clusterCenter!.x} ~ ${res.clusterCenter!.z}`)
                        }
                        className="mc-slot px-2 py-1 text-[11px] font-mc-mono text-[#FADB44] hover:text-white cursor-pointer"
                        dir="ltr"
                      >
                        {copiedKey === `center-${res.seed}`
                          ? '✓ Copied /tp'
                          : `/tp @s ${res.clusterCenter.x} ~ ${res.clusterCenter.z}`}
                      </button>
                    </div>
                  )}

                  <p className="text-xs font-medium text-[#333333] dark:text-[#CBD5E1]">
                    {isAr ? res.explanationAr : res.explanationEn}
                  </p>

                  {/* Locations Grid */}
                  {res.locations.length > 0 && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {res.locations.map((loc, idx) => {
                        const tpCmd = `/tp @s ${loc.x} ${loc.y ?? '~'} ${loc.z}`;
                        const copyId = `${res.seed}-loc-${idx}`;
                        return (
                          <div
                            key={copyId}
                            className="p-2.5 bg-[#F5F5F5] dark:bg-[#0F172A] border-2 border-[#D4D4D4] dark:border-[#334155] flex items-center justify-between gap-2 text-xs"
                          >
                            <div className="min-w-0">
                              <div className="font-bold text-[#1E1E1E] dark:text-[#F1F5F9] flex items-center gap-1.5">
                                <MapPin className="w-3.5 h-3.5 text-[#5B8731] shrink-0" />
                                <span className="truncate">{isAr ? loc.labelAr : loc.name}</span>
                              </div>
                              <div className="text-[11px] text-[#555555] dark:text-[#94A3B8] font-mc-mono mt-0.5" dir="ltr">
                                X: {loc.x}, Z: {loc.z} · {loc.distanceToSpawn}m
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() => handleCopy(copyId, tpCmd)}
                              className={`mc-button shrink-0 px-2 py-1 text-[11px] font-mc-mono font-bold text-[#1E1E1E] dark:text-[#E2E8F0] cursor-pointer ${
                                copiedKey === copyId ? 'animate-copy-flash' : ''
                              }`}
                              dir="ltr"
                            >
                              {copiedKey === copyId ? '✓ /tp' : '/tp'}
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {/* Condition Checklist */}
                  <div className="flex flex-wrap gap-1.5">
                    {res.checks.map((c, idx) => (
                      <span
                        key={idx}
                        className={`inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-semibold border ${
                          !c.verified
                            ? 'bg-[#FFFBEB] dark:bg-[#451A03] border-[#F59E0B] text-[#B45309] dark:text-[#FBBF24]'
                            : c.passed
                              ? 'bg-[#ECFDF5] dark:bg-[#064E3B] border-[#10B981] text-[#047857] dark:text-[#34D399]'
                              : 'bg-[#FEF2F2] dark:bg-[#450A0A] border-[#EF4444] text-[#B91C1C] dark:text-[#FCA5A5]'
                        }`}
                      >
                        {c.passed && c.verified ? (
                          <CheckCircle2 className="w-3 h-3 shrink-0" />
                        ) : (
                          <XCircle className="w-3 h-3 shrink-0" />
                        )}
                        <span>{isAr ? c.labelAr : c.labelEn}:</span>
                        <span className="opacity-85">{isAr ? c.detailAr : c.detailEn}</span>
                      </span>
                    ))}
                  </div>

                  {/* Open Map CTA */}
                  <div className="flex items-center justify-between pt-2 border-t-2 border-[#E5E5E5] dark:border-[#334155]">
                    <span className="font-mc-mono text-[11px] font-bold text-[#555555] dark:text-[#94A3B8]" dir="ltr">
                      Spawn: ({res.spawn.x}, {res.spawn.z})
                    </span>
                    <button
                      type="button"
                      onClick={() => onSelectSeed(res.seed, res.version)}
                      className="mc-btn-green px-4 py-1.5 text-xs font-mc-heading uppercase tracking-wider shadow-[2px_2px_0_#000] inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <span>
                        {highlightOnMap
                          ? isAr
                            ? 'افتح الخريطة وميّز المواقع'
                            : 'Open Map & Highlight'
                          : isAr
                            ? 'افتح التحليل الكامل'
                            : 'Open Full Analysis'}
                      </span>
                      {isAr ? <ArrowLeft className="w-3.5 h-3.5" /> : <ArrowRight className="w-3.5 h-3.5" />}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
