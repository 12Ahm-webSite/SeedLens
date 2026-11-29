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
} from 'lucide-react';
import { useLanguage } from '@/context/LanguageContext';
import { SUPPORTED_VERSIONS, getVersionFeatures, validateVersion } from '@/lib/validation';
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
  spawnNear: boolean;
  closeTogether: boolean;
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
    spawnNear: true,
    closeTogether: true,
  },
  {
    id: 'mansion_close',
    ar: '🏰 قصر الغابة + قرية (<1000m)',
    en: '🏰 Mansion + Village (<1000m)',
    structures: ['Woodland Mansion', 'Village'],
    biomes: [],
    maxDistance: 1000,
    spawnNear: true,
    closeTogether: true,
  },
  {
    id: 'trial_ancient',
    ar: '⚔️ غرف محاكمة + مدينة قديمة',
    en: '⚔️ Trial Chambers + Ancient City',
    structures: ['Trial Chambers', 'Ancient City'],
    biomes: [],
    maxDistance: 2000,
    spawnNear: true,
    closeTogether: true,
  },
  {
    id: 'island_village',
    ar: '🏝️ جزيرة نجاة + قرية',
    en: '🏝️ Survival Island + Village',
    structures: ['Village'],
    biomes: ['isolated_island'],
    maxDistance: 2500,
    spawnNear: true,
    closeTogether: false,
  },
  {
    id: 'glitch',
    ar: '🌀 بذرة قلتش نادرة',
    en: '🌀 Rare Glitch Seed',
    structures: [],
    biomes: [],
    maxDistance: 2500,
    spawnNear: false,
    closeTogether: false,
    wantsAnomaly: true,
  },
];

