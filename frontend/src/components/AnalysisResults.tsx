'use client';

import React, { useState, useMemo, useCallback } from 'react';
import type { AnalyzeSuccessResponse, Cluster, LandmarkSpot } from '@/types/seedlens';
import ClusterCard from '@/components/ClusterCard';
import LandmarkCard from '@/components/LandmarkCard';
import ClusterDetailsModal from '@/components/ClusterDetailsModal';
import SeedMap from '@/components/SeedMap';
import EmptyState from '@/components/EmptyState';
import AnomalyBanner from '@/components/AnomalyBanner';
import EndPortalFrameGrid from '@/components/EndPortalFrameGrid';
import { analyzeSeed } from '@/lib/api';
import { useLanguage } from '@/context/LanguageContext';
import {
  Copy,
  Check,
  ArrowUpDown,
  Filter,
  Map as MapIcon,
  LayoutGrid,
  Columns,
  Share2,
  Compass,
  Sparkles,
  Globe,
  Mountain,
  Trees,
  Castle,
  Camera,
  Waves,
  MapPin,
  Bookmark,
  BookmarkCheck,
  Flame,
  Eye,
  Loader2,
} from 'lucide-react';
import WaypointsModal from '@/components/WaypointsModal';
import PostcardModal from '@/components/PostcardModal';
import { isBookmarked, saveBookmark, removeBookmark } from '@/lib/bookmarks';
import { resolveCanonicalSeedString } from '@/lib/validation';
import communitySeedsData from '@/data/community_seeds.json';

interface AnalysisResultsProps {
  data: AnalyzeSuccessResponse;
  onTryAnotherSeed?: () => void;
  onUpdateResults?: (updated: AnalyzeSuccessResponse) => void;
  edition?: 'java' | 'bedrock';
}

type SortOption =
  | 'default'
  | 'spawn_asc'
  | 'count_desc'
  | 'diameter_asc'
  | 'density_desc';

type ViewMode = 'split' | 'cards' | 'map';

