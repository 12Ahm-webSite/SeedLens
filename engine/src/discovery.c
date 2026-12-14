#include "internal.h"

double distance_xy(double x1, double z1, double x2, double z2)
{
    double dx = x1 - x2;
    double dz = z1 - z2;
    return sqrt(dx * dx + dz * dz);
}

double distance_records(const StructureRecord *a, const StructureRecord *b)
{
    return distance_xy(a->x, a->z, b->x, b->z);
}

int collect_records_internal(
    uint64_t seed,
    const VersionProfile *profile,
    StructureRecord *records,
    Pos *spawn_out
)
{
    if (!profile)
    {
        return 0;
    }

    Generator g;
    setupGenerator(&g, profile->mc_enum, 0);
    applySeed(&g, DIM_OVERWORLD, seed);

    Pos spawn_pos = getSpawn(&g);
    if (spawn_out)
    {
        *spawn_out = spawn_pos;
    }

    int record_count = 0;
    const int scan_limit = SEEDLENS_SEARCH_RADIUS + SEEDLENS_BOUNDARY_MARGIN;

    for (int t = 0; t < profile->target_count; t++)
    {
        StructureConfig config;
        if (!getStructureConfig(profile->targets[t].type, profile->mc_enum, &config))
        {
            continue;
        }

        int region_range = (scan_limit / (config.regionSize * 16)) + 2;

        for (int rz = -region_range; rz <= region_range; rz++)
        {
            for (int rx = -region_range; rx <= region_range; rx++)
            {
                Pos pos;
                if (!getStructurePos(profile->targets[t].type, profile->mc_enum, seed, rx, rz, &pos))
                {
                    continue;
                }

                /* Include boundary margin (+500 blocks) so edge clusters within +-5000m
                   do not lose nearby partner structures just outside the perimeter. */
                if (pos.x < -scan_limit || pos.x > scan_limit ||
                    pos.z < -scan_limit || pos.z > scan_limit)
                {
                    continue;
                }

                if (!isViableStructurePos(profile->targets[t].type, &g, pos.x, pos.z, 0))
                {
                    continue;
                }

                if (record_count >= SEEDLENS_MAX_STRUCTURES)
                {
                    return record_count;
                }

                records[record_count].type = profile->targets[t].type;
                records[record_count].name = profile->targets[t].name;
                records[record_count].x = pos.x;
                records[record_count].z = pos.z;
                records[record_count].distance = sqrt((double)pos.x * pos.x + (double)pos.z * pos.z);

                double dx_sp = (double)pos.x - (double)spawn_pos.x;
                double dz_sp = (double)pos.z - (double)spawn_pos.z;
                records[record_count].distance_to_spawn = sqrt(dx_sp * dx_sp + dz_sp * dz_sp);

                if (profile->supports_terrain_check &&
                    (profile->targets[t].type == Desert_Pyramid || profile->targets[t].type == Jungle_Pyramid))
                {
                    if (isViableStructureTerrain(profile->targets[t].type, &g, pos.x, pos.z))
                    {
                        records[record_count].viability_status = "terrain_validated";
                    }
                    else
                    {
                        records[record_count].viability_status = "terrain_unlikely";
                    }
                }
                else
                {
                    records[record_count].viability_status = "biome_viable";
                }

                record_count++;
            }
        }
    }

    return record_count;
}

