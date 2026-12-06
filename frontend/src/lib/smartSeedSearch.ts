import { analyzeSeed, findDreamSeed, reportWasmTelemetry } from '@/lib/api';
import { DEFAULT_VERSION, generateRandomSeed64, getVersionFeatures, validateVersion } from '@/lib/validation';
import type { AnalyzeSuccessResponse, PlaystylePresetId, WishlistQuery } from '@/types/seedlens';

export type MinecraftEdition = 'java' | 'bedrock';
export type CardinalDirection = 'north' | 'south' | 'east' | 'west';
export type MatchTier = 'Exact Match' | 'Strong Match' | 'Partial Match';

export type SupportedStructureId =
  | 'Village'
  | 'Woodland Mansion'
  | 'Ancient City'
  | 'Stronghold'
  | 'Desert Pyramid'
  | 'Jungle Temple'
  | 'Pillager Outpost'
  | 'Ocean Monument'
  | 'Shipwreck'
  | 'Trail Ruins'
  | 'Trial Chambers';

export type SupportedBiomeId =
  | 'cherry_grove'
  | 'pale_garden'
  | 'mountain_crater'
  | 'epic_clifftop'
  | 'prime_building_basin'
  | 'isolated_island'
  | 'deep_chasm_lake';

export interface StructureRequirement {
  type: SupportedStructureId;
  maxDistance?: number;
  direction?: CardinalDirection;
  mandatoryDistance?: boolean;
}

export interface ParsedSearchCriteria {
  rawPrompt: string;
  edition: MinecraftEdition;
  editionExplicit: boolean;
  version: string;
  versionExplicit: boolean;
  structures: StructureRequirement[];
  biomes: SupportedBiomeId[];
  spawnNear: boolean;
  spawnRadius: number;
  closeTogether: boolean;
  maxDistance: number;
  wantsAnomaly: boolean;
  presetHint?: PlaystylePresetId;
  unsupportedMentions: string[];
  clarifications: { id: string; ar: string; en: string; choices?: { labelAr: string; labelEn: string; patch: Partial<ParsedSearchCriteria> }[] }[];
  warnings: { ar: string; en: string }[];
}

export interface VerifiedLocationItem {
  kind: 'structure' | 'biome';
  name: string;
  labelAr: string;
  x: number;
  y?: number;
  z: number;
  distanceToSpawn: number;
  direction: CardinalDirection;
  viability: string;
  satisfied: boolean;
}

export interface ConditionCheck {
  labelAr: string;
  labelEn: string;
  weight: number;
  passed: boolean;
  partial?: boolean;
  verified: boolean;
  detailAr: string;
  detailEn: string;
}

export interface SmartSearchCandidateResult {
  seed: string;
  edition: MinecraftEdition;
  version: string;
  matchTier: MatchTier;
  matchPercent: number;
  spawn: { x: number; z: number };
  locations: VerifiedLocationItem[];
  clusterSpanMeters?: number;
  clusterCenter?: { x: number; z: number };
  coLocated?: boolean;
  checks: ConditionCheck[];
  explanationAr: string;
  explanationEn: string;
  bedrockUnverifiedStructures: boolean;
  analysis: AnalyzeSuccessResponse;
}

export const STRUCTURE_CATALOG: { id: SupportedStructureId; ar: string; en: string; minVersion?: string }[] = [
  { id: 'Village', ar: 'قرية', en: 'Village' },
  { id: 'Stronghold', ar: 'بوابة الإند (Stronghold)', en: 'Stronghold (End Portal)' },
  { id: 'Woodland Mansion', ar: 'قصر الغابة (مانشن)', en: 'Woodland Mansion' },
  { id: 'Ancient City', ar: 'مدينة قديمة', en: 'Ancient City', minVersion: '1.19.4' },
  { id: 'Trial Chambers', ar: 'غرف المحاكمة', en: 'Trial Chambers', minVersion: '1.21.1' },
  { id: 'Desert Pyramid', ar: 'معبد صحراوي', en: 'Desert Pyramid' },
  { id: 'Jungle Temple', ar: 'معبد الأدغال', en: 'Jungle Temple' },
  { id: 'Pillager Outpost', ar: 'مخفر اللصوص', en: 'Pillager Outpost' },
  { id: 'Ocean Monument', ar: 'معبد المحيط', en: 'Ocean Monument' },
  { id: 'Shipwreck', ar: 'حطام سفينة', en: 'Shipwreck' },
  { id: 'Trail Ruins', ar: 'آثار المسار', en: 'Trail Ruins', minVersion: '1.20.6' },
];

export const BIOME_CATALOG: { id: SupportedBiomeId; ar: string; en: string; minVersion?: string }[] = [
  { id: 'cherry_grove', ar: 'غابة / فوهة كرز', en: 'Cherry Grove / Caldera', minVersion: '1.20.6' },
  { id: 'pale_garden', ar: 'الحديقة الشاحبة', en: 'Pale Garden', minVersion: '1.21.4' },
  { id: 'isolated_island', ar: 'جزيرة نجاة', en: 'Survival Island' },
  { id: 'mountain_crater', ar: 'فوهة / قمم جبلية', en: 'Mountain Crater / Peaks' },
  { id: 'epic_clifftop', ar: 'جرف وإطلالة شاهقة', en: 'Epic Clifftop Vista' },
  { id: 'prime_building_basin', ar: 'أرض مستوية للبناء', en: 'Flat Building Basin' },
  { id: 'deep_chasm_lake', ar: 'فوهة هاوية وبحيرة', en: 'Deep Chasm & Lake' },
];

