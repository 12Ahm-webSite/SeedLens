#include "seedlens.h"
#include "internal.h"
#include "util.h"
#include <errno.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

static Generator g_biome_gen;
static int g_biome_gen_ready = 0;
static int g_biome_mc = -1;
static const VersionProfile *g_biome_profile = NULL;
static uint64_t g_biome_seed = 0;
static unsigned char g_biome_colors[256][3];
static int g_colors_ready = 0;

static int ensure_biome_generator(
    const char *seed_str,
    const char *version_str,
    int *out_mc,
    const VersionProfile **out_profile
)
{
    if (!seed_str || seed_str[0] == '\0') return -1;
    char *endptr = NULL;
    errno = 0;
    int64_t signed_seed = (int64_t)strtoll(seed_str, &endptr, 10);
    if (errno == ERANGE || *endptr != '\0') return -1;

    const char *ver = (version_str && version_str[0] != '\0') ? version_str : "1.20.6";
    const VersionProfile *profile = get_version_profile(ver);
    if (!profile) return -2;

    uint64_t u_seed = (uint64_t)signed_seed;
    if (!g_colors_ready)
    {
        initBiomeColors(g_biome_colors);
        g_colors_ready = 1;
    }

    if (!g_biome_gen_ready || g_biome_mc != profile->mc_enum)
    {
        setupGenerator(&g_biome_gen, profile->mc_enum, 0);
        g_biome_mc = profile->mc_enum;
        g_biome_gen_ready = 1;
        g_biome_seed = u_seed + 1ULL; /* Force applySeed below */
    }
    if (g_biome_seed != u_seed)
    {
        applySeed(&g_biome_gen, DIM_OVERWORLD, u_seed);
        g_biome_seed = u_seed;
    }
    g_biome_profile = profile;
    if (out_mc) *out_mc = profile->mc_enum;
    if (out_profile) *out_profile = g_biome_profile;
    return 0;
}

static char *alloc_error_json(const char *msg)
{
    size_t len = strlen(msg) + 64;
    char *buf = (char *)malloc(len);
    if (buf)
    {
        snprintf(buf, len, "{\"error\":\"%s\"}", msg);
    }
    return buf;
}

const char *wasm_analyze_strongholds(const char *seed_str, const char *version_str, int max_strongholds)
{
    if (!seed_str || seed_str[0] == '\0')
    {
        return alloc_error_json("Missing seed argument.");
    }

    char *endptr = NULL;
    errno = 0;
    int64_t seed = (int64_t)strtoll(seed_str, &endptr, 10);
    if (errno == ERANGE || *endptr != '\0')
    {
        return alloc_error_json("Invalid 64-bit integer seed.");
    }

    const char *ver = (version_str && version_str[0] != '\0') ? version_str : "1.20.6";
    SeedLensAnalysisResult *res = (SeedLensAnalysisResult *)calloc(1, sizeof(SeedLensAnalysisResult));
    if (!res)
    {
        return alloc_error_json("Out of memory allocating SeedLensAnalysisResult.");
    }

    int ret = seedlens_analyze_with_options(seed, ver, max_strongholds, res);
    if (ret != 0)
    {
        free(res);
        return alloc_error_json(ret == -2 ? "Unsupported Minecraft version." : "Seed analysis failed.");
    }

    char *json = seedlens_result_to_json(res);
    free(res);
    if (!json)
    {
        return alloc_error_json("Failed to serialize analysis result.");
    }
    return json;
}

const char *wasm_analyze(const char *seed_str, const char *version_str)
{
    return wasm_analyze_strongholds(seed_str, version_str, SEEDLENS_DEFAULT_STRONGHOLDS);
}

