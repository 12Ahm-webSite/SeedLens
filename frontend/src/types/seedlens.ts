export interface SearchBounds {
  min_x: number;
  max_x: number;
  min_z: number;
  max_z: number;
  boundary_margin?: number;
  bounded?: boolean;
  exhaustive?: boolean;
}

export interface Summary {
  total_candidates?: number;
  total_clusters: number;
  useful_clusters: number;
  clusters_truncated?: boolean;
}

export interface ClusterCenter {
  x: number;
  z: number;
}

export interface ClusterMetrics {
  count: number;
  type_count: number;
  diameter: number;
  closest_pair: number;
  nearest_spawn: number;
  nearest_origin?: number;
  density: number;
}

export interface StructureSummary {
  type: string;
  count: number;
}

export type ViabilityStatus = 'terrain_validated' | 'terrain_unlikely' | 'biome_viable';

export interface Structure {
  type: string;
  x: number;
  z: number;
  distance_to_spawn: number;
  distance_to_origin?: number;
  viability_status?: ViabilityStatus;
}

export interface Cluster {
  id: number;
  primary_category: string;
  categories: string[];
  center: ClusterCenter;
  cluster: ClusterMetrics;
  structures_summary: StructureSummary[];
  structures: Structure[];
  explanation: string;
}

export interface WorldSpawn {
  x: number;
  z: number;
}

export interface DiscoveredStructure {
  type: string;
  x: number;
  z: number;
  distance_to_spawn: number;
  distance_to_origin?: number;
  viability_status?: ViabilityStatus;
}

export interface DiscoverySummary {
  total_discovered: number;
  truncated?: boolean;
  by_type: Record<string, number>;
  structures: DiscoveredStructure[];
}

export interface LandmarkSpot {
  id: number;
  category:
    | 'cherry_caldera'
    | 'cherry_grove'
    | 'mountain_crater'
    | 'epic_clifftop'
    | 'prime_building_basin'
    | 'isolated_island'
    | 'deep_chasm_lake'
    | 'pale_garden'
    | string;
  name_ar: string;
  name_en: string;
  x: number;
  y: number;
  z: number;
  distance_to_spawn: number;
  primary_biome: string;
  surrounding_biomes: string[];
  scenic_score: number;
  building_score: number;
  tags: string[];
  teleport_command: string;
  description_ar: string;
  description_en: string;
}

export interface LandmarksSummary {
  total_found: number;
  spot_count: number;
  spots: LandmarkSpot[];
}

export type AnomalyTier =
  | 'rare_generation'
  | 'anomaly'
  | 'suspected_glitch'
  | 'verified_glitch'
  | 'historical_glitch';

export type DiscoveryComponentId =
  | 'pattern_hunter'
  | 'anomaly_hunter'
  | 'historical_glitch'
  | 'unknown_engine';

export type ValidationStatus =
  | 'unverified'
  | 'statistical_candidate'
  | 'provisional'
  | 'verified';

export interface WorldgenAnomaly {
  id: number;
  discovery_uuid?: string;
  tier?: number;
  tier_name?: AnomalyTier;
  category: string;
  subcategory?: string;
  severity: 'legendary' | 'rare' | 'extreme' | 'curiosity' | string;
  name_ar: string;
  name_en: string;
  x: number;
  y: number;
  z: number;
  distance_to_spawn: number;
  dimension?: 'overworld' | 'the_nether' | 'the_end' | string;
  edition_support?: 'java_exclusive' | 'parity_compatible' | string;
  tested_version?: string;
  axis: string;
  component?: number;
  component_name?: DiscoveryComponentId;
  validation_status?: number;
  validation_status_name?: ValidationStatus;
  is_unclassified?: boolean;
  outlier_metric?: string;
  confidence_score: number;
  rarity_estimate?: number;
  technical_evidence?: string;
  tags: string[];
  teleport_command: string;
  description_ar: string;
  description_en: string;
}

export interface AnomaliesSummary {
  total_found: number;
  anomaly_count: number;
  verified_glitch_count?: number;
  anomaly_tier_count?: number;
  rare_generation_count?: number;
  unclassified_count?: number;
  items: WorldgenAnomaly[];
}

export interface NetherStructure {
  type: 'Nether Fortress' | 'Bastion Remnant' | string;
  x: number;
  z: number;
  overworld_x: number;
  overworld_z: number;
  distance_to_origin: number;
  distance_to_spawn_portal: number;
}

export interface NetherResult {
  total_found: number;
  fortress_count: number;
  bastion_count: number;
  search_radius_nether: number;
  structures: NetherStructure[];
}

export type PortalActivationStatus =
  | 'NONE'
  | 'UNLIT_0_EYES'
  | 'PARTIAL_EYES'
  | 'SPLIT_CHUNK_ANOMALY'
  | 'FULLY_ACTIVATED_12_EYE'
  | string;