const STRUCTURE_PATTERNS: { id: SupportedStructureId; re: RegExp }[] = [
  { id: 'Village', re: /\bvillages?\b|قرية|القرية|قرى|قرويين|القرى|عاصمة تجارية|تجمع القرى/i },
  { id: 'Stronghold', re: /\bstrongholds?\b|\bend portal\b|بوابة الإند|سترونق هولد|سترونج هولد/i },
  { id: 'Woodland Mansion', re: /\bmansions?\b|woodland mansion|قصر الغابة|قصر|مانشن|القصر/i },
  { id: 'Ancient City', re: /\bancient cit(?:y|ies)\b|deep dark|مدينة قديمة|المدينة القديمة|مدن قديمة|أعماق|سكالك/i },
  { id: 'Trial Chambers', re: /\btrial chambers?\b|trial|غرف محاكمة|غرفة محاكمة|غرف المحاكمة|تريال/i },
  { id: 'Desert Pyramid', re: /\bdesert (?:temple|pyramid)s?\b|\bpyramid\b|معبد صحراوي|هرم صحراوي|معبد الصحراء/i },
  { id: 'Jungle Temple', re: /\bjungle temples?\b|معبد الغابة|معبد أدغال|معبد الأدغال/i },
  { id: 'Pillager Outpost', re: /\bpillager outposts?\b|\boutposts?\b|مخفر|برج اللصوص|بيلاجر|أوت بوست/i },
  { id: 'Ocean Monument', re: /\bocean monuments?\b|\bmonuments?\b|معبد المحيط|نصب المحيط|معبد بحري/i },
  { id: 'Shipwreck', re: /\bshipwrecks?\b|حطام سفينة|سفينة غارقة|السفينة/i },
  { id: 'Trail Ruins', re: /\btrail ruins?\b|آثار المسار|أطلال/i },
];

const BIOME_PATTERNS: { id: SupportedBiomeId; re: RegExp }[] = [
  { id: 'cherry_grove', re: /\bcherry\b|\bsakura\b|كرز|الكرز|ساكورا/i },
  { id: 'pale_garden', re: /\bpale garden\b|\bcreaking\b|شاحبة|الشاحبة|باهتة|كريكنج/i },
  { id: 'isolated_island', re: /\bislands?\b|جزيرة|جزر/i },
  { id: 'mountain_crater', re: /\bcrater\b|\bmountains?\b|\bpeaks?\b|فوهة جبل|فوهات|جبال|جبلية|قمم|ثلج/i },
  { id: 'epic_clifftop', re: /\bcliff(?:top)?s?\b|\bvista\b|جرف|جروف|إطلالة|مطل/i },
  { id: 'prime_building_basin', re: /\bflat\b|\bplains?\b|\bbasin\b|\bbuild(?:ing)?\b|مستوية|سهول|سهل|للبناء|بناء/i },
  { id: 'deep_chasm_lake', re: /\bchasm\b|\bsinkhole\b|\bdeep lake\b|هاوية|بحيرة عميقة/i },
];

const UNSUPPORTED_PATTERNS: { label: string; re: RegExp }[] = [
  { label: 'Custom Towers / Docks / Castles', re: /\bdocks?\b|\bwatchtowers?\b|رصيف بحري|ميناء/i },
];

function extractDirection(text: string): CardinalDirection | undefined {
  if (/\bnorth\b|شمال/i.test(text)) return 'north';
  if (/\bsouth\b|جنوب/i.test(text)) return 'south';
  if (/\beast\b|شرق/i.test(text)) return 'east';
  if (/\bwest\b|غرب/i.test(text)) return 'west';
  return undefined;
}

function extractDistanceLimit(text: string): { distance?: number; isExplicit: boolean } {
  const numMatch = text.match(/(?:within|under|less than|max|<=|<|ضمن|أقل من|تحت|بحد|بمسافة|حد أقصى)?\s*(\d{2,4})\s*(?:blocks?|m\b|meters?|بلوكا?ً?|متر|م\b)/i);
  if (numMatch) {
    const val = parseInt(numMatch[1], 10);
    if (val >= 50 && val <= 5000) return { distance: val, isExplicit: true };
  }
  if (/close to spawn|near spawn|at spawn|قريب من البداية|قريب من السبون|عند السبون|عند البداية|جنب السبون/i.test(text)) {
    return { distance: 800, isExplicit: false };
  }
  return { isExplicit: false };
}

export function getDirectionFromSpawn(x: number, z: number, spawn: { x: number; z: number }): CardinalDirection {
  const dx = x - spawn.x;
  const dz = z - spawn.z;
  if (Math.abs(dz) >= Math.abs(dx)) {
    return dz <= 0 ? 'north' : 'south';
  }
  return dx >= 0 ? 'east' : 'west';
}

