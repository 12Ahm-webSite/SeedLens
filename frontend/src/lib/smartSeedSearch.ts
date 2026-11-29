import communitySeedsData from '@/data/community_seeds.json';
import { analyzeSeed, findDreamSeed } from '@/lib/api';
import { DEFAULT_VERSION, VERIFIED_FALLBACK_SEEDS, getVersionFeatures, validateVersion } from '@/lib/validation';
import type { AnalyzeSuccessResponse, PlaystylePresetId, WishlistQuery } from '@/types/seedlens';

export type MinecraftEdition = 'java' | 'bedrock';
export type CardinalDirection = 'north' | 'south' | 'east' | 'west';
export type MatchTier = 'Exact Match' | 'Strong Match' | 'Partial Match';

export type SupportedStructureId =
  | 'Village'
  | 'Woodland Mansion'
  | 'Ancient City'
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
  checks: ConditionCheck[];
  explanationAr: string;
  explanationEn: string;
  bedrockUnverifiedStructures: boolean;
  analysis: AnalyzeSuccessResponse;
}

export const STRUCTURE_CATALOG: { id: SupportedStructureId; ar: string; en: string; minVersion?: string }[] = [
  { id: 'Village', ar: 'قرية', en: 'Village' },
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
  { label: 'Nether Fortress / Bastion', re: /\bnether fortress\b|\bbastion\b|قلعة النذر|باستيون|نذر/i },
  { label: 'Stronghold / End Portal', re: /\bstronghold\b|\bend portal\b|بوابة الإند|سترونق هولد/i },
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
  const verMatch = normalized.match(/\b(1\.(?:18|19|20|21)(?:\.\d)?|26\.3)\b/);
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

  const flatStructures = Array.from(allStructures.values());
  const locations: VerifiedLocationItem[] = [];
  const checks: ConditionCheck[] = [];
  const bedrockUnverifiedStructures = criteria.edition === 'bedrock' && criteria.structures.length > 0;

  let mandatoryFailed = false;
  let scoreSum = 0;
  let weightSum = 0;

  // 1. Structures (30%)
  if (criteria.structures.length > 0) {
    weightSum += 30;
    let metCount = 0;
    let dirDistPassed = 0;

    for (const req of criteria.structures) {
      const candidates = flatStructures
        .filter((s) => s.type.toLowerCase() === req.type.toLowerCase() && s.status !== 'terrain_unlikely')
        .sort((a, b) => a.dist - b.dist);

      if (candidates.length === 0) {
        mandatoryFailed = true;
        continue;
      }

      const limit = req.maxDistance ?? criteria.maxDistance;
      const matchingAll = candidates.find(
        (s) => s.dist <= limit && (!req.direction || getDirectionFromSpawn(s.x, s.z, spawn) === req.direction)
      );
      const chosen = matchingAll || candidates[0];
      const dir = getDirectionFromSpawn(chosen.x, chosen.z, spawn);
      const withinDist = chosen.dist <= limit;
      const matchesDir = !req.direction || dir === req.direction;
      const ok = !bedrockUnverifiedStructures && withinDist && matchesDir;

      if (req.mandatoryDistance && !withinDist) mandatoryFailed = true;
      if (req.direction && !matchesDir) mandatoryFailed = true;

      metCount += 1;
      if (withinDist && matchesDir) dirDistPassed += 1;

      const catEntry = STRUCTURE_CATALOG.find((c) => c.id === req.type);
      locations.push({
        kind: 'structure',
        name: req.type,
        labelAr: catEntry?.ar || req.type,
        x: chosen.x,
        z: chosen.z,
        distanceToSpawn: Math.round(chosen.dist),
        direction: dir,
        viability: bedrockUnverifiedStructures ? 'java_only_unverified' : chosen.status,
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
    const spots = analysis.landmarks?.spots || [];

    for (const bReq of criteria.biomes) {
      const matchSpot = spots.find((sp) => {
        if (bReq === 'cherry_grove') {
          return sp.category === 'cherry_caldera' || sp.category === 'cherry_grove' || sp.primary_biome.includes('cherry');
        }
        return sp.category === bReq || sp.primary_biome === bReq;
      });
      if (matchSpot) {
        biomeMet += 1;
        const meta = BIOME_CATALOG.find((b) => b.id === bReq);
        locations.push({
          kind: 'biome',
          name: meta?.en || bReq,
          labelAr: meta?.ar || matchSpot.name_ar,
          x: matchSpot.x,
          y: matchSpot.y,
          z: matchSpot.z,
          distanceToSpawn: Math.round(matchSpot.distance_to_spawn),
          direction: getDirectionFromSpawn(matchSpot.x, matchSpot.z, spawn),
          viability: 'biome_verified',
          satisfied: matchSpot.distance_to_spawn <= Math.max(criteria.maxDistance, 2500),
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

  // 5. Additional Preferences (10%) — Proximity combo or anomaly
  if (criteria.closeTogether || criteria.wantsAnomaly || criteria.unsupportedMentions.length > 0) {
    weightSum += 10;
    let addPassed = false;
    let detailAr = '';
    let detailEn = '';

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
    } else if (locations.length >= 2) {
      const xs = locations.map((l) => l.x);
      const zs = locations.map((l) => l.z);
      const span = Math.hypot(Math.max(...xs) - Math.min(...xs), Math.max(...zs) - Math.min(...zs));
      addPassed = span <= criteria.maxDistance;
      detailAr = `انتشار العناصر المطلوبة: ${Math.round(span)}m`;
      detailEn = `Combined target span: ${Math.round(span)}m`;
    } else {
      addPassed = (analysis.clusters?.length || 0) > 0;
      detailAr = addPassed ? `${analysis.clusters.length} تجمعات استراتيجية في العالم` : 'عالم طبيعي بدون تجمعات كثيفة';
      detailEn = addPassed ? `${analysis.clusters.length} strategic clusters found` : 'Sparse clusters';
    }

    scoreSum += addPassed ? 10 : 0;
    checks.push({
      labelAr: 'تفضيلات إضافية وتقارب',
      labelEn: 'Additional Preferences',
      weight: 10,
      passed: addPassed,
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
  const explanationAr =
    satisfiedList.length > 0
      ? `تحقّق فعلياً: ${satisfiedList.join(' + ')} (بدرجة تطابق ${matchPercent}%).`
      : `تطابق جزئي بنسبة ${matchPercent}% — راجع تفاصيل الشروط أدناه.`;
  const explanationEn =
    locations.filter((l) => l.satisfied).length > 0
      ? `Verified in-engine: ${locations.filter((l) => l.satisfied).map((l) => l.name).join(' + ')} (${matchPercent}% match).`
      : `Partial match (${matchPercent}%) — see verification checklist below.`;

  return {
    seed: analysis.seed_string || String(analysis.seed),
    edition: criteria.edition,
    version: criteria.version,
    matchTier,
    matchPercent,
    spawn,
    locations,
    checks,
    explanationAr,
    explanationEn,
    bedrockUnverifiedStructures,
    analysis,
  };
}

const REFERENCE_SEEDS = [
  '123456789',
  '3157904808983429590',
  '2026',
  '739208174635920481',
  '416665323',
  '202620262026202626',
  '-1467692750553100038',
  '1844674407370955161',
  '100001081160328852',
  '5385',
  '107038380838084',
];

export async function executeSmartSeedSearch(
  criteria: ParsedSearchCriteria,
  onProgress?: (checked: number, total: number, currentSeed: string) => void,
  signal?: AbortSignal
): Promise<{ results: SmartSearchCandidateResult[]; seedsScanned: number; elapsedMs: number }> {
  const t0 = performance.now();
  const candidatePool: string[] = [];
  const pushUnique = (s: string) => {
    if (s && !candidatePool.includes(s)) candidatePool.push(s);
  };

  // 1. Live fast C/WASM scan for fresh randomized candidate(s) matching primary preset/landmark
  const wishlistQuery: WishlistQuery = {
    playstylePreset: criteria.presetHint,
    landmarkType: criteria.biomes[0] === 'cherry_grove' ? 'cherry_caldera' : criteria.biomes[0] || 'any',
    clusterCategory: criteria.structures.some((s) => s.type === 'Trial Chambers')
      ? 'trial_or_abyssal'
      : criteria.structures.some((s) => s.type === 'Village')
        ? 'trading_metropolis'
        : 'any',
    anomalyCategory: criteria.wantsAnomaly ? 'any' : undefined,
    maxSpawnDistance: criteria.maxDistance,
    version: criteria.version,
  };

  try {
    const fastMatch = await findDreamSeed(wishlistQuery);
    if (fastMatch?.seed) pushUnique(fastMatch.seed);
  } catch {
    // Non-blocking: proceed with verified pool + fallback seeds
  }

  for (const item of communitySeedsData) pushUnique(item.seed);
  for (const s of Object.values(VERIFIED_FALLBACK_SEEDS)) pushUnique(s);
  for (const s of REFERENCE_SEEDS) pushUnique(s);

  const maxToAnalyze = Math.min(candidatePool.length, 14);
  const evaluated: SmartSearchCandidateResult[] = [];
  let exactCount = 0;

  for (let i = 0; i < maxToAnalyze; i++) {
    if (signal?.aborted) break;
    const candidateSeed = candidatePool[i];
    onProgress?.(i + 1, maxToAnalyze, candidateSeed);
    try {
      const analysis = await analyzeSeed({ seed: candidateSeed, version: criteria.version });
      const scored = evaluateSeedAgainstCriteria(analysis, criteria);
      if (scored.matchPercent > 0 || criteria.unsupportedMentions.length > 0) {
        evaluated.push(scored);
        if (scored.matchTier === 'Exact Match') exactCount++;
      }
      if (exactCount >= 3 && i >= 5) break;
    } catch {
      // Skip failing candidate cleanly
    }
  }

  evaluated.sort((a, b) => {
    const tierOrder = { 'Exact Match': 3, 'Strong Match': 2, 'Partial Match': 1 };
    const td = tierOrder[b.matchTier] - tierOrder[a.matchTier];
    return td !== 0 ? td : b.matchPercent - a.matchPercent;
  });

  return {
    results: evaluated.slice(0, 5),
    seedsScanned: maxToAnalyze,
    elapsedMs: Math.round(performance.now() - t0),
  };
}