const char *wasm_find(
    const char *version_str,
    const char *preset,
    const char *landmark_type,
    const char *cluster_category,
    const char *anomaly_category,
    int min_scenic_score,
    int min_building_score,
    int max_spawn_distance,
    const char *start_seed_str,
    int max_seeds_to_scan
)
{
    SeedLensFindQuery q;
    memset(&q, 0, sizeof(q));
    q.version = (version_str && version_str[0]) ? version_str : "1.20.6";
    q.preset = (preset && preset[0]) ? preset : NULL;
    q.landmark_type = (landmark_type && landmark_type[0]) ? landmark_type : NULL;
    q.cluster_category = (cluster_category && cluster_category[0]) ? cluster_category : NULL;
    q.anomaly_category = (anomaly_category && anomaly_category[0]) ? anomaly_category : NULL;
    q.min_scenic_score = min_scenic_score;
    q.min_building_score = min_building_score;
    q.max_spawn_distance = max_spawn_distance;
    q.max_seeds_to_scan = max_seeds_to_scan > 0 ? max_seeds_to_scan : 5000;

    if (start_seed_str && start_seed_str[0])
    {
        q.start_seed = (int64_t)strtoll(start_seed_str, NULL, 10);
    }

    SeedLensFindResult *res = (SeedLensFindResult *)calloc(1, sizeof(SeedLensFindResult));
    if (!res)
    {
        return alloc_error_json("Out of memory allocating SeedLensFindResult.");
    }

    int ret = seedlens_find(&q, res);
    if (ret != 0 && !res->found)
    {
        free(res);
        return alloc_error_json(ret == -2 ? "Unsupported Minecraft version." : "No matching seed found within scan limit.");
    }

    char *json = seedlens_find_result_to_json(res);
    free(res);
    if (!json)
    {
        return alloc_error_json("Failed to serialize find result.");
    }
    return json;
}

const char *wasm_find_portal(
    const char *version_str,
    int min_eyes,
    int activated_only,
    int split_anomaly_only,
    int scan_strongholds,
    int max_spawn_distance,
    const char *start_seed_str,
    int max_seeds_to_scan
)
{
    SeedLensPortalFindQuery q;
    memset(&q, 0, sizeof(q));
    q.version = (version_str && version_str[0]) ? version_str : "1.20.6";
    q.min_eyes = min_eyes;
    q.activated_only = activated_only;
    q.split_anomaly_only = split_anomaly_only;
    q.scan_strongholds = scan_strongholds > 0 ? scan_strongholds : SEEDLENS_DEFAULT_STRONGHOLDS;
    q.max_spawn_distance = max_spawn_distance;
    q.max_seeds_to_scan = max_seeds_to_scan > 0 ? max_seeds_to_scan : 64;

    if (start_seed_str && start_seed_str[0])
    {
        q.start_seed = (int64_t)strtoll(start_seed_str, NULL, 10);
    }

    SeedLensPortalFindResult *res = (SeedLensPortalFindResult *)calloc(1, sizeof(SeedLensPortalFindResult));
    if (!res)
    {
        return alloc_error_json("Out of memory allocating SeedLensPortalFindResult.");
    }

    int ret = seedlens_find_portal(&q, res);
    if (ret == -2)
    {
        free(res);
        return alloc_error_json("Unsupported Minecraft version.");
    }

    char *json = seedlens_portal_find_result_to_json(res);
    free(res);
    if (!json)
    {
        return alloc_error_json("Failed to serialize portal find result.");
    }
    return json;
}