export function parseNaturalSeedRequest(
  input: string,
  defaultVersion: string = DEFAULT_VERSION,
  defaultEdition: MinecraftEdition = 'java'
): ParsedSearchCriteria {
  const text = input.trim();
  const normalized = text.replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));

  let edition: MinecraftEdition = defaultEdition;
  let editionExplicit = false;
  if (/\bbedrock\b|بيدروك|بيد روك|جوال/i.test(normalized)) {
    edition = 'bedrock';
    editionExplicit = true;
  } else if (/\bjava\b|جافا/i.test(normalized)) {
    edition = 'java';
    editionExplicit = true;
  }

  let version = validateVersion(defaultVersion).version;
  let versionExplicit = false;
  const verMatch = normalized.match(/\b((?:1\.(?:18|19|20|21)(?:\.\d{1,2})?)|(?:26\.[1-3]))\b/);
  if (verMatch) {
    const resolved = validateVersion(verMatch[1]);
    if (resolved.valid) {
      version = resolved.version;
      versionExplicit = true;
    }
  } else if (/winter[- ]drop/i.test(normalized)) {
    version = '1.21.4';
    versionExplicit = true;
  }

  const direction = extractDirection(normalized);
  const { distance: explicitDist, isExplicit: distExplicit } = extractDistanceLimit(normalized);
  const maxDistance = explicitDist ?? 2000;

  const structures: StructureRequirement[] = [];
  for (const pat of STRUCTURE_PATTERNS) {
    if (pat.re.test(normalized)) {
      structures.push({
        type: pat.id,
        maxDistance: explicitDist,
        mandatoryDistance: distExplicit,
        direction,
      });
    }
  }

  const biomes: SupportedBiomeId[] = [];
  for (const pat of BIOME_PATTERNS) {
    if (pat.re.test(normalized)) {
      biomes.push(pat.id);
    }
  }

  const spawnNear =
    /spawn|البداية|السبون|نقطة الانطلاق|قريب/i.test(normalized) || (explicitDist !== undefined && explicitDist <= 1000);
  const spawnRadius = explicitDist && explicitDist <= 1200 ? explicitDist : 800;
  const closeTogether =
    /together|close|combo|multi|cluster|crazy|متقارب|مع بعض|جنب بعض|قريبة من بعض|عدة هياكل|فائق|أسطوري/i.test(normalized) ||
    structures.length + biomes.length >= 2;
  const wantsAnomaly = /glitch|anomaly|monolith|infinite mineshaft|void end|قلتش|خارق|شاذ|مكسور/i.test(normalized);

  const unsupportedMentions = UNSUPPORTED_PATTERNS.filter((p) => p.re.test(normalized)).map((p) => p.label);

  const warnings: { ar: string; en: string }[] = [];
  const clarifications: ParsedSearchCriteria['clarifications'] = [];
  const features = getVersionFeatures(version);

  if (biomes.includes('cherry_grove') && !features.hasCherryGroves) {
    warnings.push({
      ar: `غابات الكرز غير موجودة في إصدار ${version} (تبدأ من 1.20+). يُنصح بالتبديل إلى 1.21.4.`,
      en: `Cherry Groves do not exist in ${version} (introduced in 1.20+). Consider switching to 1.21.4.`,
    });
  }
  if (biomes.includes('pale_garden') && !features.hasPaleGarden) {
    warnings.push({
      ar: `الحديقة الشاحبة غير موجودة في ${version} (تبدأ من 1.21.4).`,
      en: `Pale Garden only exists in 1.21.4+.`,
    });
  }
  if (structures.some((s) => s.type === 'Trial Chambers') && !features.hasTrialChambers) {
    warnings.push({
      ar: `غرف المحاكمة تبدأ من إصدار 1.21+.`,
      en: `Trial Chambers require Minecraft 1.21+.`,
    });
  }
  if (structures.some((s) => s.type === 'Ancient City') && !features.hasAncientCity) {
    warnings.push({
      ar: `المدن القديمة تبدأ من إصدار 1.19+.`,
      en: `Ancient Cities require Minecraft 1.19+.`,
    });
  }

  if (edition === 'bedrock' && structures.length > 0) {
    warnings.push({
      ar: 'ملاحظة فنية لـ Bedrock: التضاريس والبيومات متطابقة 100% مع Java في 1.18+، لكن إحداثيات الهياكل تختلف ولا تُعدّ مُتحقّقة رسمياً لـ Bedrock.',
      en: 'Bedrock accuracy note: Terrain/biomes have ~100% parity in 1.18+, but structure coordinates differ from Java and are marked unverified for Bedrock.',
    });
  }

  if (unsupportedMentions.length > 0) {
    warnings.push({
      ar: `قدرات غير مدعومة حالياً في محرك التحقق: ${unsupportedMentions.join('، ')} — ولن ندّعي التحقق منها.`,
      en: `Unsupported in current engine verifier: ${unsupportedMentions.join(', ')} — will be marked unverified.`,
    });
  }

  if (structures.length === 0 && biomes.length === 0 && !wantsAnomaly) {
    clarifications.push({
      id: 'ambiguous_goal',
      ar: 'الطلب عام أو ذاتي ("جميل / قوي"). ماذا تفضل بالضبط؟',
      en: 'Your request is subjective. What kind of world do you prefer?',
      choices: [
        { labelAr: '🌸 فوهة كرز جبلية + قرية', labelEn: '🌸 Cherry Grove + Village', patch: { biomes: ['cherry_grove'], structures: [{ type: 'Village' }] } },
        { labelAr: '🏰 أرض مستوية للبناء + قرية', labelEn: '🏰 Flat Building Basin + Village', patch: { biomes: ['prime_building_basin'], structures: [{ type: 'Village' }] } },
        { labelAr: '⚔️ غرف محاكمة + مدينة قديمة', labelEn: '⚔️ Trial Chambers + Ancient City', patch: { structures: [{ type: 'Trial Chambers' }, { type: 'Ancient City' }] } },
      ],
    });
  }

  let presetHint: PlaystylePresetId | undefined;
  if (wantsAnomaly) presetHint = 'glitch_hunter';
  else if (biomes.includes('cherry_grove')) presetHint = 'aesthetic_creator';
  else if (biomes.includes('isolated_island')) presetHint = 'castaway_survivor';
  else if (biomes.includes('prime_building_basin')) presetHint = 'mega_builder';
  else if (structures.some((s) => s.type === 'Trial Chambers' || s.type === 'Ancient City')) presetHint = 'dungeon_raider';
  else if (structures.some((s) => s.type === 'Village')) presetHint = 'economy_mogul';

  return {
    rawPrompt: text,
    edition,
    editionExplicit,
    version,
    versionExplicit,
    structures,
    biomes,
    spawnNear,
    spawnRadius,
    closeTogether,
    maxDistance,
    wantsAnomaly,
    presetHint,
    unsupportedMentions,
    clarifications,
    warnings,
  };
}