int collect_discovered_structures_internal(
    uint64_t seed,
    const VersionProfile *profile,
    Pos spawn_pos,
    SeedLensDiscoveredStructure *out_discovered,
    int max_discovered,
    int *truncated_out
)
{
    if (truncated_out) *truncated_out = 0;
    if (!profile || !out_discovered || max_discovered <= 0 || profile->discovered_target_count <= 0)
    {
        return 0;
    }

    Generator g;
    setupGenerator(&g, profile->mc_enum, 0);
    applySeed(&g, DIM_OVERWORLD, seed);

    int count = 0;

    for (int t = 0; t < profile->discovered_target_count; t++)
    {
        int stype = profile->discovered_targets[t].type;
        const char *sname = profile->discovered_targets[t].name;
        int region_size = 0;
        if (stype == SEEDLENS_STRUCT_ABANDONED_CAMP)
        {
            region_size = SEEDLENS_ABANDONED_CAMP_REGION_SIZE;
        }
        else
        {
            StructureConfig config;
            if (!getStructureConfig(stype, profile->mc_enum, &config))
            {
                continue;
            }
            region_size = config.regionSize;
        }

        int region_range = (SEEDLENS_SEARCH_RADIUS / (region_size * 16)) + 2;

        for (int rz = -region_range; rz <= region_range; rz++)
        {
            for (int rx = -region_range; rx <= region_range; rx++)
            {
                Pos pos;
                int has_pos = (stype == SEEDLENS_STRUCT_ABANDONED_CAMP)
                    ? sl_get_abandoned_camp_pos(seed, rx, rz, &pos)
                    : getStructurePos(stype, profile->mc_enum, seed, rx, rz, &pos);
                if (!has_pos)
                {
                    continue;
                }

                if (pos.x < -SEEDLENS_SEARCH_RADIUS || pos.x > SEEDLENS_SEARCH_RADIUS ||
                    pos.z < -SEEDLENS_SEARCH_RADIUS || pos.z > SEEDLENS_SEARCH_RADIUS)
                {
                    continue;
                }

                int viable = (stype == SEEDLENS_STRUCT_ABANDONED_CAMP)
                    ? sl_is_viable_abandoned_camp_modern(&g, seed, pos.x, pos.z, profile->use_26_3_worldgen)
                    : isViableStructurePos(stype, &g, pos.x, pos.z, 0);
                if (!viable)
                {
                    continue;
                }

                if (count >= max_discovered)
                {
                    if (truncated_out) *truncated_out = 1;
                    return count;
                }

                out_discovered[count].type = stype;
                out_discovered[count].name = sname;
                out_discovered[count].x = pos.x;
                out_discovered[count].z = pos.z;
                out_discovered[count].distance_to_origin = sqrt((double)pos.x * pos.x + (double)pos.z * pos.z);

                double dx_sp = (double)pos.x - (double)spawn_pos.x;
                double dz_sp = (double)pos.z - (double)spawn_pos.z;
                out_discovered[count].distance_to_spawn = sqrt(dx_sp * dx_sp + dz_sp * dz_sp);

                /*
                 * Terrain check: ONLY Woodland Mansion has an actual terrain depth
                 * check implemented in Cubiomes. Outpost, Monument, and Trail Ruins
                 * do not perform a terrain check. Per user instructions, do not label
                 * structures as terrain_validated if the function does not actually check them.
                 */
                if (stype == Mansion && profile->supports_terrain_check)
                {
                    if (isViableStructureTerrain(Mansion, &g, pos.x, pos.z))
                    {
                        out_discovered[count].viability_status = "terrain_validated";
                    }
                    else
                    {
                        out_discovered[count].viability_status = "terrain_unlikely";
                    }
                }
                else
                {
                    out_discovered[count].viability_status = "biome_viable";
                }

                count++;
            }
        }
    }

    return count;
}

