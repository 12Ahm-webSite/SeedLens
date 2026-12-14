'use client';

import React, { useState } from 'react';
import { Check, Copy, Compass, Layers, ShieldAlert, Waves, Sparkles } from 'lucide-react';
import { useLanguage } from '@/context/LanguageContext';
import type { PortalActivationStatus, PortalChunkSplitInfo, StrongholdAccessInfo } from '@/types/seedlens';

export interface EndPortalFrameGridProps {
  ring: number;
  staircaseX: number;
  staircaseZ: number;
  portalX: number;
  portalY: number;
  portalZ: number;
  facing?: string;
  eyeCount: number;
  eyeMask: number;
  frames?: boolean[];
  chunkSpan: number;
  isActivated: boolean;
  isSplitAnomaly?: boolean;
  status: PortalActivationStatus;
  distanceToSpawn: number;
  chunks?: PortalChunkSplitInfo[];
  access?: StrongholdAccessInfo;
  sourceTag?: string;
  compact?: boolean;
}

// Map 5x5 grid cell (r, c) -> index into PORTAL_EYE_LOCAL[0..11], or -1 for corner, -2 for 3x3 portal center
const GRID_CELL_MAP: number[][] = [
  [-1, 0, 1, 2, -1],
  [6, -2, -2, -2, 9],
  [7, -2, -2, -2, 10],
  [8, -2, -2, -2, 11],
  [-1, 3, 4, 5, -1],
];