interface CandidatePoint {
  kind: 'structure' | 'biome';
  reqIndex: number;
  name: string;
  labelAr: string;
  x: number;
  y?: number;
  z: number;
  dist: number;
  direction: CardinalDirection;
  viability: string;
  withinLimit: boolean;
  matchesDir: boolean;
}

/**
 * Picks one candidate per requested requirement so all chosen targets are
 * co-located in the tightest single area (minimum pairwise span), instead of
 * picking each target closest to spawn on opposite sides of the world.
 */
function pickCoLocatedCombination(groups: CandidatePoint[][]): CandidatePoint[] {
  const nonEmpty = groups.filter((g) => g.length > 0);
  if (nonEmpty.length === 0) return [];
  if (nonEmpty.length === 1) {
    const preferred = nonEmpty[0].find((p) => p.withinLimit && p.matchesDir);
    return [preferred || nonEmpty[0][0]];
  }

  let bestCombo: CandidatePoint[] = nonEmpty.map((g) => g.find((p) => p.withinLimit && p.matchesDir) || g[0]);
  let bestScore = Infinity;

  for (let gIdx = 0; gIdx < nonEmpty.length; gIdx++) {
    for (const anchor of nonEmpty[gIdx]) {
      const combo: CandidatePoint[] = [];
      for (let j = 0; j < nonEmpty.length; j++) {
        if (j === gIdx) {
          combo.push(anchor);
          continue;
        }
        let nearest = nonEmpty[j][0];
        let bestD = Infinity;
        for (const cand of nonEmpty[j]) {
          const d = Math.hypot(cand.x - anchor.x, cand.z - anchor.z);
          const penalty = (cand.withinLimit && cand.matchesDir ? 0 : 10000);
          if (d + penalty < bestD) {
            bestD = d + penalty;
            nearest = cand;
          }
        }
        combo.push(nearest);
      }

      let maxSpan = 0;
      for (let a = 0; a < combo.length; a++) {
        for (let b = a + 1; b < combo.length; b++) {
          const span = Math.hypot(combo[a].x - combo[b].x, combo[a].z - combo[b].z);
          if (span > maxSpan) maxSpan = span;
        }
      }
      const failedConstraints = combo.filter((c) => !c.withinLimit || !c.matchesDir).length;
      const avgDist = combo.reduce((s, c) => s + c.dist, 0) / combo.length;
      const score = failedConstraints * 50000 + maxSpan + avgDist * 0.12;

      if (score < bestScore) {
        bestScore = score;
        bestCombo = combo;
      }
    }
  }

  return bestCombo;
}