int collect_nether_structures_internal(
    uint64_t seed,
    const VersionProfile *profile,
    Pos spawn_pos,
    SeedLensAnalysisResult *result
)
{
    if (!profile || !result) return 0;

    const int nether_radius = 1000; /* +-1000 Nether blocks = +-8000 Overworld blocks */
    result->nether.search_radius_nether = nether_radius;
    result->nether.total_found = 0;
    result->nether.fortress_count = 0;
    result->nether.bastion_count = 0;

    Generator g;
    setupGenerator(&g, profile->mc_enum, 0);
    applySeed(&g, DIM_NETHER, seed);

    double spawn_nx = (double)spawn_pos.x / 8.0;
    double spawn_nz = (double)spawn_pos.z / 8.0;

    const struct {
        int type;
        const char *name;
    } targets[2] = {
        { Fortress, "Nether Fortress" },
        { Bastion, "Bastion Remnant" }
    };

    int count = 0;
    for (int t = 0; t < 2; t++)
    {
        StructureConfig config;
        if (!getStructureConfig(targets[t].type, profile->mc_enum, &config))
        {
            continue;
        }
        int region_range = (nether_radius / (config.regionSize * 16)) + 2;

        for (int rz = -region_range; rz <= region_range; rz++)
        {
            for (int rx = -region_range; rx <= region_range; rx++)
            {
                Pos pos;
                if (!getStructurePos(targets[t].type, profile->mc_enum, seed, rx, rz, &pos))
                {
                    continue;
                }
                if (pos.x < -nether_radius || pos.x > nether_radius ||
                    pos.z < -nether_radius || pos.z > nether_radius)
                {
                    continue;
                }
                if (!isViableStructurePos(targets[t].type, &g, pos.x, pos.z, 0))
                {
                    continue;
                }
                if (count >= 128)
                {
                    break;
                }

                result->nether.structures[count].type = targets[t].type;
                result->nether.structures[count].name = targets[t].name;
                result->nether.structures[count].x = pos.x;
                result->nether.structures[count].z = pos.z;
                result->nether.structures[count].overworld_x = pos.x * 8;
                result->nether.structures[count].overworld_z = pos.z * 8;
                result->nether.structures[count].distance_to_origin =
                    sqrt((double)pos.x * pos.x + (double)pos.z * pos.z);
                result->nether.structures[count].distance_to_spawn_portal =
                    distance_xy((double)pos.x, (double)pos.z, spawn_nx, spawn_nz);

                if (targets[t].type == Fortress) result->nether.fortress_count++;
                else if (targets[t].type == Bastion) result->nether.bastion_count++;
                count++;
            }
            if (count >= 128) break;
        }
        if (count >= 128) break;
    }

    /* Sort nearest to spawn portal first */
    for (int i = 0; i < count - 1; i++)
    {
        for (int j = i + 1; j < count; j++)
        {
            if (result->nether.structures[j].distance_to_spawn_portal <
                result->nether.structures[i].distance_to_spawn_portal)
            {
                __typeof__(result->nether.structures[0]) tmp = result->nether.structures[i];
                result->nether.structures[i] = result->nether.structures[j];
                result->nether.structures[j] = tmp;
            }
        }
    }

    result->nether.total_found = count;
    return count;
}

static int has_nearby_ancient_city(
    uint64_t seed,
    const VersionProfile *profile,
    Generator *g,
    int px,
    int pz
)
{
    if (!profile || profile->mc_enum < MC_1_19 || !g) return 0;
    StructureConfig cfg;
    if (!getStructureConfig(Ancient_City, profile->mc_enum, &cfg)) return 0;

    int reg_blocks = cfg.regionSize * 16;
    int rx0 = (px >= 0 ? px / reg_blocks : (px - reg_blocks + 1) / reg_blocks) - 1;
    int rz0 = (pz >= 0 ? pz / reg_blocks : (pz - reg_blocks + 1) / reg_blocks) - 1;

    for (int rz = rz0; rz <= rz0 + 2; rz++)
    {
        for (int rx = rx0; rx <= rx0 + 2; rx++)
        {
            Pos pos;
            if (!getStructurePos(Ancient_City, profile->mc_enum, seed, rx, rz, &pos)) continue;
            if (distance_xy((double)pos.x, (double)pos.z, (double)px, (double)pz) <= 112.0 &&
                isViableStructurePos(Ancient_City, g, pos.x, pos.z, 0))
            {
                return 1;
            }
        }
    }
    return 0;
}