export interface PortalChunkSplitInfo {
  cx: number;
  cz: number;
  eye_count: number;
  eye_mask: number;
  all_rolled: boolean;
}

export interface PortalRoomDetails {
  found: boolean;
  piece_count: number;
  facing: 'north' | 'east' | 'south' | 'west' | string;
  portal_x: number;
  portal_y: number;
  portal_z: number;
  room_bounds: [number, number, number, number, number, number];
  frame_bounds: [number, number, number, number];
  eye_count: number;
  eye_mask: number;
  frames: boolean[];
  frame_coords?: [number, number][];
  chunk_span: number;
  room_chunk_span?: number;
  is_activated: boolean;
  is_split_anomaly: boolean;
  status: PortalActivationStatus;
  chunks?: PortalChunkSplitInfo[];
  teleport_command: string;
}

export interface StrongholdAccessInfo {
  staircase_to_portal_distance: number;
  surface_y: number;
  dig_depth: number;
  is_ocean_surface: boolean;
  nearby_trial_chambers: boolean;
  nearby_ancient_city: boolean;
}

export interface StrongholdStructure {
  ring: number;
  x: number;
  z: number;
  distance_to_origin: number;
  distance_to_spawn: number;
  portal?: PortalRoomDetails;
  access?: StrongholdAccessInfo;
}

export interface StrongholdsResult {
  total_found: number;
  scan_limit?: number;
  activated_count?: number;
  max_eye_count?: number;
  split_anomaly_count?: number;
  structures: StrongholdStructure[];
}

export interface EndPortalFindQuery {
  version: string;
  minEyes: number;
  activatedOnly?: boolean;
  splitAnomalyOnly?: boolean;
  scanStrongholds?: number; // 3 | 9 | 128
  maxSpawnDistance?: number;
  maxSeedsToScan?: number;
}

export interface EndPortalFindResult {
  found: boolean;
  seed: string;
  version: string;
  source: 'live_random_scan' | 'verified_12_eye_registry' | 'none' | string;
  stronghold_ring: number;
  staircase_x: number;
  staircase_z: number;
  distance_to_spawn: number;
  portal_x: number;
  portal_y: number;
  portal_z: number;
  eye_count: number;
  eye_mask: number;
  chunk_span: number;
  is_activated: boolean;
  is_split_anomaly: boolean;
  status: PortalActivationStatus;
  teleport_command: string;
  seeds_scanned: number;
  strongholds_checked: number;
  best_eyes_seen: number;
  best_seed_seen: string;
  search_time_ms: number;
}

export interface EndPortalSearchProgress {
  seedsScanned: number;
  strongholdsChecked: number;
  ratePerSec: number;
  bestEyesSeen: number;
  workersActive: number;
}

export interface SeedLensResult {
  schema_version?: number;
  seed: number | string;
  seed_string?: string;
  minecraft_version: string;
  world_spawn?: WorldSpawn;
  search: SearchBounds;
  summary: Summary;
  clusters: Cluster[];
  discovery?: DiscoverySummary;
  landmarks?: LandmarksSummary;
  anomalies?: AnomaliesSummary;
  nether?: NetherResult;
  strongholds?: StrongholdsResult;
  interpreted_seed?: string;
}

export interface AnalyzeRequest {
  seed: string;
  version?: string;
}

export interface AnalyzeSuccessResponse extends SeedLensResult {
  raw_input_seed: string;
  seed_string: string;
  interpreted_from_text?: boolean;
}

export interface AnalyzeErrorResponse {
  error: string;
  details?: string;
}

export type CategoryName =
  | 'Strategic Mega-Hub'
  | 'Trading Metropolis'
  | 'Abyssal Hub'
  | 'Spawn Outpost'
  | 'Dense Multi'
  | string;

export type PlaystylePresetId =
  | 'mega_builder'
  | 'dungeon_raider'
  | 'aesthetic_creator'
  | 'castaway_survivor'
  | 'economy_mogul'
  | 'glitch_hunter';

export interface WishlistQuery {
  playstylePreset?: PlaystylePresetId;
  landmarkType?: string;
  minScenicScore?: number;
  minBuildingScore?: number;
  clusterCategory?: string;
  anomalyCategory?: string;
  maxSpawnDistance?: number;
  version: string;
}

export interface WishlistMatchHighlight {
  name: string;
  category: string;
  x: number;
  y?: number;
  z: number;
  distance: number;
  scenicScore?: number;
  buildingScore?: number;
  tpCommand: string;
  description: string;
  descriptionEn?: string;
  primaryBiome?: string;
}

export interface WishlistMatchResult {
  seed: string;
  version: string;
  matchedPreset?: PlaystylePresetId;
  highlightTitle: string;
  highlightType: 'landmark' | 'cluster' | 'discovery' | 'anomaly';
  highlight: WishlistMatchHighlight;
  seedsEvaluatedCount: number;
  searchTimeMs: number;
}