export function evaluateSeedAgainstCriteria(
  analysis: AnalyzeSuccessResponse,
  criteria: ParsedSearchCriteria
): SmartSearchCandidateResult {
  const spawn = analysis.world_spawn || { x: 0, z: 0 };
  const allStructures = new Map<string, { type: string; x: number; z: number; dist: number; status: string }>();

  for (const cl of analysis.clusters || []) {
    for (const s of cl.structures || []) {
      const key = `${s.type}:${s.x}:${s.z}`;
      if (!allStructures.has(key)) {
        allStructures.set(key, {
          type: s.type,
          x: s.x,
          z: s.z,
          dist: s.distance_to_spawn,
          status: s.viability_status || 'biome_viable',
        });
      }
    }
  }
  for (const ds of analysis.discovery?.structures || []) {
    const key = `${ds.type}:${ds.x}:${ds.z}`;
    if (!allStructures.has(key)) {
      allStructures.set(key, {
        type: ds.type,
        x: ds.x,
        z: ds.z,
        dist: ds.distance_to_spawn,
        status: ds.viability_status || 'biome_viable',
      });
    }
  }
  for (const sh of analysis.strongholds?.structures || []) {
    const key = `Stronghold:${sh.x}:${sh.z}`;
    if (!allStructures.has(key)) {
      allStructures.set(key, {
        type: 'Stronghold',
        x: sh.x,
        z: sh.z,
        dist: sh.distance_to_spawn,
        status: 'biome_viable',
      });
    }
  }

  const flatStructures = Array.from(allStructures.values());
  const spots = analysis.landmarks?.spots || [];
  const locations: VerifiedLocationItem[] = [];
  const checks: ConditionCheck[] = [];
  const bedrockUnverifiedStructures = criteria.edition === 'bedrock' && criteria.structures.length > 0;

  let mandatoryFailed = false;
  let scoreSum = 0;
  let weightSum = 0;

  // Build candidate pools for structures + biomes so co-location solver can pair them together
  const structureGroups: CandidatePoint[][] = [];
  for (let idx = 0; idx < criteria.structures.length; idx++) {
    const req = criteria.structures[idx];
    const limit = req.maxDistance ?? criteria.maxDistance;
    const catEntry = STRUCTURE_CATALOG.find((c) => c.id === req.type);
    const matches = flatStructures
      .filter((s) => s.type.toLowerCase() === req.type.toLowerCase() && s.status !== 'terrain_unlikely')
      .sort((a, b) => a.dist - b.dist)
      .slice(0, 45)
      .map((s) => {
        const dir = getDirectionFromSpawn(s.x, s.z, spawn);
        return {
          kind: 'structure' as const,
          reqIndex: idx,
          name: req.type,
          labelAr: catEntry?.ar || req.type,
          x: s.x,
          z: s.z,
          dist: s.dist,
          direction: dir,
          viability: bedrockUnverifiedStructures ? 'java_only_unverified' : s.status,
          withinLimit: s.dist <= limit,
          matchesDir: !req.direction || dir === req.direction,
        };
      });
    structureGroups.push(matches);
  }

  const biomeGroups: CandidatePoint[][] = [];
  for (let idx = 0; idx < criteria.biomes.length; idx++) {
    const bReq = criteria.biomes[idx];
    const meta = BIOME_CATALOG.find((b) => b.id === bReq);
    const matches = spots
      .filter((sp) => {
        if (bReq === 'cherry_grove') {
          return sp.category === 'cherry_caldera' || sp.category === 'cherry_grove' || sp.primary_biome.includes('cherry');
        }
        return sp.category === bReq || sp.primary_biome === bReq;
      })
      .sort((a, b) => a.distance_to_spawn - b.distance_to_spawn)
      .slice(0, 30)
      .map((sp) => ({
        kind: 'biome' as const,
        reqIndex: idx,
        name: meta?.en || bReq,
        labelAr: meta?.ar || sp.name_ar,
        x: sp.x,
        y: sp.y,
        z: sp.z,
        dist: sp.distance_to_spawn,
        direction: getDirectionFromSpawn(sp.x, sp.z, spawn),
        viability: 'biome_verified',
        withinLimit: sp.distance_to_spawn <= Math.max(criteria.maxDistance, 2500),
        matchesDir: true,
      }));
    biomeGroups.push(matches);
  }

  const combinedGroups = [...structureGroups, ...biomeGroups];
  const chosenPoints = criteria.closeTogether
    ? pickCoLocatedCombination(combinedGroups)
    : combinedGroups.filter((g) => g.length > 0).map((g) => g.find((p) => p.withinLimit && p.matchesDir) || g[0]);

  const chosenStructures = chosenPoints.filter((p) => p.kind === 'structure');
  const chosenBiomes = chosenPoints.filter((p) => p.kind === 'biome');

  // 1. Structures (30%)
  if (criteria.structures.length > 0) {
    weightSum += 30;
    let metCount = 0;
    let dirDistPassed = 0;

    for (let idx = 0; idx < criteria.structures.length; idx++) {
      const req = criteria.structures[idx];
      const chosen = chosenStructures.find((c) => c.reqIndex === idx);
      if (!chosen) {
        mandatoryFailed = true;
        continue;
      }

      const ok = !bedrockUnverifiedStructures && chosen.withinLimit && chosen.matchesDir;
      if (req.mandatoryDistance && !chosen.withinLimit) mandatoryFailed = true;
      if (req.direction && !chosen.matchesDir) mandatoryFailed = true;

      metCount += 1;
      if (chosen.withinLimit && chosen.matchesDir) dirDistPassed += 1;

      locations.push({
        kind: 'structure',
        name: chosen.name,
        labelAr: chosen.labelAr,
        x: chosen.x,
        z: chosen.z,
        distanceToSpawn: Math.round(chosen.dist),
        direction: chosen.direction,
        viability: chosen.viability,
        satisfied: ok,
      });
    }

    const structRatio = metCount / criteria.structures.length;
    if (metCount < criteria.structures.length) mandatoryFailed = true;
    scoreSum += bedrockUnverifiedStructures ? 0 : 30 * structRatio;

    checks.push({
      labelAr: 'الهياكل المطلوبة',
      labelEn: 'Requested Structures',
      weight: 30,
      passed: !bedrockUnverifiedStructures && metCount === criteria.structures.length,
      partial: !bedrockUnverifiedStructures && metCount > 0 && metCount < criteria.structures.length,
      verified: !bedrockUnverifiedStructures,
      detailAr: bedrockUnverifiedStructures
        ? 'تم العثور عليها وفق قواعد Java (غير موثقة لإحداثيات Bedrock)'
        : `تحقق ${metCount} من ${criteria.structures.length} هيكل`,
      detailEn: bedrockUnverifiedStructures
        ? 'Located using Java rules only (unverified for Bedrock)'
        : `${metCount}/${criteria.structures.length} verified`,
    });

    // 2. Distances & Direction (25%)
    weightSum += 25;
    const distRatio = dirDistPassed / criteria.structures.length;
    scoreSum += 25 * distRatio;
    checks.push({
      labelAr: 'المسافة والاتجاه عن البداية',
      labelEn: 'Distance & Direction',
      weight: 25,
      passed: dirDistPassed === criteria.structures.length,
      partial: dirDistPassed > 0 && dirDistPassed < criteria.structures.length,
      verified: !bedrockUnverifiedStructures,
      detailAr: `${dirDistPassed}/${criteria.structures.length} ضمن نطاق ${criteria.maxDistance}m`,
      detailEn: `${dirDistPassed}/${criteria.structures.length} within ${criteria.maxDistance}m`,
    });
  }

  // 3. Biomes / Landmarks (20%)
  if (criteria.biomes.length > 0) {
    weightSum += 20;
    let biomeMet = 0;

    for (let idx = 0; idx < criteria.biomes.length; idx++) {
      const chosen = chosenBiomes.find((c) => c.reqIndex === idx);
      if (chosen) {
        biomeMet += 1;
        locations.push({
          kind: 'biome',
          name: chosen.name,
          labelAr: chosen.labelAr,
          x: chosen.x,
          y: chosen.y,
          z: chosen.z,
          distanceToSpawn: Math.round(chosen.dist),
          direction: chosen.direction,
          viability: chosen.viability,
          satisfied: chosen.withinLimit,
        });
      } else {
        mandatoryFailed = true;
      }
    }

    scoreSum += 20 * (biomeMet / criteria.biomes.length);
    checks.push({
      labelAr: 'البيومات والمعالم المطلوبة',
      labelEn: 'Requested Biomes',
      weight: 20,
      passed: biomeMet === criteria.biomes.length,
      partial: biomeMet > 0 && biomeMet < criteria.biomes.length,
      verified: true,
      detailAr: `تحقق ${biomeMet} من ${criteria.biomes.length} معلم/بيوم`,
      detailEn: `${biomeMet}/${criteria.biomes.length} biomes verified`,
    });
  }

  // 4. Spawn Preference (15%)
  if (criteria.spawnNear) {
    weightSum += 15;
    const minLocDist = locations.length > 0 ? Math.min(...locations.map((l) => l.distanceToSpawn)) : Infinity;
    const okSpawn = minLocDist <= criteria.spawnRadius;
    scoreSum += okSpawn ? 15 : minLocDist <= criteria.spawnRadius * 1.6 ? 8 : 0;
    checks.push({
      labelAr: 'القرب من نقطة البداية (Spawn)',
      labelEn: 'Spawn Proximity',
      weight: 15,
      passed: okSpawn,
      partial: !okSpawn && minLocDist <= criteria.spawnRadius * 1.6,
      verified: !bedrockUnverifiedStructures || locations.some((l) => l.kind === 'biome'),
      detailAr: Number.isFinite(minLocDist) ? `أقرب هدف على بُعد ${minLocDist}m` : 'لا توجد أهداف قريبة',
      detailEn: Number.isFinite(minLocDist) ? `Nearest target ${minLocDist}m from spawn` : 'No nearby target',
    });
  }

  // Compute pairwise span & cluster center across all chosen locations
  let clusterSpanMeters: number | undefined;
  let clusterCenter: { x: number; z: number } | undefined;
  let coLocated: boolean | undefined;

  if (locations.length >= 2) {
    let maxPair = 0;
    for (let i = 0; i < locations.length; i++) {
      for (let j = i + 1; j < locations.length; j++) {
        const d = Math.hypot(locations[i].x - locations[j].x, locations[i].z - locations[j].z);
        if (d > maxPair) maxPair = d;
      }
    }
    clusterSpanMeters = Math.round(maxPair);
    clusterCenter = {
      x: Math.round(locations.reduce((s, l) => s + l.x, 0) / locations.length),
      z: Math.round(locations.reduce((s, l) => s + l.z, 0) / locations.length),
    };
  } else if (locations.length === 1) {
    clusterSpanMeters = 0;
    clusterCenter = { x: locations[0].x, z: locations[0].z };
    coLocated = true;
  }

  // 5. Additional Preferences (10%) — Strict co-location ("right next to each other") or anomaly
  if (criteria.closeTogether || criteria.wantsAnomaly || criteria.unsupportedMentions.length > 0) {
    weightSum += 10;
    let addPassed = false;
    let addPartial = false;
    let detailAr = '';
    let detailEn = '';
    // "Right next to each other" in Minecraft ≈ <= 280m (~17 chunks). 281–550m is moderately close, >550m is spread out.
    const tightLimit = 280;
    const moderateLimit = 550;

    if (criteria.wantsAnomaly) {
      addPassed = (analysis.anomalies?.items?.length || 0) > 0;
      detailAr = addPassed ? `تم رصد ${analysis.anomalies?.items?.length} ظاهرة شاذة موثقة` : 'لم تُرصد شواذ في هذه البذرة';
      detailEn = addPassed ? `${analysis.anomalies?.items?.length} verified anomalies found` : 'No anomaly detected';
      if (!addPassed) mandatoryFailed = true;
    } else if (criteria.unsupportedMentions.length > 0) {
      addPassed = false;
      mandatoryFailed = true;
      detailAr = `غير مدعوم للتحقق: ${criteria.unsupportedMentions.join('، ')}`;
      detailEn = `Unverified capability: ${criteria.unsupportedMentions.join(', ')}`;
    } else if (locations.length >= 2 && clusterSpanMeters !== undefined) {
      coLocated = clusterSpanMeters <= tightLimit;
      addPassed = coLocated;
      addPartial = !coLocated && clusterSpanMeters <= moderateLimit;
      if (!coLocated) {
        // Prevent 100% Exact Match when targets are > 280m apart and user asked for one area
        mandatoryFailed = true;
      }
      detailAr = coLocated
        ? `جنب بعض فعلاً في مكان واحد (أقصى مسافة ${clusterSpanMeters}m)`
        : addPartial
          ? `متقاربة نسبياً (${clusterSpanMeters}m — ليست ملاصقة تماماً ≤ ${tightLimit}m)`
          : `متباعدة (${clusterSpanMeters}m بينها، المطلوب ≤ ${tightLimit}m)`;
      detailEn = coLocated
        ? `Right next to each other (max ${clusterSpanMeters}m apart)`
        : addPartial
          ? `Moderately close (${clusterSpanMeters}m — not right next to each other ≤ ${tightLimit}m)`
          : `Spread across ${clusterSpanMeters}m (target ≤ ${tightLimit}m)`;
    } else {
      addPassed = (analysis.clusters?.length || 0) > 0;
      detailAr = addPassed ? `${analysis.clusters.length} تجمعات استراتيجية في العالم` : 'عالم طبيعي بدون تجمعات كثيفة';
      detailEn = addPassed ? `${analysis.clusters.length} strategic clusters found` : 'Sparse clusters';
    }

    scoreSum += addPassed ? 10 : addPartial ? 5 : 0;
    checks.push({
      labelAr: 'التجمع في مكان واحد',
      labelEn: 'Co-location (Next to Each Other)',
      weight: 10,
      passed: addPassed,
      partial: addPartial,
      verified: criteria.unsupportedMentions.length === 0,
      detailAr,
      detailEn,
    });
  }

  const matchPercent = weightSum > 0 ? Math.round((scoreSum / weightSum) * 100) : 0;
  let matchTier: MatchTier = 'Partial Match';
  if (!mandatoryFailed && !bedrockUnverifiedStructures && matchPercent >= 85) {
    matchTier = 'Exact Match';
  } else if (!bedrockUnverifiedStructures && matchPercent >= 65 && !mandatoryFailed) {
    matchTier = 'Strong Match';
  } else if (matchPercent >= 60 && !bedrockUnverifiedStructures) {
    matchTier = 'Strong Match';
  }

  const satisfiedList = locations.filter((l) => l.satisfied).map((l) => l.labelAr);
  const coLocSuffixAr =
    coLocated && clusterSpanMeters !== undefined && locations.length >= 2
      ? ` — مجتمعة في مكان واحد (نطاق ${clusterSpanMeters}m)`
      : '';
  const coLocSuffixEn =
    coLocated && clusterSpanMeters !== undefined && locations.length >= 2
      ? ` — co-located within ${clusterSpanMeters}m`
      : '';

  const explanationAr =
    satisfiedList.length > 0
      ? `تحقّق فعلياً: ${satisfiedList.join(' + ')}${coLocSuffixAr} (${matchPercent}%).`
      : `تطابق جزئي بنسبة ${matchPercent}% — راجع تفاصيل الشروط أدناه.`;
  const explanationEn =
    locations.filter((l) => l.satisfied).length > 0
      ? `Verified in-engine: ${locations.filter((l) => l.satisfied).map((l) => l.name).join(' + ')}${coLocSuffixEn} (${matchPercent}%).`
      : `Partial match (${matchPercent}%) — see verification checklist below.`;

  return {
    seed: analysis.seed_string || String(analysis.seed),
    edition: criteria.edition,
    version: criteria.version,
    matchTier,
    matchPercent,
    spawn,
    locations,
    clusterSpanMeters,
    clusterCenter,
    coLocated,
    checks,
    explanationAr,
    explanationEn,
    bedrockUnverifiedStructures,
    analysis,
  };
}

