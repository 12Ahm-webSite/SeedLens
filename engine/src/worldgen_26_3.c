#include "worldgen_26_3.h"
#include "internal.h"
#include "btree263.h"
#include "btree264.h"
#include "util.h"
#include <math.h>
#include <stddef.h>

#ifndef PI
#define PI 3.14159265358979323846
#endif

typedef struct {
    const uint32_t *steps;
    const int32_t (*param)[2];
    const uint64_t *nodes;
    size_t len;
    uint32_t order;
    int64_t upper_bias;
} ModernBiomeTree;

static uint64_t get_np_dist_modern(const uint64_t np[6], const ModernBiomeTree *bt, int idx)
{
    uint64_t ds = 0;
    uint64_t node = bt->nodes[idx];
    for (uint32_t i = 0; i < 6; i++)
    {
        uint32_t pidx = (uint32_t)((node >> (8U * i)) & 0xFFU);
        uint64_t a = np[i] - (uint64_t)(int64_t)bt->param[pidx][1] + (uint64_t)bt->upper_bias;
        uint64_t b = (uint64_t)(int64_t)bt->param[pidx][0] - np[i];
        uint64_t d = ((int64_t)a > 0) ? a : (((int64_t)b > 0) ? b : 0ULL);
        ds += d * d;
    }
    return ds;
}

static int get_resulting_node_modern(
    const uint64_t np[6],
    const ModernBiomeTree *bt,
    int idx,
    int alt,
    uint64_t ds,
    int depth
)
{
    if (bt->steps[depth] == 0)
    {
        return idx;
    }

    uint32_t step;
    do
    {
        step = bt->steps[depth];
        depth++;
    } while ((size_t)idx + step >= bt->len);

    uint64_t node = bt->nodes[idx];
    uint16_t inner = (uint16_t)(node >> 48);
    int leaf = alt;

    for (uint32_t i = 0; i < bt->order; i++)
    {
        uint64_t ds_inner = get_np_dist_modern(np, bt, inner);
        if (ds_inner < ds)
        {
            int leaf2 = get_resulting_node_modern(np, bt, inner, leaf, ds, depth);
            uint64_t ds_leaf2 = (inner == leaf2) ? ds_inner : get_np_dist_modern(np, bt, leaf2);
            if (ds_leaf2 < ds)
            {
                ds = ds_leaf2;
                leaf = leaf2;
            }
        }
        inner = (uint16_t)(inner + step);
        if ((size_t)inner >= bt->len)
        {
            break;
        }
    }
    return leaf;
}

int sl_sample_biome_modern(
    const Generator *g,
    int sx,
    int sy,
    int sz,
    uint64_t *dat,
    int modern_level
)
{
    if (!g) return none;

    static const ModernBiomeTree tree_263 = {
        btree263_steps, btree263_param, btree263_nodes,
        sizeof(btree263_nodes) / sizeof(btree263_nodes[0]),
        btree263_order, 0
    };
    static const ModernBiomeTree tree_264 = {
        btree264_steps, btree264_param, btree264_nodes,
        sizeof(btree264_nodes) / sizeof(btree264_nodes[0]),
        btree264_order, 1
    };
    const ModernBiomeTree *bt = (modern_level >= 2) ? &tree_264 : &tree_263;

    int64_t np[6];
    sampleBiomeNoise(&g->bn, np, sx, sy, sz, NULL, SAMPLE_NO_BIOME);
    const uint64_t *unp = (const uint64_t *)np;

    int idx;
    if (dat)
    {
        int alt = (int)(*dat);
        uint64_t ds = get_np_dist_modern(unp, bt, alt);
        idx = get_resulting_node_modern(unp, bt, 0, alt, ds, 0);
        *dat = (uint64_t)idx;
    }
    else
    {
        idx = get_resulting_node_modern(unp, bt, 0, 0, UINT64_MAX, 0);
    }

    return (int)((bt->nodes[idx] >> 48) & 0xFFU);
}

const char *sl_biome_name_26_3(int mc, int id)
{
    if (id == SEEDLENS_BIOME_SULFUR_CAVES) return "sulfur_caves";
    if (id == SEEDLENS_BIOME_DAPPLED_FOREST) return "dappled_forest";
    if (id == SEEDLENS_BIOME_ICE_CAVES) return "ice_caves";
    return biome2str(mc, id);
}

int sl_is_stronghold_biome_26_3(int id)
{
    if (id < 0 || id == SEEDLENS_BIOME_DAPPLED_FOREST)
    {
        return 0;
    }
    if (id == SEEDLENS_BIOME_SULFUR_CAVES || id == SEEDLENS_BIOME_ICE_CAVES)
    {
        return 1;
    }
    if (!isOverworld(MC_1_21_WD, id) || isOceanic(id))
    {
        return 0;
    }
    switch (id)
    {
    case swamp:
    case river:
    case frozen_river:
    case beach:
    case snowy_beach:
    case swamp_hills:
    case stone_shore:
    case mangrove_swamp:
    case deep_dark:
        return 0;
    default:
        return 1;
    }
}