export default function AnalysisResults({
  data,
  onTryAnotherSeed,
  onUpdateResults,
  edition = 'java',
}: AnalysisResultsProps) {
  const { t, locale, translateCategory } = useLanguage();
  const [copiedSeed, setCopiedSeed] = useState(false);
  const [copiedShare, setCopiedShare] = useState(false);
  const [selectedClusterId, setSelectedClusterId] = useState<number | null>(null);
  const [selectedLandmarkId, setSelectedLandmarkId] = useState<number | null>(null);

  const { minecraft_version, summary, clusters, search, discovery, landmarks, anomalies, nether, strongholds } = data;
  const canonicalSeed = resolveCanonicalSeedString(data);

  const getPreferredDefaultTab = (): 'clusters' | 'landmarks' | 'all' | 'nether' => {
    if (clusters.length === 0) return 'landmarks';
    const topLm = landmarks?.spots?.[0];
    if (topLm && topLm.scenic_score >= 94 && topLm.distance_to_spawn <= 650) {
      return 'all';
    }
    return 'clusters';
  };

  const [activeMainTab, setActiveMainTab] = useState<'clusters' | 'landmarks' | 'all' | 'nether'>(
    getPreferredDefaultTab
  );
  const [userCoordX, setUserCoordX] = useState<string>(() => String(data.world_spawn?.x ?? 0));
  const [userCoordZ, setUserCoordZ] = useState<string>(() => String(data.world_spawn?.z ?? 0));
  const [userCoordDim, setUserCoordDim] = useState<'overworld' | 'nether'>('overworld');
  const [activeCategory, setActiveCategory] = useState<string>('All');
  const [activeLandmarkCategory, setActiveLandmarkCategory] = useState<string>('All');
  const [sortBy, setSortBy] = useState<SortOption>('default');
  const [modalCluster, setModalCluster] = useState<Cluster | null>(null);
  const [viewMode, setViewMode] = useState<ViewMode>('split');
  const [showWaypointsModal, setShowWaypointsModal] = useState(false);
  const [showPostcardModal, setShowPostcardModal] = useState(false);
  const [bookmarked, setBookmarked] = useState<boolean>(false);
  const [copiedHighlightTp, setCopiedHighlightTp] = useState<string | null>(null);
  const [isDeepScanningPortals, setIsDeepScanningPortals] = useState<boolean>(false);
  const [deepScanError, setDeepScanError] = useState<string | null>(null);
  const [showAllStrongholds, setShowAllStrongholds] = useState<boolean>(false);

  React.useEffect(() => {
    setBookmarked(isBookmarked(canonicalSeed));
    setActiveMainTab(getPreferredDefaultTab());
    setActiveCategory('All');
    setActiveLandmarkCategory('All');
    setSelectedClusterId(null);
    setSelectedLandmarkId(null);
    setUserCoordX(String(data.world_spawn?.x ?? 0));
    setUserCoordZ(String(data.world_spawn?.z ?? 0));
    setDeepScanError(null);
    setShowAllStrongholds(false);
  }, [canonicalSeed, minecraft_version]);

  const sortedStrongholds = useMemo(() => {
    const list = [...(strongholds?.structures ?? [])];
    list.sort((a, b) => {
      const aAct = a.portal?.is_activated ? 1 : 0;
      const bAct = b.portal?.is_activated ? 1 : 0;
      if (bAct !== aAct) return bAct - aAct;
      const aEyes = a.portal?.eye_count ?? -1;
      const bEyes = b.portal?.eye_count ?? -1;
      if (bEyes !== aEyes) return bEyes - aEyes;
      return a.distance_to_spawn - b.distance_to_spawn;
    });
    return list;
  }, [strongholds]);

  const activatedPortalCount = useMemo(
    () => sortedStrongholds.filter((s) => s.portal?.is_activated).length,
    [sortedStrongholds]
  );

  const handleDeepScanStrongholds = async () => {
    if (isDeepScanningPortals || edition === 'bedrock') return;
    setIsDeepScanningPortals(true);
    setDeepScanError(null);
    try {
      const updated = await analyzeSeed({
        seed: canonicalSeed,
        version: minecraft_version,
        edition,
        scanAllStrongholds: true,
      });
      if (updated && updated.strongholds) {
        onUpdateResults?.(updated);
      }
    } catch (err) {
      setDeepScanError(err instanceof Error ? err.message : 'Scan failed');
    } finally {
      setIsDeepScanningPortals(false);
    }
  };

  const handleToggleBookmark = () => {
    if (bookmarked) {
      removeBookmark(canonicalSeed);
      setBookmarked(false);
    } else {
      const topLm = landmarks?.spots?.[0];
      saveBookmark({
        seed: canonicalSeed,
        version: minecraft_version,
        edition: edition,
        highlight: topLm ? (locale === 'ar' ? topLm.name_ar : topLm.name_en) : undefined,
        scenicScore: topLm?.scenic_score,
        buildingScore: topLm?.building_score,
        clusterCount: clusters.length,
      });
      setBookmarked(true);
    }
  };

  const handleMapSelectCluster = useCallback((id: number) => {
    setSelectedClusterId(id);
    const el = document.getElementById(`cluster-card-${id}`);
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, []);

  const handleMapSelectLandmark = useCallback((id: number) => {
    setSelectedLandmarkId(id);
    setActiveMainTab((prev) => (prev !== 'all' ? 'landmarks' : prev));
    const el = document.getElementById(`landmark-card-${id}`);
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, []);

  const copySeedToClipboard = () => {
    navigator.clipboard.writeText(canonicalSeed);
    setCopiedSeed(true);
    setTimeout(() => setCopiedSeed(false), 2000);
  };

  const handleShare = () => {
    const url = `${window.location.origin}${window.location.pathname}?seed=${encodeURIComponent(canonicalSeed)}&version=${encodeURIComponent(minecraft_version)}`;
    navigator.clipboard.writeText(url);
    setCopiedShare(true);
    setTimeout(() => setCopiedShare(false), 2000);
  };

  // Discover all distinct cluster categories
  const availableCategories = useMemo(() => {
    const cats = new Set<string>();
    clusters.forEach((c) => {
      c.categories.forEach((cat) => cats.add(cat));
    });
    return Array.from(cats);
  }, [clusters]);

  // Discover all distinct landmark categories
  const availableLandmarkCategories = useMemo(() => {
    if (!landmarks?.spots) return [];
    const cats = new Set<string>();
    landmarks.spots.forEach((l) => cats.add(l.category));
    return Array.from(cats);
  }, [landmarks]);

  // Filter & Sort clusters
  const filteredAndSortedClusters = useMemo(() => {
    let list = [...clusters];

    if (activeCategory !== 'All') {
      list = list.filter((c) => c.categories.includes(activeCategory));
    }

    switch (sortBy) {
      case 'spawn_asc':
        list.sort((a, b) => a.cluster.nearest_spawn - b.cluster.nearest_spawn);
        break;
      case 'count_desc':
        list.sort((a, b) => b.cluster.count - a.cluster.count);
        break;
      case 'diameter_asc':
        list.sort((a, b) => a.cluster.diameter - b.cluster.diameter);
        break;
      case 'density_desc':
        list.sort((a, b) => b.cluster.density - a.cluster.density);
        break;
      case 'default':
      default:
        break;
    }

    return list;
  }, [clusters, activeCategory, sortBy]);

  // Filter landmarks
  const filteredLandmarks = useMemo(() => {
    if (!landmarks?.spots) return [];
    let list = [...landmarks.spots];
    if (activeLandmarkCategory !== 'All') {
      list = list.filter((l) => l.category === activeLandmarkCategory);
    }
    return list;
  }, [landmarks, activeLandmarkCategory]);

  const hasNoContent =
    clusters.length === 0 && (!landmarks?.spots || landmarks.spots.length === 0);

  if (hasNoContent) {
    return (
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-4">
        <EmptyState
          seed={canonicalSeed}
          totalClusters={summary.total_clusters}
          onTryAnother={onTryAnotherSeed}
        />
      </section>
    );
  }

  const handleSelectCluster = (cluster: Cluster) => {
    setSelectedClusterId(cluster.id);
    const cardEl = document.getElementById(`cluster-card-${cluster.id}`);
    if (cardEl && viewMode !== 'map') {
      cardEl.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  };

  const handleSelectLandmark = (landmarkId: number) => {
    setSelectedLandmarkId(landmarkId);
    const cardEl = document.getElementById(`landmark-card-${landmarkId}`);
    if (cardEl && viewMode !== 'map') {
      cardEl.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  };

  const getLandmarkCategoryLabel = (category: string) => {
    switch (category) {
      case 'cherry_caldera':
        return locale === 'ar' ? 'فوهة كرز جبلية' : 'Cherry Caldera';
      case 'cherry_grove':
        return locale === 'ar' ? 'بستان كرز' : 'Cherry Grove';
      case 'deep_chasm_lake':
        return locale === 'ar' ? 'فوهة وبحيرة عميقة' : 'Caldera Lake & Chasm';
      case 'mountain_crater':
        return locale === 'ar' ? 'فوهة جبلية' : 'Mountain Crater';
      case 'epic_clifftop':
        return locale === 'ar' ? 'جرف بانورامي' : 'Epic Clifftop';
      case 'prime_building_basin':
        return locale === 'ar' ? 'حوض بناء مستوٍ' : 'Building Basin';
      case 'isolated_island':
        return locale === 'ar' ? 'جزيرة نجاة' : 'Survival Island';
      case 'pale_garden':
        return locale === 'ar' ? 'حديقة شاحبة' : 'Pale Garden';
      default:
        return category.replace(/_/g, ' ');
    }
  };

  const curatedSeedInfo = useMemo(
    () => communitySeedsData.find((c) => c.seed === canonicalSeed) || null,
    [canonicalSeed]
  );

  const keyNearbyStructures = useMemo(() => {
    const picked: { type: string; x: number; z: number; dist: number; labelAr: string; extra?: string }[] = [];
    if (strongholds?.structures?.[0]) {
      const sh = sortedStrongholds[0] || strongholds.structures[0];
      picked.push({
        type: 'Stronghold',
        x: sh.portal?.found ? sh.portal.portal_x : sh.x,
        z: sh.portal?.found ? sh.portal.portal_z : sh.z,
        dist: Math.round(sh.distance_to_spawn),
        labelAr: 'بوابة الإند',
        extra: sh.portal?.found ? `${sh.portal.eye_count}/12` : undefined,
      });
    }
    if (!discovery?.structures) return picked;
    const priorityTypes = [
      'Woodland Mansion',
      'Ancient City',
      'Trial Chambers',
      'Abandoned Camp',
      'Village',
      'Pillager Outpost',
      'Ocean Monument',
    ];
    const labelMap: Record<string, string> = {
      'Woodland Mansion': 'قصر الغابة',
      'Ancient City': 'مدينة قديمة',
      'Trial Chambers': 'غرف محاكمة',
      'Abandoned Camp': 'مخيم مهجور',
      'Village': 'قرية',
      'Pillager Outpost': 'مخفر اللصوص',
      'Ocean Monument': 'معبد المحيط',
    };
    for (const pType of priorityTypes) {
      const matches = discovery.structures
        .filter((s) => s.type === pType && s.viability_status !== 'terrain_unlikely')
        .sort((a, b) => a.distance_to_spawn - b.distance_to_spawn);
      if (matches.length > 0 && matches[0].distance_to_spawn <= 1600) {
        picked.push({
          type: pType,
          x: matches[0].x,
          z: matches[0].z,
          dist: Math.round(matches[0].distance_to_spawn),
          labelAr: labelMap[pType] || pType,
        });
      }
    }
    return picked.slice(0, 4);
  }, [discovery, strongholds, sortedStrongholds]);

  const seedStrengthBonusNote = useMemo(() => {
    const notesAr: string[] = [];
    const notesEn: string[] = [];
    let minVillageDist = Infinity;
    let closeAncientCities = 0;

    for (const c of clusters) {
      for (const s of c.structures || []) {
        if (s.type === 'Village' && s.distance_to_spawn <= 700 && s.distance_to_spawn < minVillageDist) {
          minVillageDist = s.distance_to_spawn;
        }
        if (s.type === 'Ancient City' && s.distance_to_spawn <= 500) {
          closeAncientCities++;
        }
      }
    }

    if (minVillageDist < Infinity) {
      notesAr.push(`أقرب قرية على بُعد ${Math.round(minVillageDist)}م`);
      notesEn.push(`Village ${Math.round(minVillageDist)}m from spawn`);
    }
    if (closeAncientCities > 0) {
      notesAr.push(closeAncientCities === 1 ? 'مدينة قديمة قرب البداية' : `${closeAncientCities} مدن قديمة قرب البداية`);
      notesEn.push(`${closeAncientCities} Ancient ${closeAncientCities === 1 ? 'City' : 'Cities'} near spawn`);
    }

    if (notesAr.length === 0) return null;
    return locale === 'ar'
      ? `قوة إضافية للبداية: ${notesAr.join(' · ')}`
      : `Seed Spawn Strength: ${notesEn.join(' · ')}`;
  }, [clusters, locale]);

  const copyHighlightTp = (cmd: string) => {
    navigator.clipboard.writeText(cmd);
    setCopiedHighlightTp(cmd);
    setTimeout(() => setCopiedHighlightTp(null), 1800);
  };

  const spX = data.world_spawn?.x ?? 0;
  const spZ = data.world_spawn?.z ?? 0;

  return (
    <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-4 animate-fade-in">
      {/* Active Telemetry HUD Strip */}
      <div className="w-full mb-6">
        <div className="bg-[#BDBDBD] dark:bg-[#1C1F26] px-4 py-2.5 border-t-2 border-l-2 border-[#FFFFFF] dark:border-[#363B47] border-b-2 border-r-2 border-[#555555] dark:border-[#101216] shadow-[1px_1px_0_rgba(0,0,0,0.2)] flex flex-wrap items-center justify-between gap-3 font-mc-mono">
          <div className="flex flex-wrap items-center gap-4 text-xs font-bold">
            <div className="flex items-center gap-2">
              <span className="w-2.5 h-2.5 bg-[#17B85E] shadow-[0_0_6px_#17B85E]"></span>
              <span className="text-[#555555] dark:text-[#94A3B8] uppercase text-[10px]">
                {t.seedLabel}:
              </span>
              <span className="text-[#1E1E1E] dark:text-[#F1F5F9] font-bold" dir="ltr">
                {canonicalSeed}
              </span>
            </div>

            <div className="flex items-center gap-1.5">
              <span className="text-[#555555] dark:text-[#94A3B8] uppercase text-[10px]">
                {locale === 'ar' ? 'نقطة البداية:' : 'Spawn:'}
              </span>
              <span className="text-[#5B8731] font-bold" dir="ltr">
                X: {spX} | Z: {spZ}
              </span>
            </div>

            <div className="flex items-center gap-1.5">
              <span className="text-[#555555] dark:text-[#94A3B8] uppercase text-[10px]">
                {t.usefulLocations}:
              </span>
              <span className="text-[#866043] dark:text-[#FADB44] font-bold">
                {summary.useful_clusters}
              </span>
              <span className="text-[#4E4E4E] dark:text-[#94A3B8] font-normal">
                ({summary.total_clusters} {locale === 'ar' ? 'إجمالي' : 'Total'})
              </span>
            </div>

            {landmarks?.spot_count ? (
              <button
                type="button"
                onClick={() => setActiveMainTab('landmarks')}
                className="flex items-center gap-1.5 hover:opacity-80 transition-opacity cursor-pointer"
                title={locale === 'ar' ? 'اضغط لعرض أماكن البناء' : 'Click to view building spots'}
              >
                <span className="text-[#555555] dark:text-[#94A3B8] uppercase text-[10px]">
                  {t.tabLandmarks || (locale === 'ar' ? 'أماكن البناء والمناظر الخلابة' : 'Scenic Spots')}:
                </span>
                <span className="text-[#EC4899] font-bold underline decoration-[#EC4899]">
                  {landmarks.spot_count}
                </span>
              </button>
            ) : null}

            <div className="flex items-center gap-1.5">
              <span className="text-[#555555] dark:text-[#94A3B8] uppercase text-[10px]">
                {t.versionLabel}:
              </span>
              <span className="text-[#2CBAA8] font-bold">
                {edition === 'bedrock' ? 'Bedrock / Java' : 'Java'} {minecraft_version}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2 text-xs">
            <button
              onClick={copySeedToClipboard}
              className={`flex items-center gap-1 px-2.5 py-1 mc-button hover:bg-[#E0E0E0] dark:hover:bg-[#313745] font-bold cursor-pointer ${
                copiedSeed ? 'animate-copy-flash text-[#17B85E]' : 'text-[#222222] dark:text-[#E2E8F0]'
              }`}
            >
              {copiedSeed ? (
                <>
                  <Check className="w-3.5 h-3.5 text-[#17B85E]" />
                  <span>{t.copySeed} OK</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5 text-[#5E4325] dark:text-[#FADB44]" />
                  <span>{t.copySeed}</span>
                </>
              )}
            </button>

            <button
              onClick={handleShare}
              className={`flex items-center gap-1 px-2.5 py-1 mc-button hover:bg-[#E0E0E0] dark:hover:bg-[#313745] font-bold cursor-pointer ${
                copiedShare ? 'animate-copy-flash text-[#17B85E]' : 'text-[#222222] dark:text-[#E2E8F0]'
              }`}
            >
              {copiedShare ? (
                <>
                  <Check className="w-3.5 h-3.5 text-[#17B85E]" />
                  <span>{locale === 'ar' ? 'تم نسخ الرابط' : 'Link Copied'}</span>
                </>
              ) : (
                <>
                  <Share2 className="w-3.5 h-3.5 text-[#5E4325] dark:text-[#FADB44]" />
                  <span>{locale === 'ar' ? 'مشاركة' : 'Share'}</span>
                </>
              )}
            </button>

            <button
              onClick={() => setShowWaypointsModal(true)}
              className="flex items-center gap-1 px-2.5 py-1 mc-button hover:bg-[#E0E0E0] dark:hover:bg-[#313745] text-[#222222] dark:text-[#E2E8F0] font-bold cursor-pointer"
              title={t.exportWaypointsBtn}
            >
              <MapPin className="w-3.5 h-3.5 text-[#5B8731]" />
              <span>{t.exportWaypointsBtn}</span>
            </button>

            <button
              onClick={() => setShowPostcardModal(true)}
              className="flex items-center gap-1 px-2.5 py-1 mc-button hover:bg-[#E0E0E0] dark:hover:bg-[#313745] text-[#222222] dark:text-[#E2E8F0] font-bold cursor-pointer"
              title={t.exportPostcardBtn}
            >
              <Sparkles className="w-3.5 h-3.5 text-[#FADB44]" />
              <span>{t.exportPostcardBtn}</span>
            </button>

            <button
              onClick={handleToggleBookmark}
              className={`flex items-center gap-1 px-2.5 py-1 mc-button hover:bg-[#E0E0E0] dark:hover:bg-[#313745] font-bold cursor-pointer transition-colors ${
                bookmarked ? 'text-[#D97706] dark:text-[#FBBF24]' : 'text-[#222222] dark:text-[#E2E8F0]'
              }`}
              title={locale === 'ar' ? 'حفظ في المفضلة' : 'Bookmark this seed'}
            >
              {bookmarked ? (
                <>
                  <BookmarkCheck className="w-3.5 h-3.5 text-[#D97706] dark:text-[#FBBF24]" />
                  <span>{locale === 'ar' ? 'محفوظة' : 'Saved'}</span>
                </>
              ) : (
                <>
                  <Bookmark className="w-3.5 h-3.5" />
                  <span>{locale === 'ar' ? 'حفظ' : 'Bookmark'}</span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>

      {/* Worldgen Anomalies & Glitched Phenomena Banner (v4.5) */}
      <AnomalyBanner anomalies={anomalies} edition={edition} />

      {/* Seed Executive Summary: Explains WHY this specific seed is special right at the top */}
      {(curatedSeedInfo || (landmarks && landmarks.spot_count > 0) || keyNearbyStructures.length > 0) && (
        <div className="mb-5 p-4 bg-gradient-to-br from-[#2A4413]/25 via-[#1C1F26]/5 to-[#EC4899]/15 dark:from-[#1B2A14] dark:via-[#191D26] dark:to-[#2D1529] border-2 border-[#5B8731] dark:border-[#89BD44] shadow-[2px_2px_0_rgba(0,0,0,0.3)] space-y-3 animate-fade-in">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 bg-[#EC4899] border-2 border-[#F472B6] border-b-[#831843] border-r-[#831843] flex items-center justify-center text-white shadow-[1px_1px_0_#000] shrink-0 mt-0.5">
                <Sparkles className="w-5 h-5 text-[#FDE047]" />
              </div>
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <h2 className="font-mc-heading text-sm sm:text-base text-[#1E1E1E] dark:text-[#F1F5F9] font-bold">
                    {curatedSeedInfo
                      ? (locale === 'ar' ? curatedSeedInfo.title_ar : curatedSeedInfo.title_en)
                      : landmarks?.spots?.[0]
                        ? (locale === 'ar'
                            ? `أبرز ما يميز هذه البذرة: ${landmarks.spots[0].name_ar}`
                            : `Seed Highlight: ${landmarks.spots[0].name_en}`)
                        : (locale === 'ar' ? 'ملخص تشخيص البذرة' : 'Seed Diagnostic Summary')}
                  </h2>
                  {landmarks?.spots?.[0] && (
                    <span className="bg-[#EC4899] text-white text-[10px] font-mc-mono px-1.5 py-0.5 font-bold">
                      {locale === 'ar'
                        ? `الجمال ${landmarks.spots[0].scenic_score}% · البناء ${landmarks.spots[0].building_score}%`
                        : `Scenic ${landmarks.spots[0].scenic_score}% · Build ${landmarks.spots[0].building_score}%`}
                    </span>
                  )}
                  {curatedSeedInfo && (
                    <span className="bg-[#0284C7] text-white text-[10px] font-mc-mono px-1.5 py-0.5 font-bold">
                      {curatedSeedInfo.edition_parity}
                    </span>
                  )}
                </div>

                <p className="text-xs sm:text-sm text-[#2E2E2E] dark:text-[#E2E8F0] mt-1 leading-relaxed font-medium">
                  {curatedSeedInfo
                    ? (locale === 'ar' ? curatedSeedInfo.highlight_ar : curatedSeedInfo.highlight_en)
                    : landmarks?.spots?.[0]
                      ? (locale === 'ar' ? landmarks.spots[0].description_ar : landmarks.spots[0].description_en)
                      : (locale === 'ar'
                          ? `تضم هذه البذرة ${clusters.length} تجمعات هيكلية مفيدة قريبة من نقطة البداية.`
                          : `This seed features ${clusters.length} useful structural clusters near spawn.`)}
                </p>

                {curatedSeedInfo && landmarks?.spots?.[0] && (
                  <p className="text-xs text-[#555555] dark:text-[#94A3B8] mt-1 leading-relaxed">
                    <strong className="text-[#5B8731] dark:text-[#89BD44]">
                      {locale === 'ar' ? 'رصد المحرك الثلاثي الأبعاد:' : '3D Engine Verification:'}{' '}
                    </strong>
                    {locale === 'ar' ? landmarks.spots[0].description_ar : landmarks.spots[0].description_en}
                  </p>
                )}

                {seedStrengthBonusNote && (
                  <p className="text-[11px] font-mc-mono text-[#5B8731] dark:text-[#89BD44] font-bold mt-1">
                    ✦ {seedStrengthBonusNote}
                  </p>
                )}
              </div>
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              {landmarks?.spots?.[0] && (
                <button
                  type="button"
                  onClick={() => copyHighlightTp(landmarks.spots[0].teleport_command)}
                  className="px-3 py-1.5 mc-button font-mc-mono text-xs font-bold text-[#1E1E1E] dark:text-[#FADB44] flex items-center gap-1.5 cursor-pointer"
                >
                  {copiedHighlightTp === landmarks.spots[0].teleport_command ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-[#17B85E]" />
                      <span>{locale === 'ar' ? 'تم النسخ!' : 'Copied!'}</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" />
                      <span dir="ltr">{landmarks.spots[0].teleport_command}</span>
                    </>
                  )}
                </button>
              )}
              {landmarks && landmarks.spot_count > 0 && (
                <button
                  type="button"
                  onClick={() => setActiveMainTab('landmarks')}
                  className={`px-3.5 py-1.5 font-mc-heading text-xs uppercase font-bold transition-all cursor-pointer flex items-center gap-1.5 ${activeMainTab === 'landmarks'
                      ? 'bg-[#EC4899] text-white shadow-[1px_1px_0_#831843]'
                      : 'mc-btn-green'
                    }`}
                >
                  <Sparkles className="w-3.5 h-3.5 text-[#FDE047]" />
                  <span>
                    {locale === 'ar' ? `كل المعالم (${landmarks.spot_count})` : `All Spots (${landmarks.spot_count})`}
                  </span>
                </button>
              )}
            </div>
          </div>

          {/* Nearest Key Structures Strip */}
          {keyNearbyStructures.length > 0 && (
            <div className="pt-2.5 border-t border-[#7B7B7B]/25 flex flex-wrap items-center gap-2 text-[11px] font-mc-mono">
              <span className="font-bold text-[#555555] dark:text-[#94A3B8]">
                {locale === 'ar' ? 'أقرب الهياكل للـ Spawn:' : 'Nearest Key Structures:'}
              </span>
              {keyNearbyStructures.map((st) => {
                const stTp = `/tp ${st.x} ~ ${st.z}`;
                return (
                  <button
                    key={`${st.type}-${st.x}-${st.z}`}
                    type="button"
                    onClick={() => copyHighlightTp(stTp)}
                    title={locale === 'ar' ? `انقر لنسخ ${stTp}` : `Click to copy ${stTp}`}
                    className={`px-2 py-0.5 border border-[#7B7B7B]/30 flex items-center gap-1.5 cursor-pointer transition-colors ${
                      copiedHighlightTp === stTp
                        ? 'animate-copy-flash bg-[#17B85E]/20 text-[#17B85E]'
                        : 'bg-black/10 dark:bg-black/35 hover:bg-[#5B8731]/20 text-[#1E1E1E] dark:text-[#E2E8F0]'
                    }`}
                  >
                    <span className="font-bold text-[#5B8731] dark:text-[#89BD44]">
                      {locale === 'ar' ? st.labelAr : st.type}
                    </span>
                    {st.extra && (
                      <span className="px-1 bg-[#065F46] text-[#FEF08A] text-[10px] font-bold">
                        {st.extra}
                      </span>
                    )}
                    <span className="text-[#666666] dark:text-[#94A3B8]">
                      ({st.dist}{locale === 'ar' ? 'م' : 'm'})
                    </span>
                    {copiedHighlightTp === stTp ? (
                      <Check className="w-3 h-3 text-[#17B85E]" />
                    ) : (
                      <Copy className="w-3 h-3 opacity-70" />
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Primary Section Switcher Tabs */}
      <div className="flex flex-wrap items-center gap-2 mb-4 border-b-2 border-[#8B8B8B] dark:border-[#333842] pb-1 font-mc-heading text-sm">
        <button
          onClick={() => setActiveMainTab('clusters')}
          className={`px-4 py-2 flex items-center gap-2 font-bold transition-all cursor-pointer ${activeMainTab === 'clusters'
              ? 'bg-[#4A7225] text-white shadow-[2px_2px_0_#2A4413] -mb-1.5'
              : 'mc-button text-[#333333] dark:text-[#E2E8F0] hover:text-[#111111]'
            }`}
        >
          <Compass className="w-4 h-4" />
          <span>{t.tabUsefulClusters || 'Useful Clusters'}</span>
          <span className="px-1.5 py-0.5 bg-black/30 text-xs font-mono font-bold rounded">
            {clusters.length}
          </span>
        </button>

        <button
          onClick={() => setActiveMainTab('landmarks')}
          className={`px-4 py-2 flex items-center gap-2 font-bold transition-all cursor-pointer ${activeMainTab === 'landmarks'
              ? 'bg-[#EC4899] text-white shadow-[2px_2px_0_#831843] -mb-1.5'
              : 'mc-button text-[#333333] dark:text-[#E2E8F0] hover:text-[#111111]'
            }`}
        >
          <Sparkles className="w-4 h-4 text-[#FDE047]" />
          <span>{t.tabLandmarks || 'Scenic & Building Spots'}</span>
          <span className="px-1.5 py-0.5 bg-black/30 text-xs font-mono font-bold rounded">
            {landmarks?.spot_count ?? 0}
          </span>
        </button>

        <button
          onClick={() => setActiveMainTab('all')}
          className={`px-4 py-2 flex items-center gap-2 font-bold transition-all cursor-pointer ${activeMainTab === 'all'
              ? 'bg-[#2563EB] text-white shadow-[2px_2px_0_#1E40AF] -mb-1.5'
              : 'mc-button text-[#333333] dark:text-[#E2E8F0] hover:text-[#111111]'
            }`}
        >
          <Globe className="w-4 h-4" />
          <span>{t.tabAllResults || (locale === 'ar' ? 'عرض الكل معاً (عناقيد + بناء)' : 'All Locations')}</span>
          <span className="px-1.5 py-0.5 bg-black/30 text-xs font-mono font-bold rounded">
            {clusters.length + (landmarks?.spot_count ?? 0)}
          </span>
        </button>

        <button
          onClick={() => setActiveMainTab('nether')}
          className={`px-4 py-2 flex items-center gap-2 font-bold transition-all cursor-pointer ${activeMainTab === 'nether'
              ? 'bg-[#B91C1C] text-white shadow-[2px_2px_0_#450A0A] -mb-1.5'
              : 'mc-button text-[#333333] dark:text-[#E2E8F0] hover:text-[#111111]'
            }`}
        >
          <Flame className="w-4 h-4 text-[#FDE047]" />
          <span>{locale === 'ar' ? 'مصفوفة النذر وبوابات الإند' : 'Nether & End Portals'}</span>
          <span className="px-1.5 py-0.5 bg-black/30 text-xs font-mono font-bold rounded">
            {(nether?.total_found ?? 0) + (strongholds?.total_found ?? 0)}
          </span>
          {activatedPortalCount > 0 && (
            <span className="px-1.5 py-0.5 bg-[#B45309] text-[#FEF08A] text-[10px] font-mono font-bold rounded border border-[#FDE047]">
              ✦ 12/12
            </span>
          )}
        </button>
      </div>

      {/* Section Header & Controls */}
      <div className="flex flex-col md:flex-row items-stretch md:items-center justify-between gap-4 mb-4">
        <div className="flex items-center gap-2">
          <span
            className={`w-2.5 h-4 inline-block shadow-[1px_1px_0_#2A4413] ${activeMainTab === 'clusters'
                ? 'bg-[#5B8731]'
                : activeMainTab === 'landmarks'
                  ? 'bg-[#EC4899]'
                  : activeMainTab === 'nether'
                    ? 'bg-[#B91C1C]'
                    : 'bg-[#2563EB]'
              }`}
          ></span>
          <h2 className="font-mc-heading text-lg sm:text-xl text-[#1E1E1E] dark:text-[#F1F5F9] uppercase font-bold tracking-tight">
            {activeMainTab === 'clusters'
              ? t.discoveredClustersTitle || 'Discovered Structural Clusters'
              : activeMainTab === 'landmarks'
                ? t.landmarksSectionTitle || 'Scenic Landscapes & Prime Building Locations'
                : activeMainTab === 'nether'
                  ? (locale === 'ar' ? 'مصفوفة النذر وربط البوابات (1:8)' : 'Nether Matrix & 1:8 Portal Linker')
                  : (locale === 'ar' ? 'كافة المواقع والعناقيد المكتشفة' : 'All Discovered Locations & Clusters')}
          </h2>
          <span className="font-mc-mono text-[11px] text-[#666666] dark:text-[#94A3B8] font-bold ms-2 hidden sm:inline">
            {activeMainTab === 'clusters'
              ? (locale === 'ar' ? '// مرتبة حسب الكثافة والأهمية' : '// SORTED BY VIABILITY & DENSITY')
              : activeMainTab === 'landmarks'
                ? (locale === 'ar' ? '// أفضل الفوهات الجبلية والأحواض المستوية' : '// TOP CURATED SCENIC CALDERAS & BASINS')
                : activeMainTab === 'nether'
                  ? (locale === 'ar' ? '// قلاع النذر والباستيون ضمن ±1000م' : '// FORTRESSES & BASTIONS WITHIN ±1000M')
                  : (locale === 'ar' ? '// استعراض شامل لكافة المعالم والعناقيد' : '// UNIFIED OVERVIEW OF ALL SITES')}
          </span>
        </div>

        {/* View Mode Switcher */}
        <div className="flex items-center gap-2 self-end md:self-auto font-mc-mono">
          {activeMainTab === 'clusters' && (
            <div className="flex items-center gap-1.5">
              <ArrowUpDown className="w-3.5 h-3.5 text-[#555555] dark:text-[#94A3B8] shrink-0" />
              <select
                id="cluster-sort-select"
                name="sort"
                aria-label={locale === 'ar' ? 'ترتيب المجموعات' : 'Sort clusters'}
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as SortOption)}
                className="mc-button px-2 py-1 text-xs text-[#222222] dark:text-[#E2E8F0] font-bold cursor-pointer"
              >
                <option value="default">{t.sortDefault}</option>
                <option value="spawn_asc">{t.sortSpawnAsc}</option>
                <option value="count_desc">{t.sortCountDesc}</option>
                <option value="diameter_asc">{t.sortDiameterAsc}</option>
                <option value="density_desc">{t.sortDensityDesc}</option>
              </select>
            </div>
          )}

          <div className="flex items-center gap-1 bg-[#595959] dark:bg-[#181A22] p-0.5 border-t border-l border-[#373737] dark:border-[#2E3440] border-b border-r border-[#FFFFFF] dark:border-[#0E1014]">
            <button
              type="button"
              onClick={() => setViewMode('split')}
              className={`p-2 min-w-[36px] min-h-[36px] flex items-center justify-center text-xs font-bold transition-colors cursor-pointer ${viewMode === 'split'
                  ? 'bg-[#4A7225] text-[#FFFFFF]'
                  : 'text-[#FFFFFF] hover:bg-[#737373]'
                }`}
              title={t.viewSplit}
              aria-label={t.viewSplit}
              aria-pressed={viewMode === 'split'}
            >
              <Columns className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setViewMode('cards')}
              className={`p-2 min-w-[36px] min-h-[36px] flex items-center justify-center text-xs font-bold transition-colors cursor-pointer ${viewMode === 'cards'
                  ? 'bg-[#4A7225] text-[#FFFFFF]'
                  : 'text-[#FFFFFF] hover:bg-[#737373]'
                }`}
              title={t.viewCards}
              aria-label={t.viewCards}
              aria-pressed={viewMode === 'cards'}
            >
              <LayoutGrid className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setViewMode('map')}
              className={`p-2 min-w-[36px] min-h-[36px] flex items-center justify-center text-xs font-bold transition-colors cursor-pointer ${viewMode === 'map'
                  ? 'bg-[#4A7225] text-[#FFFFFF]'
                  : 'text-[#FFFFFF] hover:bg-[#737373]'
                }`}
              title={t.viewMap}
              aria-label={t.viewMap}
              aria-pressed={viewMode === 'map'}
            >
              <MapIcon className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* Bedrock Parity Notice for Structures */}
      {edition === 'bedrock' && activeMainTab !== 'landmarks' && (
        <div className="mb-4 p-3 bg-[#0284C7]/10 dark:bg-[#082F49]/40 border-2 border-[#0284C7]/40 dark:border-[#38BDF8]/40 text-[#0369A1] dark:text-[#38BDF8] flex items-start gap-2.5 text-xs shadow-sm">
          <span className="text-base leading-none select-none">🪨</span>
          <div>
            <span className="font-mc-heading font-bold block mb-0.5">
              {locale === 'ar' ? 'تنويه توافق ماينكرافت Bedrock' : 'Minecraft Bedrock Parity Notice'}
            </span>
            <span className="leading-relaxed">
              {locale === 'ar'
                ? 'تتوافق التضاريس الكبرى والبيومات ومواقع البناء الطبيعية (تبويب أماكن البناء والمناظر الخلابة) بين Java و Bedrock (1.18+). أما الهياكل المعمارية (القرى، المعابد، وغرف المحاكمة) المعروضة هنا فتتبع خوارزميات جافا وتتولد في إحداثيات مختلفة على Bedrock.'
                : 'Macro-terrain, biomes, and natural building spots (Scenic & Building tab) match between Java and Bedrock (1.18+). However, structural clusters (villages, temples, trial chambers) shown in this tab use Java generation algorithms and generate at different coordinates on Bedrock.'}
            </span>
          </div>
        </div>
      )}

      {/* Category Filter Tabs */}
      {activeMainTab === 'clusters' ? (
        <div className="flex items-center gap-1.5 overflow-x-auto pb-3 scrollbar-none font-mc-mono mb-4">
          <span className="text-xs text-[#555555] font-bold px-1 flex items-center gap-1 shrink-0 uppercase">
            <Filter className="w-3 h-3 text-[#5B8731]" />
            {t.filterLabel}:
          </span>
          <button
            onClick={() => setActiveCategory('All')}
            className={`px-2.5 py-1 text-xs font-bold whitespace-nowrap transition-colors cursor-pointer ${activeCategory === 'All'
                ? 'mc-btn-green'
                : 'mc-button text-[#333333] hover:text-[#111111]'
              }`}
          >
            {t.filterAll} ({clusters.length})
          </button>
          {availableCategories.map((cat) => {
            const count = clusters.filter((c) => c.categories.includes(cat)).length;
            const catTranslated = translateCategory(cat);
            return (
              <button
                key={cat}
                onClick={() => setActiveCategory(cat)}
                className={`px-2.5 py-1 text-xs font-bold whitespace-nowrap transition-colors cursor-pointer ${activeCategory === cat
                    ? 'mc-btn-green'
                    : 'mc-button text-[#333333] hover:text-[#111111]'
                  }`}
              >
                {catTranslated} ({count})
              </button>
            );
          })}
        </div>
      ) : activeMainTab === 'landmarks' ? (
        <div className="flex items-center gap-1.5 overflow-x-auto pb-3 scrollbar-none font-mc-mono mb-4">
          <span className="text-xs text-[#555555] font-bold px-1 flex items-center gap-1 shrink-0 uppercase">
            <Filter className="w-3 h-3 text-[#EC4899]" />
            {t.filterLabel}:
          </span>
          <button
            onClick={() => setActiveLandmarkCategory('All')}
            className={`px-2.5 py-1 text-xs font-bold whitespace-nowrap transition-colors cursor-pointer ${activeLandmarkCategory === 'All'
                ? 'bg-[#EC4899] text-white shadow-[1px_1px_0_#831843]'
                : 'mc-button text-[#333333] hover:text-[#111111]'
              }`}
          >
            {t.filterAllLandmarks || 'All Spots'} ({landmarks?.spot_count ?? 0})
          </button>
          {availableLandmarkCategories.map((cat) => {
            const count = landmarks?.spots.filter((l) => l.category === cat).length ?? 0;
            const catLabel = getLandmarkCategoryLabel(cat);
            return (
              <button
                key={cat}
                onClick={() => setActiveLandmarkCategory(cat)}
                className={`px-2.5 py-1 text-xs font-bold whitespace-nowrap transition-colors cursor-pointer ${activeLandmarkCategory === cat
                    ? 'bg-[#EC4899] text-white shadow-[1px_1px_0_#831843]'
                    : 'mc-button text-[#333333] hover:text-[#111111]'
                  }`}
              >
                {catLabel} ({count})
              </button>
            );
          })}
        </div>
      ) : null}

      {/* Main Content Layout */}
      {viewMode === 'split' ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Left Column (Cards List) */}
          <div className="lg:col-span-6 xl:col-span-6 space-y-4 max-h-[850px] overflow-y-auto pe-1">
            <div className="text-xs text-[#555555] dark:text-[#94A3B8] font-mc-mono font-bold flex items-center justify-between mb-1">
              <span>
                {activeMainTab === 'clusters'
                  ? t.showingLocationsCount.replace(
                    '{count}',
                    String(filteredAndSortedClusters.length)
                  )
                  : activeMainTab === 'landmarks'
                    ? `${filteredLandmarks.length} ${t.landmarksCountLabel || 'Curated Spots'}`
                    : activeMainTab === 'nether'
                      ? `${nether?.total_found ?? 0} ${locale === 'ar' ? 'هياكل نذر مكتشفة' : 'Nether Structures'}`
                      : `${filteredLandmarks.length + filteredAndSortedClusters.length} ${locale === 'ar' ? 'مواقع مكتشفة إجمالاً' : 'Total Locations'}`}
              </span>
              <span className="hidden sm:inline">
                {activeMainTab === 'nether' ? '1 Nether = 8 Overworld' : t.clickCardToFocus}
              </span>
            </div>

            {activeMainTab === 'nether' ? (
              (() => {
                const rawX = Number.parseInt(userCoordX || '0', 10) || 0;
                const rawZ = Number.parseInt(userCoordZ || '0', 10) || 0;
                const refNx = userCoordDim === 'overworld' ? Math.floor(rawX / 8) : rawX;
                const refNz = userCoordDim === 'overworld' ? Math.floor(rawZ / 8) : rawZ;
                const linkedOwX = userCoordDim === 'overworld' ? rawX : rawX * 8;
                const linkedOwZ = userCoordDim === 'overworld' ? rawZ : rawZ * 8;
                const sortedNether = [...(nether?.structures ?? [])].sort((a, b) => {
                  const da = Math.hypot(a.x - refNx, a.z - refNz);
                  const db = Math.hypot(b.x - refNx, b.z - refNz);
                  return da - db;
                });

                return (
                  <div className="space-y-4">
                    {/* End Portal Discovery Section (Java Edition) */}
                    <div className="mc-gui-panel p-4 space-y-3 border-2 border-[#047857]">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <Eye className="w-4 h-4 text-[#10B981]" />
                          <span className="font-mc-heading text-sm font-bold text-[#1E1E1E] dark:text-[#F1F5F9]">
                            {locale === 'ar' ? 'تحليل غرف بوابات الإند والعيون الـ 12' : 'End Portals & 12-Eye Inspection'}
                          </span>
                        </div>
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="px-2 py-0.5 bg-[#022C22] text-[#34D399] font-mc-mono text-[10px] font-bold">
                            {strongholds?.total_found ?? 0} / {strongholds?.scan_limit ?? 9} {locale === 'ar' ? 'حصن' : 'Strongholds'}
                          </span>
                          {edition === 'java' && onUpdateResults && (strongholds?.scan_limit ?? 9) < 128 && (
                            <button
                              type="button"
                              onClick={handleDeepScanStrongholds}
                              disabled={isDeepScanningPortals}
                              className="mc-btn-green px-2.5 py-1 text-[11px] font-mc-mono font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                            >
                              {isDeepScanningPortals && <Loader2 className="w-3 h-3 animate-spin" />}
                              <span>
                                {locale === 'ar' ? 'فحص جميع الـ 128 بوابة' : 'Scan All 128 Strongholds'}
                              </span>
                            </button>
                          )}
                        </div>
                      </div>

                      {deepScanError && (
                        <div className="p-2 bg-[#450A0A] border border-[#EF4444] text-[#FCA5A5] text-xs font-mc-mono">
                          {deepScanError}
                        </div>
                      )}

                      {edition === 'bedrock' ? (
                        <div className="p-3 bg-[#FFFBEB] dark:bg-[#451A03]/60 border border-[#F59E0B] text-xs text-[#92400E] dark:text-[#FDE68A]">
                          {locale === 'ar'
                            ? 'توليد بوابات الإند المفحوصة بدقة البلوك (StrongholdPieces + Xoroshiro128++) متاح حالياً لإصدار Java Edition فقط.'
                            : 'Block-accurate End Portal eye & room reconstruction is currently verified for Java Edition only.'}
                        </div>
                      ) : sortedStrongholds.length === 0 ? (
                        <div className="text-xs text-[#555555] dark:text-[#94A3B8]">
                          {locale === 'ar' ? 'لم تُرصد حصون في النطاق الحالي.' : 'No strongholds recorded in current scan.'}
                        </div>
                      ) : (
                        <div className="space-y-3">
                          {(showAllStrongholds ? sortedStrongholds : sortedStrongholds.slice(0, 9)).map((sh, idx) => {
                            const p = sh.portal;
                            if (!p?.found) {
                              return (
                                <div key={`sh-basic-${idx}-${sh.x}-${sh.z}`} className="mc-slot p-2.5 text-xs font-mc-mono text-white flex items-center justify-between">
                                  <span>Stronghold Ring {sh.ring} ({sh.x}, {sh.z})</span>
                                  <span>{Math.round(sh.distance_to_spawn)}m</span>
                                </div>
                              );
                            }
                            return (
                              <EndPortalFrameGrid
                                key={`sh-portal-${sh.x}-${sh.z}-${p.portal_x}-${p.portal_z}`}
                                ring={sh.ring}
                                staircaseX={sh.x}
                                staircaseZ={sh.z}
                                portalX={p.portal_x}
                                portalY={p.portal_y}
                                portalZ={p.portal_z}
                                facing={p.facing}
                                eyeCount={p.eye_count}
                                eyeMask={p.eye_mask}
                                frames={p.frames}
                                chunkSpan={p.chunk_span}
                                isActivated={p.is_activated}
                                isSplitAnomaly={p.is_split_anomaly}
                                status={p.status}
                                distanceToSpawn={sh.distance_to_spawn}
                                chunks={p.chunks}
                                access={sh.access}
                                compact
                              />
                            );
                          })}
                          {sortedStrongholds.length > 9 && (
                            <button
                              type="button"
                              onClick={() => setShowAllStrongholds((prev) => !prev)}
                              className="w-full mc-button py-1.5 text-xs font-mc-mono font-bold cursor-pointer"
                            >
                              {showAllStrongholds
                                ? (locale === 'ar' ? 'إظهار أقرب 9 بوابات فقط' : 'Show Top 9 Only')
                                : (locale === 'ar' ? `عرض جميع البوابات (${sortedStrongholds.length})` : `Show All ${sortedStrongholds.length} Strongholds`)}
                            </button>
                          )}
                        </div>
                      )}
                    </div>

                    {/* User Coordinates + 1:8 Portal Calculator */}
                    <div className="mc-gui-panel p-4 space-y-3 border-2 border-[#B91C1C]">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <Flame className="w-4 h-4 text-[#DC2626]" />
                          <span className="font-mc-heading text-sm font-bold text-[#1E1E1E] dark:text-[#F1F5F9]">
                            {locale === 'ar' ? 'حاسبة بوابة النذر وإحداثياتك الحالية' : 'Your Coordinates & 1:8 Portal Calculator'}
                          </span>
                        </div>
                        <div className="flex items-center gap-1 bg-[#252830] p-0.5 border border-[#444855]">
                          <button
                            type="button"
                            onClick={() => setUserCoordDim('overworld')}
                            className={`px-2 py-1 text-[10px] font-mc-mono font-bold cursor-pointer ${userCoordDim === 'overworld' ? 'bg-[#4A7225] text-white' : 'text-[#CBD5E1]'}`}
                          >
                            {locale === 'ar' ? '🌍 الأوفرورلد (÷8)' : '🌍 Overworld (÷8)'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setUserCoordDim('nether')}
                            className={`px-2 py-1 text-[10px] font-mc-mono font-bold cursor-pointer ${userCoordDim === 'nether' ? 'bg-[#B91C1C] text-white' : 'text-[#CBD5E1]'}`}
                          >
                            {locale === 'ar' ? '🔥 النذر (×8)' : '🔥 Nether (×8)'}
                          </button>
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-3" dir="ltr">
                        <div>
                          <label htmlFor="user-coord-x" className="block font-mc-mono text-[11px] font-bold text-[#333333] dark:text-[#CBD5E1] mb-1">
                            X {locale === 'ar' ? '(إحداثيك)' : '(Your X)'}
                          </label>
                          <input
                            id="user-coord-x"
                            name="user-coord-x"
                            type="number"
                            value={userCoordX}
                            onChange={(e) => setUserCoordX(e.target.value)}
                            className="w-full mc-slot px-2.5 py-1.5 text-sm font-mc-mono font-bold text-white"
                          />
                        </div>
                        <div>
                          <label htmlFor="user-coord-z" className="block font-mc-mono text-[11px] font-bold text-[#333333] dark:text-[#CBD5E1] mb-1">
                            Z {locale === 'ar' ? '(إحداثيك)' : '(Your Z)'}
                          </label>
                          <input
                            id="user-coord-z"
                            name="user-coord-z"
                            type="number"
                            value={userCoordZ}
                            onChange={(e) => setUserCoordZ(e.target.value)}
                            className="w-full mc-slot px-2.5 py-1.5 text-sm font-mc-mono font-bold text-white"
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs font-mc-mono" dir="ltr">
                        <div className="mc-slot px-3 py-2 text-white flex items-center justify-between gap-2">
                          <span>🌍 Overworld: X:{linkedOwX} Z:{linkedOwZ}</span>
                          <button
                            type="button"
                            onClick={() => copyHighlightTp(`/tp ${linkedOwX} ~ ${linkedOwZ}`)}
                            className="px-2 py-0.5 bg-[#4A7225] text-white text-[10px] font-bold cursor-pointer"
                          >
                            {copiedHighlightTp === `/tp ${linkedOwX} ~ ${linkedOwZ}` ? '✓' : '/tp'}
                          </button>
                        </div>
                        <div className="mc-slot px-3 py-2 text-[#FADB44] flex items-center justify-between gap-2">
                          <span>🔥 Nether: X:{refNx} Z:{refNz}</span>
                          <button
                            type="button"
                            onClick={() => copyHighlightTp(`/tp ${refNx} ~ ${refNz}`)}
                            className="px-2 py-0.5 bg-[#B91C1C] text-white text-[10px] font-bold cursor-pointer"
                          >
                            {copiedHighlightTp === `/tp ${refNx} ~ ${refNz}` ? '✓' : '/tp'}
                          </button>
                        </div>
                      </div>
                    </div>

                    {/* Sorted Nether Fortresses & Bastions */}
                    <div className="space-y-2.5">
                      {sortedNether.slice(0, 24).map((ns, idx) => {
                        const distNether = Math.round(Math.hypot(ns.x - refNx, ns.z - refNz));
                        const isFortress = ns.type === 'Nether Fortress';
                        return (
                          <div key={`${ns.type}-${ns.x}-${ns.z}-${idx}`} className="mc-gui-panel p-3.5 flex flex-wrap items-center justify-between gap-3">
                            <div>
                              <div className="flex items-center gap-2 mb-1">
                                <span className={`px-2 py-0.5 text-[10px] font-mc-mono font-bold text-white ${isFortress ? 'bg-[#991B1B]' : 'bg-[#374151]'}`}>
                                  {isFortress ? (locale === 'ar' ? '🔥 قلعة نذر (Fortress)' : '🔥 Nether Fortress') : (locale === 'ar' ? '🐷 باستيون (Bastion)' : '🐷 Bastion Remnant')}
                                </span>
                                <span className="font-mc-mono text-xs font-bold text-[#3D5E1F] dark:text-[#89BD44]">
                                  {distNether}m {locale === 'ar' ? 'في النذر من إحداثيك' : 'Nether dist'}
                                </span>
                              </div>
                              <div className="font-mc-mono text-xs text-[#222222] dark:text-[#CBD5E1] flex flex-wrap gap-3" dir="ltr">
                                <span>🔥 Nether: <strong>X:{ns.x}, Z:{ns.z}</strong></span>
                                <span>🌍 Portal: <strong>X:{ns.overworld_x}, Z:{ns.overworld_z}</strong></span>
                              </div>
                            </div>
                            <div className="flex items-center gap-1.5" dir="ltr">
                              <button
                                type="button"
                                onClick={() => copyHighlightTp(`/tp ${ns.x} ~ ${ns.z}`)}
                                className="mc-button px-2.5 py-1 text-[11px] font-mc-mono font-bold text-[#1E1E1E] dark:text-[#E2E8F0] cursor-pointer"
                              >
                                {copiedHighlightTp === `/tp ${ns.x} ~ ${ns.z}` ? (locale === 'ar' ? '✓ نُسخ' : '✓ Copied') : `/tp ${ns.x} ~ ${ns.z}`}
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })()
            ) : activeMainTab === 'clusters' ? (
              filteredAndSortedClusters.map((cluster) => (
                <div key={cluster.id} id={`cluster-card-${cluster.id}`}>
                  <ClusterCard
                    cluster={cluster}
                    isSelected={selectedClusterId === cluster.id}
                    onSelect={handleSelectCluster}
                    onViewDetails={(c) => setModalCluster(c)}
                  />
                </div>
              ))
            ) : activeMainTab === 'landmarks' ? (
              filteredLandmarks.map((landmark) => (
                <div key={landmark.id} id={`landmark-card-${landmark.id}`}>
                  <LandmarkCard
                    landmark={landmark}
                    isSelected={selectedLandmarkId === landmark.id}
                    onSelect={handleSelectLandmark}
                    edition={edition}
                  />
                </div>
              ))
            ) : (
              <div className="space-y-6">
                {filteredLandmarks.length > 0 && (
                  <div>
                    <div className="flex items-center gap-2 mb-2 pb-1 border-b border-[#EC4899]">
                      <Sparkles className="w-4 h-4 text-[#EC4899]" />
                      <h3 className="font-mc-heading text-sm font-bold text-[#1E1E1E] dark:text-[#F1F5F9] uppercase">
                        {locale === 'ar' ? 'أماكن البناء والمناظر الطبيعية الخلابة' : 'Scenic & Building Spots'} ({filteredLandmarks.length})
                      </h3>
                    </div>
                    <div className="space-y-3">
                      {filteredLandmarks.map((landmark) => (
                        <div key={landmark.id} id={`landmark-card-${landmark.id}`}>
                          <LandmarkCard
                            landmark={landmark}
                            isSelected={selectedLandmarkId === landmark.id}
                            onSelect={handleSelectLandmark}
                            edition={edition}
                          />
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {filteredAndSortedClusters.length > 0 && (
                  <div>
                    <div className="flex items-center gap-2 mb-2 pb-1 border-b border-[#5B8731]">
                      <Compass className="w-4 h-4 text-[#5B8731]" />
                      <h3 className="font-mc-heading text-sm font-bold text-[#1E1E1E] dark:text-[#F1F5F9] uppercase">
                        {locale === 'ar' ? 'العناقيد والمراكز الهيكلية' : 'Structural Clusters'} ({filteredAndSortedClusters.length})
                      </h3>
                    </div>
                    <div className="space-y-3">
                      {filteredAndSortedClusters.map((cluster) => (
                        <div key={cluster.id} id={`cluster-card-${cluster.id}`}>
                          <ClusterCard
                            cluster={cluster}
                            isSelected={selectedClusterId === cluster.id}
                            onSelect={handleSelectCluster}
                            onViewDetails={(c) => setModalCluster(c)}
                          />
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Map Column (Sticky on large screens) */}
          <div className="lg:col-span-6 xl:col-span-6 lg:sticky lg:top-20">
            <SeedMap
              seed={canonicalSeed}
              version={minecraft_version}
              edition={edition}
              clusters={filteredAndSortedClusters}
              searchBounds={search}
              worldSpawn={data.world_spawn}
              discovery={discovery}
              landmarks={landmarks}
              anomalies={anomalies}
              strongholds={strongholds}
              selectedClusterId={selectedClusterId}
              onSelectCluster={handleMapSelectCluster}
              selectedLandmarkId={selectedLandmarkId}
              onSelectLandmark={handleMapSelectLandmark}
              className="h-[550px] lg:h-[750px]"
            />
          </div>
        </div>
      ) : viewMode === 'cards' ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
          {activeMainTab === 'nether' ? (
            <>
              <div className="col-span-full mc-gui-panel p-4 space-y-3 border-2 border-[#047857]">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Eye className="w-4 h-4 text-[#10B981]" />
                    <h3 className="font-mc-heading text-sm font-bold text-[#1E1E1E] dark:text-[#F1F5F9] uppercase">
                      {locale === 'ar' ? 'غرف بوابات الإند والعيون الـ 12' : 'End Portals & 12-Eye Matrix'} ({strongholds?.total_found ?? 0}/{strongholds?.scan_limit ?? 9})
                    </h3>
                  </div>
                  {edition === 'java' && onUpdateResults && (strongholds?.scan_limit ?? 9) < 128 && (
                    <button
                      type="button"
                      onClick={handleDeepScanStrongholds}
                      disabled={isDeepScanningPortals}
                      className="mc-btn-green px-3 py-1 text-xs font-mc-mono font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                    >
                      {isDeepScanningPortals && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                      <span>{locale === 'ar' ? 'فحص جميع الـ 128 بوابة' : 'Scan All 128 Strongholds'}</span>
                    </button>
                  )}
                </div>
                {edition === 'bedrock' ? (
                  <p className="text-xs text-[#92400E] dark:text-[#FDE68A]">
                    {locale === 'ar' ? 'فحص بوابات الإند الدقيق متاح لإصدار Java فقط.' : 'Block-accurate End Portal eye analysis is available for Java Edition only.'}
                  </p>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
                    {(showAllStrongholds ? sortedStrongholds : sortedStrongholds.slice(0, 9)).map((sh, idx) =>
                      sh.portal?.found ? (
                        <EndPortalFrameGrid
                          key={`cards-portal-${idx}-${sh.x}-${sh.z}`}
                          ring={sh.ring}
                          staircaseX={sh.x}
                          staircaseZ={sh.z}
                          portalX={sh.portal.portal_x}
                          portalY={sh.portal.portal_y}
                          portalZ={sh.portal.portal_z}
                          facing={sh.portal.facing}
                          eyeCount={sh.portal.eye_count}
                          eyeMask={sh.portal.eye_mask}
                          frames={sh.portal.frames}
                          chunkSpan={sh.portal.chunk_span}
                          isActivated={sh.portal.is_activated}
                          isSplitAnomaly={sh.portal.is_split_anomaly}
                          status={sh.portal.status}
                          distanceToSpawn={sh.distance_to_spawn}
                          chunks={sh.portal.chunks}
                          access={sh.access}
                          compact
                        />
                      ) : null
                    )}
                  </div>
                )}
                {sortedStrongholds.length > 9 && (
                  <button
                    type="button"
                    onClick={() => setShowAllStrongholds((prev) => !prev)}
                    className="mc-button px-4 py-1.5 text-xs font-mc-mono font-bold cursor-pointer"
                  >
                    {showAllStrongholds
                      ? (locale === 'ar' ? 'إظهار أقرب 9 بوابات فقط' : 'Show Top 9 Only')
                      : (locale === 'ar' ? `عرض جميع البوابات (${sortedStrongholds.length})` : `Show All ${sortedStrongholds.length} Strongholds`)}
                  </button>
                )}
              </div>

              {(nether?.structures ?? []).slice(0, 24).map((ns, idx) => (
                <div key={`${ns.type}-${ns.x}-${ns.z}-${idx}`} className="mc-gui-panel p-4 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className={`px-2 py-0.5 text-[10px] font-mc-mono font-bold text-white ${ns.type === 'Nether Fortress' ? 'bg-[#991B1B]' : 'bg-[#374151]'}`}>
                      {ns.type === 'Nether Fortress' ? (locale === 'ar' ? '🔥 قلعة نذر' : '🔥 Nether Fortress') : (locale === 'ar' ? '🐷 باستيون' : '🐷 Bastion Remnant')}
                    </span>
                    <span className="font-mc-mono text-xs font-bold text-[#3D5E1F] dark:text-[#89BD44]">
                      {Math.round(ns.distance_to_spawn_portal)}m
                    </span>
                  </div>
                  <div className="font-mc-mono text-xs text-[#222222] dark:text-[#CBD5E1]" dir="ltr">
                    <div>🔥 Nether: X:{ns.x}, Z:{ns.z}</div>
                    <div>🌍 Portal: X:{ns.overworld_x}, Z:{ns.overworld_z}</div>
                  </div>
                  <button
                    type="button"
                    onClick={() => copyHighlightTp(`/tp ${ns.x} ~ ${ns.z}`)}
                    className="w-full mc-button py-1 text-xs font-mc-mono font-bold cursor-pointer"
                    dir="ltr"
                  >
                    {copiedHighlightTp === `/tp ${ns.x} ~ ${ns.z}` ? (locale === 'ar' ? '✓ نُسخ' : '✓ Copied') : `/tp ${ns.x} ~ ${ns.z}`}
                  </button>
                </div>
              ))}
            </>
          ) : activeMainTab === 'clusters' ? (
            filteredAndSortedClusters.map((cluster) => (
              <div key={cluster.id} id={`cluster-card-${cluster.id}`}>
                <ClusterCard
                  cluster={cluster}
                  isSelected={selectedClusterId === cluster.id}
                  onSelect={handleSelectCluster}
                  onViewDetails={(c) => setModalCluster(c)}
                />
              </div>
            ))
          ) : activeMainTab === 'landmarks' ? (
            filteredLandmarks.map((landmark) => (
              <div key={landmark.id} id={`landmark-card-${landmark.id}`}>
                <LandmarkCard
                  landmark={landmark}
                  isSelected={selectedLandmarkId === landmark.id}
                  onSelect={handleSelectLandmark}
                  edition={edition}
                />
              </div>
            ))
          ) : (
            <>
              {filteredLandmarks.length > 0 && (
                <>
                  <div className="col-span-full flex items-center gap-2 pt-2 pb-1 border-b-2 border-[#EC4899]">
                    <Sparkles className="w-4 h-4 text-[#EC4899]" />
                    <h3 className="font-mc-heading text-base font-bold text-[#1E1E1E] dark:text-[#F1F5F9] uppercase">
                      {locale === 'ar' ? 'أماكن البناء والمناظر الطبيعية الخلابة' : 'Scenic & Building Spots'} ({filteredLandmarks.length})
                    </h3>
                  </div>
                  {filteredLandmarks.map((landmark) => (
                    <div key={landmark.id} id={`landmark-card-${landmark.id}`}>
                      <LandmarkCard
                        landmark={landmark}
                        isSelected={selectedLandmarkId === landmark.id}
                        onSelect={handleSelectLandmark}
                        edition={edition}
                      />
                    </div>
                  ))}
                </>
              )}

              {filteredAndSortedClusters.length > 0 && (
                <>
                  <div className="col-span-full flex items-center gap-2 pt-4 pb-1 border-b-2 border-[#5B8731]">
                    <Compass className="w-4 h-4 text-[#5B8731]" />
                    <h3 className="font-mc-heading text-base font-bold text-[#1E1E1E] dark:text-[#F1F5F9] uppercase">
                      {locale === 'ar' ? 'العناقيد والمراكز الهيكلية' : 'Structural Clusters'} ({filteredAndSortedClusters.length})
                    </h3>
                  </div>
                  {filteredAndSortedClusters.map((cluster) => (
                    <div key={cluster.id} id={`cluster-card-${cluster.id}`}>
                      <ClusterCard
                        cluster={cluster}
                        isSelected={selectedClusterId === cluster.id}
                        onSelect={handleSelectCluster}
                        onViewDetails={(c) => setModalCluster(c)}
                      />
                    </div>
                  ))}
                </>
              )}
            </>
          )}
        </div>
      ) : (
        <div>
          <SeedMap
            seed={canonicalSeed}
            version={minecraft_version}
            edition={edition}
            clusters={filteredAndSortedClusters}
            searchBounds={search}
            worldSpawn={data.world_spawn}
            discovery={discovery}
            landmarks={landmarks}
            anomalies={anomalies}
            strongholds={strongholds}
            selectedClusterId={selectedClusterId}
            onSelectCluster={handleMapSelectCluster}
            selectedLandmarkId={selectedLandmarkId}
            onSelectLandmark={handleMapSelectLandmark}
            className="h-[750px]"
          />
        </div>
      )}

      {/* Structure Details Modal */}
      <ClusterDetailsModal
        cluster={modalCluster}
        onClose={() => setModalCluster(null)}
        onLocateOnMap={(cluster) => {
          setSelectedClusterId(cluster.id);
          if (viewMode === 'cards') setViewMode('split');
        }}
      />

      {/* Phase 4: Waypoints Exporter Modal */}
      <WaypointsModal
        isOpen={showWaypointsModal}
        onClose={() => setShowWaypointsModal(false)}
        data={data}
      />

      {/* Phase 4: Postcard & Social Share Modal */}
      <PostcardModal
        isOpen={showPostcardModal}
        onClose={() => setShowPostcardModal(false)}
        data={data}
      />
    </section>
  );
}
