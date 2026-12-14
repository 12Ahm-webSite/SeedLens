#ifndef SEEDLENS_WORLDGEN_26_3_H
#define SEEDLENS_WORLDGEN_26_3_H

#include <stdint.h>
#include "generator.h"
#include "finders.h"

#define SEEDLENS_BIOME_SULFUR_CAVES 187
#define SEEDLENS_BIOME_DAPPLED_FOREST 188
#define SEEDLENS_BIOME_ICE_CAVES 189
#define SEEDLENS_STRUCT_ABANDONED_CAMP 1001
#define SEEDLENS_ABANDONED_CAMP_REGION_SIZE 37

int sl_sample_biome_modern(
    const Generator *g,
    int sx,
    int sy,
    int sz,
    uint64_t *dat,
    int modern_level
);
const char *sl_biome_name_26_3(int mc, int id);
int sl_is_stronghold_biome_26_3(int id);
int sl_next_stronghold_modern(StrongholdIter *sh, const Generator *g, int modern_level);
int sl_get_abandoned_camp_pos(uint64_t seed, int rx, int rz, Pos *pos);
int sl_is_viable_abandoned_camp_modern(
    const Generator *g,
    uint64_t seed,
    int x,
    int z,
    int modern_level
);

#endif /* SEEDLENS_WORLDGEN_26_3_H */