uint8_t *wasm_render_biome_tile(
    const char *seed_str,
    const char *version_str,
    int cb_scale,
    int rx,
    int rz,
    int size
)
{
    if (size <= 0 || size > 256) return NULL;
    if (cb_scale != 1 && cb_scale != 4 && cb_scale != 16 && cb_scale != 64 && cb_scale != 256)
    {
        return NULL;
    }

    int mc = 0;
    const VersionProfile *profile = NULL;
    if (ensure_biome_generator(seed_str, version_str, &mc, &profile) != 0)
    {
        return NULL;
    }

    size_t total_px = (size_t)size * (size_t)size;
    uint8_t *rgba = (uint8_t *)malloc(total_px * 4);
    if (!rgba)
    {
        return NULL;
    }

    if (profile && profile->use_26_3_worldgen && cb_scale >= 4)
    {
        int step = cb_scale / 4;
        uint64_t dat = 0;
        for (int j = 0; j < size; j++)
        {
            for (int i = 0; i < size; i++)
            {
                int id = sl_sample_biome_modern(&g_biome_gen, (rx + i) * step, 16, (rz + j) * step, &dat, profile->use_26_3_worldgen);
                unsigned char cr = 124, cg = 188, cb = 64;
                if (id == SEEDLENS_BIOME_DAPPLED_FOREST)
                {
                    cr = 204; cg = 118; cb = 42;
                }
                else if (id == SEEDLENS_BIOME_SULFUR_CAVES)
                {
                    cr = 192; cg = 182; cb = 74;
                }
                else if (id == SEEDLENS_BIOME_ICE_CAVES)
                {
                    cr = 142; cg = 214; cb = 244;
                }
                else if (id >= 0 && id < 256)
                {
                    cr = g_biome_colors[id][0];
                    cg = g_biome_colors[id][1];
                    cb = g_biome_colors[id][2];
                    if (cr == 0 && cg == 0 && cb == 0 && id != 0)
                    {
                        cr = 105; cg = 109; cb = 149;
                    }
                }
                size_t off = ((size_t)j * (size_t)size + (size_t)i) * 4;
                rgba[off] = cr;
                rgba[off + 1] = cg;
                rgba[off + 2] = cb;
                rgba[off + 3] = 255;
            }
        }
        return rgba;
    }

    Range r = { cb_scale, rx, rz, size, size, (cb_scale == 1 ? 64 : 16), 1 };
    int *cache = allocCache(&g_biome_gen, r);
    if (!cache)
    {
        free(rgba);
        return NULL;
    }

    if (genBiomes(&g_biome_gen, cache, r) != 0)
    {
        free(cache);
        free(rgba);
        return NULL;
    }

    for (size_t i = 0; i < total_px; i++)
    {
        int id = cache[i];
        unsigned char cr = 124, cg = 188, cb = 64;
        if (id >= 0 && id < 256)
        {
            cr = g_biome_colors[id][0];
            cg = g_biome_colors[id][1];
            cb = g_biome_colors[id][2];
            /* Fallback tint for newer biomes if unmapped in initBiomeColors */
            if (cr == 0 && cg == 0 && cb == 0 && id != 0)
            {
                cr = 105; cg = 109; cb = 149;
            }
        }
        size_t off = i * 4;
        rgba[off] = cr;
        rgba[off + 1] = cg;
        rgba[off + 2] = cb;
        rgba[off + 3] = 255;
    }

    free(cache);
    return rgba;
}

const char *wasm_sample_biome(
    const char *seed_str,
    const char *version_str,
    int block_x,
    int block_z
)
{
    int mc = 0;
    const VersionProfile *profile = NULL;
    if (ensure_biome_generator(seed_str, version_str, &mc, &profile) != 0)
    {
        return alloc_error_json("Invalid seed or version.");
    }
    int id = (profile && profile->use_26_3_worldgen)
        ? sl_sample_biome_modern(&g_biome_gen, block_x >> 2, 16, block_z >> 2, NULL, profile->use_26_3_worldgen)
        : getBiomeAt(&g_biome_gen, 4, block_x >> 2, 16, block_z >> 2);
    const char *bname = (profile && profile->use_26_3_worldgen)
        ? sl_biome_name_26_3(mc, id)
        : biome2str(mc, id);
    if (!bname) bname = "unknown";
    size_t len = strlen(bname) + 32;
    char *buf = (char *)malloc(len);
    if (buf)
    {
        snprintf(buf, len, "{\"biome\":\"%s\"}", bname);
    }
    return buf;
}

void wasm_free(char *ptr)
{
    if (ptr)
    {
        seedlens_free_json(ptr);
    }
}