const STRUCTURE_TO_WASM_CATEGORY: Partial<Record<SupportedStructureId, string>> = {
  'Trial Chambers': 'trial_or_abyssal',
  'Ancient City': 'abyssal_hub',
  Village: 'trading_metropolis',
  Stronghold: 'stronghold',
  'Woodland Mansion': 'woodland_mansion',
  'Desert Pyramid': 'desert_pyramid',
  'Jungle Temple': 'jungle_temple',
  'Pillager Outpost': 'pillager_outpost',
  'Ocean Monument': 'ocean_monument',
  Shipwreck: 'shipwreck',
  'Trail Ruins': 'trail_ruins',
};

export async function executeSmartSeedSearch(
  criteria: ParsedSearchCriteria,
  onProgress?: (checked: number, total: number, currentSeed: string, engineScanned?: number) => void,
  signal?: AbortSignal
): Promise<{ results: SmartSearchCandidateResult[]; seedsScanned: number; elapsedMs: number }> {
  const t0 = performance.now();
  const candidatePool: string[] = [];
  const seen = new Set<string>();
  const pushUnique = (s: string) => {
    if (s && !seen.has(s)) {
      seen.add(s);
      candidatePool.push(s);
    }
  };

  let engineSeedsScanned = 0;
  const fastPasses = 6;
  const jitter = Math.abs(Number(BigInt(generateRandomSeed64()) % BigInt(9)));
  const deepBudget = 16 + jitter; // 16..24 fresh random candidates per search

  // 1. Multi-pass randomized C/WASM scans rotating across user-selected structures & biomes
  for (let attempt = 0; attempt < fastPasses; attempt++) {
    if (signal?.aborted) break;
    const rotatedStruct =
      criteria.structures.length > 0
        ? criteria.structures[attempt % criteria.structures.length].type
        : undefined;
    const rotatedBiome =
      criteria.biomes.length > 0
        ? criteria.biomes[attempt % criteria.biomes.length]
        : undefined;

    const clusterCategory =
      (rotatedStruct && STRUCTURE_TO_WASM_CATEGORY[rotatedStruct]) || 'any';
    const landmarkType =
      rotatedBiome === 'cherry_grove' ? 'cherry_caldera' : rotatedBiome || 'any';

    const nonGlitchPreset =
      criteria.presetHint === 'glitch_hunter' ? undefined : criteria.presetHint;

    const wishlistQuery: WishlistQuery = {
      playstylePreset: nonGlitchPreset,
      landmarkType,
      clusterCategory,
      maxSpawnDistance: criteria.maxDistance,
      version: criteria.version,
    };

    onProgress?.(
      attempt + 1,
      fastPasses + deepBudget,
      generateRandomSeed64(),
      engineSeedsScanned
    );

    try {
      const fastMatch = await findDreamSeed(wishlistQuery, { silentTelemetry: true });
      engineSeedsScanned += Math.max(1, fastMatch?.seedsEvaluatedCount || 0);
      if (fastMatch?.seed) pushUnique(fastMatch.seed);
    } catch {
      // Non-blocking: continue scanning fresh random 64-bit seeds
    }
  }

  // 2. Fill remaining deep-verification slots with fresh cryptographic 64-bit random seeds
  while (candidatePool.length < deepBudget) {
    pushUnique(generateRandomSeed64());
  }

  const totalSteps = fastPasses + candidatePool.length;
  const evaluated: SmartSearchCandidateResult[] = [];
  let exactCount = 0;
  let deepEvaluated = 0;

  for (let i = 0; i < candidatePool.length; i++) {
    if (signal?.aborted) break;
    const candidateSeed = candidatePool[i];
    deepEvaluated++;
    onProgress?.(
      fastPasses + i + 1,
      totalSteps,
      candidateSeed,
      engineSeedsScanned + deepEvaluated
    );
    try {
      const analysis = await analyzeSeed({
        seed: candidateSeed,
        version: criteria.version,
        silentTelemetry: true,
      });
      const scored = evaluateSeedAgainstCriteria(analysis, criteria);
      if (scored.matchPercent > 0 || criteria.unsupportedMentions.length > 0) {
        evaluated.push(scored);
        if (scored.matchTier === 'Exact Match') exactCount++;
      }
      if (exactCount >= 3 && i >= 9) break;
    } catch {
      // Skip failing candidate cleanly
    }
  }

  // Safety net only when anomaly mode is requested and random scans hit 0 strong anomaly seeds
  if (
    criteria.wantsAnomaly &&
    evaluated.every((r) => r.matchTier === 'Partial Match') &&
    !signal?.aborted
  ) {
    try {
      const anomalyMatch = await findDreamSeed(
        {
          playstylePreset: 'glitch_hunter',
          anomalyCategory: 'any',
          version: criteria.version,
        },
        { silentTelemetry: true }
      );
      engineSeedsScanned += Math.max(1, anomalyMatch?.seedsEvaluatedCount || 0);
      if (anomalyMatch?.seed && !seen.has(anomalyMatch.seed)) {
        deepEvaluated++;
        const analysis = await analyzeSeed({
          seed: anomalyMatch.seed,
          version: criteria.version,
          silentTelemetry: true,
        });
        const scored = evaluateSeedAgainstCriteria(analysis, criteria);
        if (scored.matchPercent > 0) evaluated.push(scored);
      }
    } catch {
      // Ignore fallback error
    }
  }

  evaluated.sort((a, b) => {
    const tierOrder = { 'Exact Match': 3, 'Strong Match': 2, 'Partial Match': 1 };
    const td = tierOrder[b.matchTier] - tierOrder[a.matchTier];
    if (td !== 0) return td;
    const pd = b.matchPercent - a.matchPercent;
    if (pd !== 0) return pd;
    // Prefer tightest co-location (smallest span between targets)
    return (a.clusterSpanMeters ?? Infinity) - (b.clusterSpanMeters ?? Infinity);
  });

  const elapsedMs = Math.round(performance.now() - t0);
  if (!signal?.aborted) {
    reportWasmTelemetry({
      action: 'track_find',
      preset: criteria.presetHint || 'custom',
      version: criteria.version,
      matchedSeed: evaluated[0]?.seed || '',
      latencyMs: elapsedMs,
    });
  }

  return {
    results: evaluated.slice(0, 5),
    seedsScanned: engineSeedsScanned + deepEvaluated,
    elapsedMs,
  };
}