export default function WishlistFinder({
  selectedVersion,
  onVersionChange,
  onSelectSeed,
}: WishlistFinderProps) {
  const { locale, dir } = useLanguage();
  const isAr = locale === 'ar';

  const [edition, setEdition] = useState<MinecraftEdition>('java');
  const [version, setVersion] = useState<string>(() => validateVersion(selectedVersion).version);
  const [selectedStructures, setSelectedStructures] = useState<SupportedStructureId[]>(['Village']);
  const [selectedBiomes, setSelectedBiomes] = useState<SupportedBiomeId[]>(['cherry_grove']);
  const [maxDistance, setMaxDistance] = useState<number>(2000);
  const [mandatoryDistance, setMandatoryDistance] = useState<boolean>(false);
  const [direction, setDirection] = useState<CardinalDirection | 'any'>('any');
  const [spawnNear, setSpawnNear] = useState<boolean>(true);
  const [closeTogether, setCloseTogether] = useState<boolean>(true);
  const [wantsAnomaly, setWantsAnomaly] = useState<boolean>(false);

  const [isSearching, setIsSearching] = useState(false);
  const [progressInfo, setProgressInfo] = useState<{ checked: number; total: number; seed: string }>({
    checked: 0,
    total: 0,
    seed: '',
  });
  const [results, setResults] = useState<SmartSearchCandidateResult[] | null>(null);
  const [searchMeta, setSearchMeta] = useState<{ scanned: number; elapsedMs: number } | null>(null);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const ArrowIcon = dir === 'rtl' ? ArrowLeft : ArrowRight;
  const features = getVersionFeatures(version);

  const isStructureAvailable = (id: SupportedStructureId): boolean => {
    if (id === 'Ancient City') return features.hasAncientCity;
    if (id === 'Trail Ruins') return features.hasTrailRuins;
    if (id === 'Trial Chambers') return features.hasTrialChambers;
    return true;
  };

  const isBiomeAvailable = (id: SupportedBiomeId): boolean => {
    if (id === 'cherry_grove') return features.hasCherryGroves;
    if (id === 'pale_garden') return features.hasPaleGarden;
    return true;
  };

  const handleVersionChange = (nextVer: string) => {
    const resolved = validateVersion(nextVer).version;
    setVersion(resolved);
    const nextFeat = getVersionFeatures(resolved);
    setSelectedStructures((prev) =>
      prev.filter((s) => {
        if (s === 'Ancient City') return nextFeat.hasAncientCity;
        if (s === 'Trail Ruins') return nextFeat.hasTrailRuins;
        if (s === 'Trial Chambers') return nextFeat.hasTrialChambers;
        return true;
      })
    );
    setSelectedBiomes((prev) =>
      prev.filter((b) => {
        if (b === 'cherry_grove') return nextFeat.hasCherryGroves;
        if (b === 'pale_garden') return nextFeat.hasPaleGarden;
        return true;
      })
    );
    if (onVersionChange) onVersionChange(resolved);
  };

  const toggleStructure = (id: SupportedStructureId) => {
    if (!isStructureAvailable(id)) return;
    setSelectedStructures((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const toggleBiome = (id: SupportedBiomeId) => {
    if (!isBiomeAvailable(id)) return;
    setSelectedBiomes((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const applyCombo = (combo: QuickCombo) => {
    setSelectedStructures(combo.structures.filter((s) => isStructureAvailable(s)));
    setSelectedBiomes(combo.biomes.filter((b) => isBiomeAvailable(b)));
    setMaxDistance(combo.maxDistance);
    setMandatoryDistance(combo.maxDistance <= 1000);
    setSpawnNear(combo.spawnNear);
    setCloseTogether(combo.closeTogether);
    setWantsAnomaly(Boolean(combo.wantsAnomaly));
    setDirection('any');
  };

  const handleReset = () => {
    setEdition('java');
    setSelectedStructures([]);
    setSelectedBiomes([]);
    setMaxDistance(2000);
    setMandatoryDistance(false);
    setDirection('any');
    setSpawnNear(true);
    setCloseTogether(false);
    setWantsAnomaly(false);
    setResults(null);
    setSearchError(null);
  };

  const criteria: ParsedSearchCriteria = useMemo(() => {
    const warnings: { ar: string; en: string }[] = [];
    if (edition === 'bedrock' && selectedStructures.length > 0) {
      warnings.push({
        ar: 'ملاحظة فنية لـ Bedrock: التضاريس والبيومات متطابقة 100% مع Java، لكن إحداثيات الهياكل تختلف وتُوسم كـ غير محققة لـ Bedrock.',
        en: 'Bedrock accuracy note: Terrain/biomes have 100% parity with Java, while structure coordinates differ and will be marked unverified for Bedrock.',
      });
    }

    let presetHint: ParsedSearchCriteria['presetHint'];
    if (wantsAnomaly) presetHint = 'glitch_hunter';
    else if (selectedBiomes.includes('cherry_grove')) presetHint = 'aesthetic_creator';
    else if (selectedBiomes.includes('isolated_island')) presetHint = 'castaway_survivor';
    else if (selectedBiomes.includes('prime_building_basin')) presetHint = 'mega_builder';
    else if (selectedStructures.some((s) => s === 'Trial Chambers' || s === 'Ancient City')) presetHint = 'dungeon_raider';
    else if (selectedStructures.includes('Village')) presetHint = 'economy_mogul';

    return {
      rawPrompt: 'checkbox-builder',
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
      spawnRadius: maxDistance <= 1200 ? maxDistance : 800,
      closeTogether,
      maxDistance,
      wantsAnomaly,
      presetHint,
      unsupportedMentions: [],
      clarifications: [],
      warnings,
    };
  }, [edition, version, selectedStructures, selectedBiomes, maxDistance, mandatoryDistance, direction, spawnNear, closeTogether, wantsAnomaly]);

  const hasSelection = selectedStructures.length > 0 || selectedBiomes.length > 0 || wantsAnomaly;

  const copyValue = (key: string, val: string) => {
    navigator.clipboard.writeText(val);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 1800);
  };

  const handleStartSearch = async () => {
    if (!hasSelection) return;
    setIsSearching(true);
    setSearchError(null);
    setResults(null);
    setProgressInfo({ checked: 0, total: 14, seed: '' });

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const out = await executeSmartSeedSearch(
        criteria,
        (checked, total, seed) => setProgressInfo({ checked, total, seed }),
        controller.signal
      );
      setResults(out.results);
      setSearchMeta({ scanned: out.seedsScanned, elapsedMs: out.elapsedMs });
    } catch (err) {
      setSearchError(err instanceof Error ? err.message : 'Search failed.');
    } finally {
      abortRef.current = null;
      setIsSearching(false);
    }
  };

  const handleCancelSearch = () => {
    if (abortRef.current) {
      abortRef.current.abort();
      abortRef.current = null;
    }
    setIsSearching(false);
  };

  const formatDirectionLabel = (d: string) => {
    const map: Record<string, { ar: string; en: string }> = {
      north: { ar: 'شمال', en: 'North' },
      south: { ar: 'جنوب', en: 'South' },
      east: { ar: 'شرق', en: 'East' },
      west: { ar: 'غرب', en: 'West' },
    };
    return map[d]?.[isAr ? 'ar' : 'en'] || d;
  };

  const tierBadgeStyle = (tier: SmartSearchCandidateResult['matchTier']) => {
    if (tier === 'Exact Match') return 'bg-[#5B8731] text-white border-[#89BD44]';
    if (tier === 'Strong Match') return 'bg-[#0284C7] text-white border-[#38BDF8]';
    return 'bg-[#D97706] text-white border-[#FBBF24]';
  };

  return (
    <div className="w-full mc-gui-panel p-4 sm:p-6 space-y-5 shadow-[3px_3px_0_#000000]">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-[#7B7B7B]/40">
        <div>
          <div className="flex items-center gap-2">
            <Sparkles className="w-5 h-5 text-[#FADB44]" />
            <h2 className="font-mc-heading text-lg font-bold text-[#1E1E1E] dark:text-[#F1F5F9]">
              {isAr ? 'مكتشف البذور الذكي — حدد خياراتك' : 'Smart Seed Discovery — Pick Your Checkboxes'}
            </h2>
          </div>
          <p className="text-xs text-[#555555] dark:text-[#94A3B8] mt-1 font-medium">
            {isAr
              ? 'اختر الهياكل والبيومات والمسافة عبر مربعات الاختيار واضغط بحث ليخرج لك المحرك بذوراً حقيقية مُتحقَّقاً منها.'
              : 'Check the structures, biomes, and distance limits you want — then search for real engine-verified seeds.'}
          </p>
        </div>

        <button
          type="button"
          onClick={handleReset}
          className="mc-button px-3 py-1.5 font-mc-mono text-xs font-bold flex items-center gap-1.5 self-start sm:self-auto cursor-pointer"
        >
          <RotateCcw className="w-3.5 h-3.5 text-[#D97706]" />
          <span>{isAr ? 'مسح الاختيارات' : 'Reset'}</span>
        </button>
      </div>

      {/* Quick Combos */}
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="text-[11px] font-mc-mono font-bold text-[#555555] dark:text-[#94A3B8] me-1">
          {isAr ? 'اختيارات جاهزة:' : 'Quick Combos:'}
        </span>
        {QUICK_COMBOS.map((combo) => (
          <button
            key={combo.id}
            type="button"
            onClick={() => applyCombo(combo)}
            className="mc-button px-2.5 py-1 text-[11px] font-bold text-[#222] dark:text-[#CBD5E1] cursor-pointer"
          >
            {isAr ? combo.ar : combo.en}
          </button>
        ))}
      </div>

      {/* Row 1: Edition, Version, Direction, Distance */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 bg-[#D2D2D2] dark:bg-[#14171F] p-3.5 border border-[#7B7B7B]/40 text-xs font-mc-mono">
        <div>
          <label className="block font-bold mb-1 text-[#333] dark:text-[#CBD5E1]">
            {isAr ? '1. النسخة (Edition)' : '1. Edition'}
          </label>
          <select
            value={edition}
            onChange={(e) => setEdition(e.target.value as MinecraftEdition)}
            className="w-full bg-white dark:bg-[#1E212B] border border-[#7B7B7B] px-2.5 py-1.5 font-bold"
          >
            <option value="java">Java Edition</option>
            <option value="bedrock">Bedrock (Biomes Parity)</option>
          </select>
        </div>

        <div>
          <label className="block font-bold mb-1 text-[#333] dark:text-[#CBD5E1]">
            {isAr ? '2. الإصدار (Version)' : '2. Version'}
          </label>
          <select
            value={version}
            onChange={(e) => handleVersionChange(e.target.value)}
            className="w-full bg-white dark:bg-[#1E212B] border border-[#7B7B7B] px-2.5 py-1.5 font-bold"
          >
            {SUPPORTED_VERSIONS.map((v) => (
              <option key={v} value={v}>{v}</option>
            ))}
          </select>
        </div>

        <div>
          <label className="block font-bold mb-1 text-[#333] dark:text-[#CBD5E1]">
            {isAr ? '3. الاتجاه من البداية' : '3. Direction'}
          </label>
          <select
            value={direction}
            onChange={(e) => setDirection(e.target.value as CardinalDirection | 'any')}
            className="w-full bg-white dark:bg-[#1E212B] border border-[#7B7B7B] px-2.5 py-1.5 font-bold"
          >
            <option value="any">{isAr ? 'أي اتجاه' : 'Any Direction'}</option>
            <option value="north">{isAr ? 'شمال (North)' : 'North'}</option>
            <option value="south">{isAr ? 'جنوب (South)' : 'South'}</option>
            <option value="east">{isAr ? 'شرق (East)' : 'East'}</option>
            <option value="west">{isAr ? 'غرب (West)' : 'West'}</option>
          </select>
        </div>

        <div>
          <label className="block font-bold mb-1 text-[#333] dark:text-[#CBD5E1]">
            {isAr ? `4. أقصى مسافة: ${maxDistance}m` : `4. Max Distance: ${maxDistance}m`}
          </label>
          <input
            type="range"
            min={500}
            max={4500}
            step={250}
            value={maxDistance}
            onChange={(e) => setMaxDistance(Number(e.target.value))}
            className="w-full accent-[#5B8731] mt-1.5 cursor-pointer"
          />
        </div>
      </div>

      {/* Row 2: Structures Checkboxes */}
      <div className="space-y-2">
        <div className="text-xs font-mc-heading font-bold text-[#1E1E1E] dark:text-[#F1F5F9]">
          {isAr ? '🏛️ الهياكل المطلوبة (اختر واحداً أو أكثر):' : '🏛️ Required Structures (Select one or more):'}
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2 text-xs font-mc-mono">
          {STRUCTURE_CATALOG.map((st) => {
            const available = isStructureAvailable(st.id);
            const checked = selectedStructures.includes(st.id);
            return (
              <label
                key={st.id}
                className={`flex items-center gap-2 p-2 border select-none transition-colors ${
                  !available
                    ? 'opacity-45 cursor-not-allowed bg-black/10 border-[#666]/30'
                    : checked
                      ? 'bg-[#5B8731]/20 border-[#5B8731] text-[#1E1E1E] dark:text-[#F1F5F9] font-bold cursor-pointer'
                      : 'bg-[#E5E5E5] dark:bg-[#191C24] border-[#7B7B7B]/40 text-[#333] dark:text-[#CBD5E1] hover:border-[#5B8731] cursor-pointer'
                }`}
              >
                <input
                  type="checkbox"
                  checked={checked}
                  disabled={!available}
                  onChange={() => toggleStructure(st.id)}
                  className="accent-[#5B8731] w-3.5 h-3.5 shrink-0"
                />
                <span className="truncate">
                  {isAr ? st.ar : st.en}
                  {!available && st.minVersion ? ` (${st.minVersion}+)` : ''}
                </span>
              </label>
            );
          })}
        </div>
      </div>

      {/* Row 3: Biomes & Landmarks Checkboxes */}
      <div className="space-y-2">
        <div className="text-xs font-mc-heading font-bold text-[#1E1E1E] dark:text-[#F1F5F9]">
          {isAr ? '🌸 البيومات والمعالم الطبيعية:' : '🌸 Biomes & Natural Landmarks:'}
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2 text-xs font-mc-mono">
          {BIOME_CATALOG.map((bm) => {
            const available = isBiomeAvailable(bm.id);
            const checked = selectedBiomes.includes(bm.id);
            return (
              <label
                key={bm.id}
                className={`flex items-center gap-2 p-2 border select-none transition-colors ${
                  !available
                    ? 'opacity-45 cursor-not-allowed bg-black/10 border-[#666]/30'
                    : checked
                      ? 'bg-[#BE185D]/20 border-[#EC4899] text-[#1E1E1E] dark:text-[#F1F5F9] font-bold cursor-pointer'
                      : 'bg-[#E5E5E5] dark:bg-[#191C24] border-[#7B7B7B]/40 text-[#333] dark:text-[#CBD5E1] hover:border-[#EC4899] cursor-pointer'
                }`}
              >
                <input
                  type="checkbox"
                  checked={checked}
                  disabled={!available}
                  onChange={() => toggleBiome(bm.id)}
                  className="accent-[#EC4899] w-3.5 h-3.5 shrink-0"
                />
                <span className="truncate">
                  {isAr ? bm.ar : bm.en}
                  {!available && bm.minVersion ? ` (${bm.minVersion}+)` : ''}
                </span>
              </label>
            );
          })}
        </div>
      </div>

      {/* Row 4: Extra Preferences Checkboxes */}
      <div className="flex flex-wrap gap-3 text-xs font-mc-mono pt-1">
        <label className="flex items-center gap-2 px-2.5 py-1.5 bg-[#E5E5E5] dark:bg-[#191C24] border border-[#7B7B7B]/40 cursor-pointer">
          <input type="checkbox" checked={spawnNear} onChange={(e) => setSpawnNear(e.target.checked)} className="accent-[#5B8731]" />
          <span>{isAr ? 'قريب من نقطة البداية (Spawn)' : 'Close to Spawn'}</span>
        </label>

        <label className="flex items-center gap-2 px-2.5 py-1.5 bg-[#E5E5E5] dark:bg-[#191C24] border border-[#7B7B7B]/40 cursor-pointer">
          <input type="checkbox" checked={closeTogether} onChange={(e) => setCloseTogether(e.target.checked)} className="accent-[#5B8731]" />
          <span>{isAr ? 'مواقع متقاربة مع بعض' : 'All locations close together'}</span>
        </label>

        <label className="flex items-center gap-2 px-2.5 py-1.5 bg-[#E5E5E5] dark:bg-[#191C24] border border-[#7B7B7B]/40 cursor-pointer">
          <input type="checkbox" checked={mandatoryDistance} onChange={(e) => setMandatoryDistance(e.target.checked)} className="accent-[#D97706]" />
          <span>{isAr ? 'المسافة شرط إلزامي صارم' : 'Strict distance filter'}</span>
        </label>

        <label className="flex items-center gap-2 px-2.5 py-1.5 bg-[#E5E5E5] dark:bg-[#191C24] border border-[#7B7B7B]/40 cursor-pointer">
          <input type="checkbox" checked={wantsAnomaly} onChange={(e) => setWantsAnomaly(e.target.checked)} className="accent-[#9333EA]" />
          <span>{isAr ? '🌀 بحث عن بذور قلتشات وخوارق' : '🌀 Glitch / Worldgen Anomaly'}</span>
        </label>
      </div>

      {/* Technical Warnings */}
      {criteria.warnings.length > 0 && (
        <div className="p-3 bg-[#FEF3C7] dark:bg-[#451A03]/60 border border-[#D97706]/50 space-y-1 text-xs font-mc-mono">
          {criteria.warnings.map((w, idx) => (
            <div key={idx} className="flex items-start gap-2 text-[#92400E] dark:text-[#FDE68A]">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-[#D97706]" />
              <span>{isAr ? w.ar : w.en}</span>
            </div>
          ))}
        </div>
      )}

      {/* Search Action Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[#7B7B7B]/30">
        <div className="text-xs font-mc-mono text-[#555] dark:text-[#94A3B8]">
          {hasSelection ? (
            <span>
              {isAr
                ? `المحدد: ${selectedStructures.length} هياكل · ${selectedBiomes.length} بيوم · ${edition.toUpperCase()} ${version} (≤ ${maxDistance}m)`
                : `Selected: ${selectedStructures.length} structures · ${selectedBiomes.length} biomes · ${edition.toUpperCase()} ${version} (≤ ${maxDistance}m)`}
            </span>
          ) : (
            <span className="text-[#D97706] font-bold">
              {isAr ? '⚠️ اختر هيكلاً أو بيوماً واحداً على الأقل لبدء البحث' : '⚠️ Select at least one structure, biome, or glitch'}
            </span>
          )}
        </div>

        <button
          type="button"
          onClick={handleStartSearch}
          disabled={!hasSelection || isSearching}
          className="mc-btn-green px-6 py-2.5 font-mc-heading text-xs sm:text-sm font-bold flex items-center gap-2 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
        >
          {isSearching ? <Loader2 className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4" />}
          <span>{isSearching ? (isAr ? 'جاري الفحص والتحقق...' : 'Verifying...') : (isAr ? 'بحث واستخراج البذور الموثقة' : 'Search Verified Seeds')}</span>
        </button>
      </div>

      {/* Live Progress */}
      {isSearching && (
        <div className="animate-mc-pop p-4 bg-[#E0E0E0] dark:bg-[#14171F] border border-[#5B8731] space-y-2 font-mc-mono text-xs">
          <div className="flex items-center justify-between">
            <span className="font-bold text-[#5B8731] dark:text-[#84CC16]">
              {isAr
                ? `جاري التحقق عبر Cubiomes (${progressInfo.checked}/${progressInfo.total || '...'})`
                : `Verifying via Cubiomes (${progressInfo.checked}/${progressInfo.total || '...'})`}
            </span>
            <button
              type="button"
              onClick={handleCancelSearch}
              className="mc-button px-2.5 py-0.5 text-[11px] text-[#B91C1C] font-bold cursor-pointer"
            >
              {isAr ? 'إلغاء' : 'Cancel'}
            </button>
          </div>
          <div className="w-full h-2 bg-black/20 overflow-hidden">
            <div
              className="h-full bg-[#5B8731] transition-all duration-200"
              style={{
                width: `${progressInfo.total > 0 ? Math.min(100, Math.round((progressInfo.checked / progressInfo.total) * 100)) : 15}%`,
              }}
            />
          </div>
        </div>
      )}

      {/* Results */}
      {!isSearching && results !== null && (
        <div className="space-y-4">
          <div className="text-xs font-mc-mono font-bold text-[#1E1E1E] dark:text-[#F1F5F9] pb-2 border-b border-[#7B7B7B]/30">
            {isAr
              ? `تم فحص ${searchMeta?.scanned ?? 0} بذور مرشحة والتحقق منها في ${searchMeta?.elapsedMs ?? 0}ms:`
              : `Verified ${searchMeta?.scanned ?? 0} candidate seeds in ${searchMeta?.elapsedMs ?? 0}ms:`}
          </div>

          {searchError && (
            <div className="p-3 bg-[#7A1E11] text-white font-mc-mono text-xs">
              ⚠️ {searchError}
            </div>
          )}

          {results.length === 0 ? (
            <div className="p-6 text-center bg-[#D8D8D8] dark:bg-[#14171F] border border-dashed border-[#7B7B7B] space-y-2 font-mc-mono text-xs">
              <ShieldAlert className="w-7 h-7 text-[#D97706] mx-auto" />
              <div className="font-bold text-[#1E1E1E] dark:text-[#F1F5F9]">
                {isAr
                  ? 'لم نعثر على بذرة تطابق هذه المربعات مجتمعة في الفحص الحالي.'
                  : 'No seed matched all checked requirements in this scan.'}
              </div>
              <p className="text-[#666] dark:text-[#94A3B8]">
                {isAr
                  ? 'جرّب توسيع المسافة أو تقليل الشروط ثم اضغط بحث من جديد.'
                  : 'Try increasing max distance or unchecking a strict filter.'}
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              {results.map((res, idx) => (
                <div
                  key={res.seed}
                  className="animate-mc-pop bg-[#DCDCDC] dark:bg-[#161922] border-2 border-[#7B7B7B] dark:border-[#333842] p-4 space-y-3 shadow-[2px_2px_0_rgba(0,0,0,0.3)]"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[#7B7B7B]/25">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mc-mono text-xs font-bold text-[#777] dark:text-[#94A3B8]">#{idx + 1}</span>
                      <span className={`px-2 py-0.5 text-[11px] font-mc-mono font-bold border ${tierBadgeStyle(res.matchTier)}`}>
                        {res.matchTier} · {res.matchPercent}%
                      </span>
                      <span className="px-2 py-0.5 text-[11px] font-mc-mono bg-black/15 dark:bg-white/10 font-bold">
                        {res.edition === 'bedrock' ? 'Bedrock (Parity)' : 'Java'} {res.version}
                      </span>
                    </div>

                    <div className="flex items-center gap-2">
                      <code className="px-2.5 py-1 bg-[#1E1E1E] text-[#FADB44] font-mc-mono text-xs font-bold" dir="ltr">
                        {res.seed}
                      </code>
                      <button
                        type="button"
                        onClick={() => copyValue(`seed-${res.seed}`, res.seed)}
                        className={`mc-button px-2 py-1 text-[11px] font-bold flex items-center gap-1 cursor-pointer ${
                          copiedKey === `seed-${res.seed}` ? 'animate-copy-flash text-[#17B85E]' : ''
                        }`}
                      >
                        {copiedKey === `seed-${res.seed}` ? <Check className="w-3.5 h-3.5 text-[#17B85E]" /> : <Copy className="w-3.5 h-3.5" />}
                        <span>{copiedKey === `seed-${res.seed}` ? (isAr ? 'نُسخ' : 'Copied') : (isAr ? 'نسخ' : 'Copy')}</span>
                      </button>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="font-medium text-[#222] dark:text-[#E2E8F0]">
                      {isAr ? res.explanationAr : res.explanationEn}
                    </span>
                    <span className="font-mc-mono text-[11px] font-bold text-[#5B8731]" dir="ltr">
                      Spawn: X: {res.spawn.x} | Z: {res.spawn.z}
                    </span>
                  </div>

                  {res.locations.length > 0 && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 font-mc-mono text-[11px]">
                      {res.locations.map((loc, lIdx) => {
                        const tp = loc.y ? `/tp ${loc.x} ${loc.y} ${loc.z}` : `/tp ${loc.x} ~ ${loc.z}`;
                        const k = `tp-${res.seed}-${lIdx}`;
                        return (
                          <div
                            key={k}
                            className="p-2 bg-[#EAEAEA] dark:bg-[#11131A] border border-[#7B7B7B]/30 flex flex-col justify-between gap-1.5"
                          >
                            <div className="flex items-center justify-between gap-1">
                              <span className="font-bold text-[#1E1E1E] dark:text-[#F1F5F9]">
                                {loc.kind === 'biome' ? '🌸 ' : '🏛️ '}
                                {isAr ? loc.labelAr : loc.name}
                              </span>
                              <span className={loc.satisfied ? 'text-[#17B85E] font-bold' : 'text-[#D97706] font-bold'}>
                                {loc.distanceToSpawn}m
                              </span>
                            </div>
                            <div className="flex items-center justify-between gap-1 text-[10px] text-[#666] dark:text-[#94A3B8]">
                              <span dir="ltr">X:{loc.x} {loc.y ? `Y:${loc.y} ` : ''}Z:{loc.z}</span>
                              <span>{formatDirectionLabel(loc.direction)}</span>
                            </div>
                            <button
                              type="button"
                              onClick={() => copyValue(k, tp)}
                              className={`mc-button px-2 py-0.5 text-[10px] font-bold flex items-center justify-between cursor-pointer ${
                                copiedKey === k ? 'animate-copy-flash text-[#17B85E]' : ''
                              }`}
                            >
                              <span dir="ltr">{tp}</span>
                              {copiedKey === k ? <Check className="w-3 h-3 text-[#17B85E]" /> : <Copy className="w-3 h-3 opacity-70" />}
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  <div className="flex flex-wrap gap-2 text-[10px] font-mc-mono pt-1">
                    {res.checks.map((chk, cIdx) => (
                      <span
                        key={cIdx}
                        className={`px-2 py-0.5 border inline-flex items-center gap-1 ${
                          chk.passed && chk.verified
                            ? 'bg-[#5B8731]/15 border-[#5B8731]/40 text-[#3E651E] dark:text-[#84CC16]'
                            : chk.partial
                              ? 'bg-[#D97706]/15 border-[#D97706]/40 text-[#92400E] dark:text-[#FBBF24]'
                              : 'bg-[#7A1E11]/15 border-[#7A1E11]/40 text-[#991B1B] dark:text-[#F87171]'
                        }`}
                      >
                        {chk.passed && chk.verified ? <CheckCircle2 className="w-3 h-3" /> : <XCircle className="w-3 h-3" />}
                        <span>{isAr ? chk.labelAr : chk.labelEn}: {isAr ? chk.detailAr : chk.detailEn}</span>
                      </span>
                    ))}
                  </div>

                  <div className="pt-1 flex justify-end">
                    <button
                      type="button"
                      onClick={() => onSelectSeed(res.seed, res.version)}
                      className="mc-btn-green px-3.5 py-1.5 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                    >
                      <MapPin className="w-3.5 h-3.5" />
                      <span>{isAr ? 'فتح الخريطة التفاعلية والتحليل الكامل' : 'Open Interactive Map & Full Analysis'}</span>
                      <ArrowIcon className="w-3.5 h-3.5" />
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