export default function EndPortalFrameGrid({
  ring,
  staircaseX,
  staircaseZ,
  portalX,
  portalY,
  portalZ,
  facing = 'north',
  eyeCount,
  eyeMask,
  frames,
  chunkSpan,
  isActivated,
  isSplitAnomaly = false,
  status,
  distanceToSpawn,
  chunks,
  access,
  sourceTag,
  compact = false,
}: EndPortalFrameGridProps) {
  const { locale } = useLanguage();
  const isAr = locale === 'ar';
  const [copiedCmd, setCopiedCmd] = useState<string | null>(null);

  const eyeStates: boolean[] = Array.from({ length: 12 }, (_, idx) =>
    frames && idx < frames.length ? Boolean(frames[idx]) : ((eyeMask >> idx) & 1) === 1
  );

  const portalTp = `/tp ${portalX} ${portalY} ${portalZ}`;
  const stairTp = `/tp ${staircaseX} ~ ${staircaseZ}`;

  const copyTp = async (cmd: string) => {
    try {
      await navigator.clipboard.writeText(cmd);
      setCopiedCmd(cmd);
      setTimeout(() => setCopiedCmd((prev) => (prev === cmd ? null : prev)), 1500);
    } catch {
      // Clipboard blocked
    }
  };

  const statusBadge = (() => {
    if (isActivated || status === 'FULLY_ACTIVATED_12_EYE') {
      return {
        text: isAr ? '12/12 مفعّلة طبيعياً' : '12/12 Activated',
        cls: 'bg-[#047857] text-white border-[#34D399]',
      };
    }
    if (isSplitAnomaly || status === 'SPLIT_CHUNK_ANOMALY') {
      return {
        text: isAr ? `انقسام تشانك (${eyeCount}/12)` : `Chunk-Split (${eyeCount}/12)`,
        cls: 'bg-[#9333EA] text-white border-[#D8B4FE]',
      };
    }
    if (eyeCount === 0) {
      return {
        text: isAr ? '0/12 غير مفعّلة' : '0/12 Empty',
        cls: 'bg-[#475569] text-white border-[#94A3B8]',
      };
    }
    return {
      text: isAr ? `${eyeCount}/12 عيون جزئية` : `${eyeCount}/12 Partial`,
      cls: 'bg-[#0369A1] text-white border-[#38BDF8]',
    };
  })();

  return (
    <div
      className={`mc-gui-panel ${compact ? 'p-3' : 'p-4'} space-y-3 ${
        isActivated
          ? 'ring-2 ring-[#10B981] shadow-[0_0_16px_rgba(16,185,129,0.28)]'
          : isSplitAnomaly
            ? 'ring-2 ring-[#A855F7]'
            : ''
      }`}
    >
      {/* Header Row */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="px-2 py-0.5 text-[11px] font-mc-mono font-bold bg-[#1E293B] text-[#E2E8F0]">
            {isAr ? `الحلقة ${ring}` : `Ring ${ring}`}
          </span>
          <span className={`px-2 py-0.5 text-[11px] font-mc-mono font-bold border ${statusBadge.cls}`}>
            {isActivated && '✦ '}
            {statusBadge.text}
          </span>
          {chunkSpan > 1 && (
            <span className="px-2 py-0.5 text-[10px] font-mc-mono font-bold bg-[#581C87] text-[#F3E8FF] border border-[#C084FC] inline-flex items-center gap-1">
              <Layers className="w-3 h-3" />
              {isAr ? `${chunkSpan} تشانكات` : `${chunkSpan} chunks`}
            </span>
          )}
          {sourceTag && (
            <span className="px-2 py-0.5 text-[10px] font-mc-mono font-bold bg-[#312E81] text-[#E0E7FF]">
              {sourceTag}
            </span>
          )}
        </div>

        <span className="font-mc-mono text-xs font-bold text-[#3D5E1F] dark:text-[#89BD44]">
          {Math.round(distanceToSpawn).toLocaleString('en-US')}m
        </span>
      </div>

      {/* Main Content: 5x5 Pixel Frame Grid + Coordinates & Access Details */}
      <div className="flex flex-col sm:flex-row items-start gap-4">
        {/* 5x5 End Portal Visual Matrix */}
        <div
          className="shrink-0 bg-[#111318] p-2 border-2 border-[#374151] shadow-inner"
          aria-label={isAr ? `مخطط إطارات البوابة: ${eyeCount} من 12` : `End Portal frame grid: ${eyeCount} of 12 eyes`}
          dir="ltr"
        >
          <div className="grid grid-cols-5 gap-1">
            {GRID_CELL_MAP.flatMap((row, r) =>
              row.map((cellCode, c) => {
                if (cellCode === -1) {
                  return <div key={`${r}-${c}`} className="w-5 h-5" aria-hidden="true" />;
                }
                if (cellCode === -2) {
                  return (
                    <div
                      key={`${r}-${c}`}
                      className={`w-5 h-5 border ${
                        isActivated
                          ? 'bg-gradient-to-br from-[#3B0764] via-[#1E1B4B] to-[#0F172A] border-[#A855F7] shadow-[inset_0_0_6px_rgba(192,132,252,0.85)]'
                          : 'bg-[#090B0E] border-[#1F2937]'
                      }`}
                      title={isActivated ? 'End Portal Active' : 'Portal Interior'}
                    />
                  );
                }
                const lit = eyeStates[cellCode];
                return (
                  <div
                    key={`${r}-${c}`}
                    title={
                      isAr
                        ? `إطار #${cellCode + 1}: ${lit ? 'عين إندر مثبّتة' : 'فارغ'}`
                        : `Frame #${cellCode + 1}: ${lit ? 'Eye of Ender' : 'Empty'}`
                    }
                    className={`w-5 h-5 flex items-center justify-center text-[11px] font-bold border transition-colors ${
                      lit
                        ? 'bg-[#065F46] border-[#34D399] text-[#A7F3D0] shadow-[0_0_6px_rgba(52,211,153,0.65)]'
                        : 'bg-[#B5B38E] border-[#6B6A4E] text-[#3F3F2B]'
                    }`}
                  >
                    {lit ? '✦' : ''}
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* Exact Coordinates & Access Details */}
        <div className="flex-1 min-w-0 space-y-2 w-full">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 font-mc-mono text-xs text-[#1E1E1E] dark:text-[#E2E8F0]" dir="ltr">
            <div className="bg-black/10 dark:bg-black/35 px-2.5 py-1.5 border border-[#7B7B7B]/30">
              <div className="text-[10px] text-[#555555] dark:text-[#94A3B8] uppercase">
                {isAr ? 'غرفة البوابة (Portal Room)' : 'Portal Room (Exact Y)'}
              </div>
              <div className="font-bold text-[#047857] dark:text-[#34D399]">
                X:{portalX} Y:{portalY} Z:{portalZ}
              </div>
              <div className="text-[10px] text-[#555555] dark:text-[#94A3B8]">
                Facing: <span className="uppercase font-bold">{facing}</span> · {eyeCount}/12 Eyes
              </div>
            </div>

            <div className="bg-black/10 dark:bg-black/35 px-2.5 py-1.5 border border-[#7B7B7B]/30">
              <div className="text-[10px] text-[#555555] dark:text-[#94A3B8] uppercase">
                {isAr ? 'الدرج اللولبي (Staircase)' : 'Spiral Staircase'}
              </div>
              <div className="font-bold">
                X:{staircaseX} ~ Z:{staircaseZ}
              </div>
              {access && (
                <div className="text-[10px] text-[#555555] dark:text-[#94A3B8]">
                  {isAr
                    ? `المسافة للغرفة: ${access.staircase_to_portal_distance.toFixed(0)}m`
                    : `To Portal: ${access.staircase_to_portal_distance.toFixed(0)}m`}
                </div>
              )}
            </div>
          </div>

          {/* Access & Hazards Badges (Step 5) */}
          {access && (
            <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-mc-mono">
              <span className="px-2 py-0.5 bg-[#E2E8F0] dark:bg-[#1E293B] text-[#1E293B] dark:text-[#CBD5E1] inline-flex items-center gap-1">
                <Compass className="w-3 h-3 text-[#5B8731] dark:text-[#89BD44]" />
                {isAr
                  ? `عمق الحفر ~${access.dig_depth} بلوك (السطح Y:${access.surface_y})`
                  : `Dig depth ~${access.dig_depth} blocks (Surface Y:${access.surface_y})`}
              </span>
              {access.is_ocean_surface && (
                <span className="px-2 py-0.5 bg-[#0C4A6E] text-[#BAE6FD] inline-flex items-center gap-1 font-bold">
                  <Waves className="w-3 h-3" />
                  {isAr ? 'سطح محيط — جهّز أبواباً/تنفساً' : 'Ocean surface above'}
                </span>
              )}
              {access.nearby_trial_chambers && (
                <span className="px-2 py-0.5 bg-[#7C2D12] text-[#FED7AA] inline-flex items-center gap-1 font-bold">
                  <ShieldAlert className="w-3 h-3" />
                  {isAr ? 'قرب غرف المحاكمة' : 'Trial Chambers nearby'}
                </span>
              )}
              {access.nearby_ancient_city && (
                <span className="px-2 py-0.5 bg-[#164E63] text-[#A5F3FC] inline-flex items-center gap-1 font-bold">
                  <Sparkles className="w-3 h-3" />
                  {isAr ? 'قرب مدينة قديمة (واردن)' : 'Ancient City nearby'}
                </span>
              )}
            </div>
          )}

          {/* Chunk Split Breakdown when spanning > 1 chunk */}
          {chunks && chunks.length > 1 && (
            <div className="p-2 bg-black/10 dark:bg-black/30 border border-[#A855F7]/40 text-[10px] font-mc-mono text-[#2E2E2E] dark:text-[#E2E8F0] space-y-1">
              <div className="font-bold text-[#7E22CE] dark:text-[#D8B4FE]">
                {isAr
                  ? `توزيع الإطارات عبر ${chunks.length} تشانكات (${isSplitAnomaly ? 'شذوذ محتمل — يُنصح بالتحقق الميداني' : 'انقسام حدود طبيعي'}):`
                  : `Frames split across ${chunks.length} chunks (${isSplitAnomaly ? 'Suspected Glitch — verify in-game' : 'Cross-chunk layout'}):`}
              </div>
              <div className="flex flex-wrap gap-2" dir="ltr">
                {chunks.map((c) => (
                  <span
                    key={`${c.cx},${c.cz}`}
                    className={`px-1.5 py-0.5 ${c.all_rolled ? 'bg-[#065F46] text-white' : 'bg-[#334155] text-[#E2E8F0]'}`}
                  >
                    Chunk ({c.cx},{c.cz}): {c.eye_count} eyes{c.all_rolled ? ' [ALL-12]' : ''}
                  </span>
                ))}
              </div>
            </div>
          )}

          {/* Dual /tp Copy Buttons */}
          <div className="flex flex-wrap items-center gap-2 pt-0.5" dir="ltr">
            <button
              type="button"
              onClick={() => copyTp(portalTp)}
              className="px-2.5 py-1 mc-btn-green text-xs font-mc-mono font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              {copiedCmd === portalTp ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copiedCmd === portalTp ? (isAr ? '✓ نُسخ' : '✓ Copied') : portalTp}</span>
            </button>
            <button
              type="button"
              onClick={() => copyTp(stairTp)}
              className="px-2.5 py-1 mc-button text-xs font-mc-mono font-bold text-[#1E1E1E] dark:text-[#E2E8F0] inline-flex items-center gap-1.5 cursor-pointer"
            >
              {copiedCmd === stairTp ? <Check className="w-3.5 h-3.5 text-[#10B981]" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copiedCmd === stairTp ? (isAr ? '✓ نُسخ' : '✓ Copied') : `Stairs: ${stairTp}`}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