static Pos locate_stronghold_biome_modern(
    const Generator *g,
    int x,
    int z,
    int radius,
    uint64_t *rng,
    int modern_level
)
{
    Pos out = {x, z};
    int bx = x >> 2;
    int bz = z >> 2;
    int br = radius >> 2;
    int found = 0;
    uint64_t dat = 0;

    for (int j = -br; j <= br; j++)
    {
        for (int i = -br; i <= br; i++)
        {
            int id = sl_sample_biome_modern(g, bx + i, 0, bz + j, &dat, modern_level);
            if (!sl_is_stronghold_biome_26_3(id))
            {
                continue;
            }
            if (found == 0 || nextInt(rng, found + 1) == 0)
            {
                out.x = (bx + i) * 4;
                out.z = (bz + j) * 4;
            }
            found++;
        }
    }
    return out;
}

int sl_next_stronghold_modern(StrongholdIter *sh, const Generator *g, int modern_level)
{
    if (!sh) return 0;

    if (g)
    {
        uint64_t lbr = sh->rnds;
        setSeed(&lbr, nextLong(&sh->rnds));
        sh->pos = locate_stronghold_biome_modern(g, sh->nextapprox.x, sh->nextapprox.z, 112, &lbr, modern_level);
    }
    else
    {
        nextLong(&sh->rnds);
        sh->pos = sh->nextapprox;
    }

    sh->pos.x = (sh->pos.x & ~15) + 4;
    sh->pos.z = (sh->pos.z & ~15) + 4;

    sh->ringidx++;
    sh->angle += 2.0 * PI / (double)sh->ringmax;

    if (sh->ringidx == sh->ringmax)
    {
        sh->ringnum++;
        sh->ringidx = 0;
        sh->ringmax = sh->ringmax + (2 * sh->ringmax) / (sh->ringnum + 1);
        if (sh->ringmax > 128 - sh->index)
        {
            sh->ringmax = 128 - sh->index;
        }
        sh->angle += nextDouble(&sh->rnds) * PI * 2.0;
    }

    sh->dist = (4.0 * 32.0) + (6.0 * (double)sh->ringnum * 32.0) +
               (nextDouble(&sh->rnds) - 0.5) * 32.0 * 2.5;

    sh->nextapprox.x = ((int)round(cos(sh->angle) * sh->dist) * 16) + 8;
    sh->nextapprox.z = ((int)round(sin(sh->angle) * sh->dist) * 16) + 8;
    sh->index++;

    return 128 - (sh->index - 1);
}

int sl_next_stronghold_for_profile(
    const VersionProfile *profile,
    StrongholdIter *sh,
    const Generator *g
)
{
    if (profile && profile->use_26_3_worldgen)
    {
        return sl_next_stronghold_modern(sh, g, profile->use_26_3_worldgen);
    }
    return nextStronghold(sh, g);
}

int sl_get_abandoned_camp_pos(uint64_t seed, int rx, int rz, Pos *pos)
{
    if (!pos) return 0;
    uint64_t rng = seed;
    setSeed(&rng, (uint64_t)rx * 341873128712ULL + (uint64_t)rz * 132897987541ULL + seed + 91231127ULL);
    int64_t cx = (int64_t)rx * SEEDLENS_ABANDONED_CAMP_REGION_SIZE + (int64_t)nextInt(&rng, 29);
    int64_t cz = (int64_t)rz * SEEDLENS_ABANDONED_CAMP_REGION_SIZE + (int64_t)nextInt(&rng, 29);
    pos->x = (int)(cx * 16);
    pos->z = (int)(cz * 16);
    return 1;
}

static int is_abandoned_camp_biome_26_3(int id)
{
    switch (id)
    {
    case bamboo_jungle:
    case birch_forest:
    case cherry_grove:
    case SEEDLENS_BIOME_DAPPLED_FOREST:
    case flower_forest:
    case forest:
    case meadow:
    case old_growth_birch_forest:
    case old_growth_pine_taiga:
    case old_growth_spruce_taiga:
    case pale_garden:
    case savanna:
    case snowy_taiga:
    case sparse_jungle:
    case swamp:
    case taiga:
    case windswept_forest:
    case wooded_badlands:
        return 1;
    default:
        return 0;
    }
}

int sl_is_viable_abandoned_camp_modern(
    const Generator *g,
    uint64_t seed,
    int x,
    int z,
    int modern_level
)
{
    if (!g) return 0;
    int chunkX = x >> 4;
    int chunkZ = z >> 4;
    uint64_t rng = chunkGenerateRnd(seed, chunkX, chunkZ);

    int rot = nextInt(&rng, 4);
    int start = 1 + nextInt(&rng, 10);
    int sx = (start == 3 || start == 8) ? 6 : 8;
    int sz = 8;

    int ox = 0, oz = 0, rsx = sx, rsz = sz;
    switch (rot)
    {
    case 0: ox = 0;      oz = 0;      rsx = sx; rsz = sz; break;
    case 1: ox = 1 - sz; oz = 0;      rsx = sz; rsz = sx; break;
    case 2: ox = 1 - sx; oz = 1 - sz; rsx = sx; rsz = sz; break;
    case 3: ox = 0;      oz = 1 - sx; rsx = sz; rsz = sx; break;
    }

    int sampleX = ((chunkX * 32 + 2 * ox + rsx - 1) >> 1) >> 2;
    int sampleZ = ((chunkZ * 32 + 2 * oz + rsz - 1) >> 1) >> 2;
    int id = sl_sample_biome_modern(g, sampleX, 319 >> 2, sampleZ, NULL, modern_level);
    return is_abandoned_camp_biome_26_3(id);
}