int collect_strongholds_internal(
    uint64_t seed,
    const VersionProfile *profile,
    Pos spawn_pos,
    int max_strongholds,
    SeedLensAnalysisResult *result
)
{
    if (!profile || !result) return 0;

    if (max_strongholds <= 0) max_strongholds = SEEDLENS_DEFAULT_STRONGHOLDS;
    if (max_strongholds > SEEDLENS_MAX_STRONGHOLDS) max_strongholds = SEEDLENS_MAX_STRONGHOLDS;

    result->strongholds.total_found = 0;
    result->strongholds.scan_limit = max_strongholds;
    result->strongholds.activated_count = 0;
    result->strongholds.max_eye_count = 0;
    result->strongholds.split_anomaly_count = 0;

    Generator g;
    setupGenerator(&g, profile->mc_enum, 0);
    applySeed(&g, DIM_OVERWORLD, seed);

    StrongholdIter sh;
    initFirstStronghold(&sh, profile->mc_enum, seed);

    int count = 0;

    for (int i = 0; i < max_strongholds && count < SEEDLENS_MAX_STRONGHOLDS; i++)
    {
        int cur_ring = sh.ringnum + 1;
        int more = sl_next_stronghold_for_profile(profile, &sh, &g);

        __typeof__(result->strongholds.structures[0]) *entry = &result->strongholds.structures[count];
        memset(entry, 0, sizeof(*entry));

        entry->ring = cur_ring;
        entry->x = sh.pos.x;
        entry->z = sh.pos.z;
        entry->distance_to_origin =
            sqrt((double)sh.pos.x * sh.pos.x + (double)sh.pos.z * sh.pos.z);
        entry->distance_to_spawn =
            distance_xy((double)sh.pos.x, (double)sh.pos.z, (double)spawn_pos.x, (double)spawn_pos.z);

        if (portal_evaluate_eyes_with_salt(profile->mc_enum, profile->portal_step_salt, seed, sh.pos.x >> 4, sh.pos.z >> 4, &entry->portal))
        {
            int px = entry->portal.portal_x;
            int py = entry->portal.portal_y;
            int pz = entry->portal.portal_z;

            entry->staircase_to_portal_distance =
                distance_xy((double)sh.pos.x, (double)sh.pos.z, (double)px, (double)pz);

            float surf_y_f = 64.0f;
            int surf_biome = sample_surface_height_and_biome(&g, px, pz, &surf_y_f);
            int surf_y = (int)roundf(surf_y_f);
            if (surf_y < -64) surf_y = -64;
            if (surf_y > 320) surf_y = 320;
            entry->surface_y = surf_y;
            entry->dig_depth = (surf_y > py) ? (surf_y - py) : 0;
            entry->is_ocean_surface = isOceanic(surf_biome) ? 1 : 0;

            for (int d = 0; d < result->discovered_count; d++)
            {
                if (result->discovered_structures[d].type == Trial_Chambers &&
                    distance_xy((double)result->discovered_structures[d].x,
                                (double)result->discovered_structures[d].z,
                                (double)px, (double)pz) <= 96.0)
                {
                    entry->nearby_trial_chambers = 1;
                    break;
                }
            }
            entry->nearby_ancient_city = has_nearby_ancient_city(seed, profile, &g, px, pz);

            if (entry->portal.is_activated)
                result->strongholds.activated_count++;
            if (entry->portal.is_split_anomaly)
                result->strongholds.split_anomaly_count++;
            if (entry->portal.eye_count > result->strongholds.max_eye_count)
                result->strongholds.max_eye_count = entry->portal.eye_count;
        }

        count++;
        if (more <= 0) break;
    }

    /* Sort nearest to world spawn first */
    for (int i = 0; i < count - 1; i++)
    {
        for (int j = i + 1; j < count; j++)
        {
            if (result->strongholds.structures[j].distance_to_spawn <
                result->strongholds.structures[i].distance_to_spawn)
            {
                __typeof__(result->strongholds.structures[0]) tmp = result->strongholds.structures[i];
                result->strongholds.structures[i] = result->strongholds.structures[j];
                result->strongholds.structures[j] = tmp;
            }
        }
    }

    result->strongholds.total_found = count;
    return count;
}
