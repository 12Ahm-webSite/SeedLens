#include "portal_discovery.h"
#include "biomes.h"
#include "rng.h"

#include <stdlib.h>
#include <string.h>

#define SH_MAX_PIECES 512
#define SH_MAX_PENDING 512

typedef enum {
    SH_STRAIGHT = 0,
    SH_PRISON_HALL,
    SH_LEFT_TURN,
    SH_RIGHT_TURN,
    SH_ROOM_CROSSING,
    SH_STRAIGHT_STAIRS_DOWN,
    SH_STAIRS_DOWN,
    SH_FIVE_CROSSING,
    SH_CHEST_CORRIDOR,
    SH_LIBRARY,
    SH_PORTAL_ROOM,
    SH_FILLER_CORRIDOR,
    SH_PIECE_TYPE_COUNT
} StrongholdPieceType;

typedef struct {
    int x, y, z;
} SHPos3;

typedef struct {
    int type;
    int rot;
    int depth;
    int data;
    SHPos3 bb0;
    SHPos3 bb1;
} SHPiece;

typedef struct {
    int mc;
    SHPiece pieces[SH_MAX_PIECES];
    int count;
    int pending[SH_MAX_PENDING];
    int pending_count;
    uint64_t rng;
    int has_portal;
    int portal_index;
    int imposed_piece;
    int last_piece_type;
    int placed_counts[11];
    uint16_t removed_types;
    int total_weight;
    int generation_stopped;
} SHEnv;

typedef struct {
    SHPos3 offset;
    SHPos3 size;
    int weight;
    int max_count;
    int min_depth;
} SHPieceSpec;

static const SHPieceSpec SH_SPECS[SH_PIECE_TYPE_COUNT] = {
    { {-1, -1, 0}, { 5,  5,  7}, 40,  0, 0 }, /* SH_STRAIGHT */
    { {-1, -1, 0}, { 9,  5, 11},  5,  5, 0 }, /* SH_PRISON_HALL */
    { {-1, -1, 0}, { 5,  5,  5}, 20,  0, 0 }, /* SH_LEFT_TURN */
    { {-1, -1, 0}, { 5,  5,  5}, 20,  0, 0 }, /* SH_RIGHT_TURN */
    { {-4, -1, 0}, {11,  7, 11}, 10,  6, 0 }, /* SH_ROOM_CROSSING */
    { {-1, -7, 0}, { 5, 11,  8},  5,  5, 0 }, /* SH_STRAIGHT_STAIRS_DOWN */
    { {-1, -7, 0}, { 5, 11,  5},  5,  5, 0 }, /* SH_STAIRS_DOWN */
    { {-4, -3, 0}, {10,  9, 11},  5,  4, 0 }, /* SH_FIVE_CROSSING */
    { {-1, -1, 0}, { 5,  5,  7},  5,  4, 0 }, /* SH_CHEST_CORRIDOR */
    { {-4, -1, 0}, {14, 11, 15}, 10,  2, 5 }, /* SH_LIBRARY */
    { {-4, -1, 0}, {11,  8, 16}, 20,  1, 6 }, /* SH_PORTAL_ROOM */
    { {-1, -1, 0}, { 5,  5,  4}, -1, -1, -1 } /* SH_FILLER_CORRIDOR */
};

/* Local (x, z) coordinates of the 12 End Portal frame blocks at local y = 3 */
static const int PORTAL_EYE_LOCAL[PORTAL_EYE_COUNT][2] = {
    {4,  8}, {5,  8}, {6,  8},
    {4, 12}, {5, 12}, {6, 12},
    {3,  9}, {3, 10}, {3, 11},
    {7,  9}, {7, 10}, {7, 11}
};

static inline int sh_iabs(int v)
{
    return v < 0 ? -v : v;
}

static inline void sh_orient_box(SHPos3 pos, SHPos3 off, SHPos3 sz, int facing, SHPos3 *b0, SHPos3 *b1)
{
    *b0 = pos;
    *b1 = pos;
    b0->y += off.y;
    b1->y += off.y + sz.y - 1;

    switch (facing)
    {
    case 0: /* north */
        b0->x += off.x;
        b0->z += off.z - sz.z + 1;
        b1->x += off.x + sz.x - 1;
        b1->z += off.z;
        break;
    case 1: /* east */
        b0->x += off.z;
        b0->z += off.x;
        b1->x += off.z + sz.z - 1;
        b1->z += off.x + sz.x - 1;
        break;
    case 2: /* south */
        b0->x += off.x;
        b0->z += off.z;
        b1->x += off.x + sz.x - 1;
        b1->z += off.z + sz.z - 1;
        break;
    default: /* west (3) */
        b0->x += off.z - sz.z + 1;
        b0->z += off.x;
        b1->x += off.z;
        b1->z += off.x + sz.x - 1;
        break;
    }
}

static inline int sh_boxes_intersect(SHPos3 a0, SHPos3 a1, SHPos3 b0, SHPos3 b1)
{
    return a1.x >= b0.x && a0.x <= b1.x &&
           a1.z >= b0.z && a0.z <= b1.z &&
           a1.y >= b0.y && a0.y <= b1.y;
}

static inline void sh_rot_pos(SHPos3 bb0, SHPos3 bb1, int lx, int lz, int rot, int *wx, int *wz)
{
    switch (rot)
    {
    case 0: *wx = bb0.x + lx; *wz = bb1.z - lz; break;
    case 1: *wx = bb0.x + lz; *wz = bb0.z + lx; break;
    case 2: *wx = bb0.x + lx; *wz = bb0.z + lz; break;
    default: *wx = bb1.x - lz; *wz = bb0.z + lx; break;
    }
}

static inline const SHPiece *sh_find_collision(const SHEnv *env, SHPos3 b0, SHPos3 b1)
{
    for (int i = 0; i < env->count; i++)
    {
        if (sh_boxes_intersect(env->pieces[i].bb0, env->pieces[i].bb1, b0, b1))
            return &env->pieces[i];
    }
    return NULL;
}

static inline int sh_is_valid_count(int placed, int type)
{
    int max_c = SH_SPECS[type].max_count;
    return max_c == 0 || placed < max_c;
}

static inline int sh_can_place(int placed, int type, int depth)
{
    return sh_is_valid_count(placed, type) && depth >= SH_SPECS[type].min_depth;
}

static void sh_update_generation_status(SHEnv *env)
{
    for (int t = 0; t < 11; t++)
    {
        if ((env->removed_types >> t) & 1u) continue;
        int max_c = SH_SPECS[t].max_count;
        if (max_c > 0 && env->placed_counts[t] < max_c)
            return;
    }
    env->generation_stopped = 1;
}

static int sh_add_piece(SHEnv *env, int type, int x, int y, int z, int depth, int facing)
{
    if (env->count >= SH_MAX_PIECES)
    {
        env->generation_stopped = 1;
        return 0;
    }

    SHPos3 pos = { x, y, z };
    SHPos3 b0, b1;
    SHPos3 off = SH_SPECS[type].offset;
    SHPos3 sz = SH_SPECS[type].size;

    if (type == SH_LIBRARY)
    {
        sh_orient_box(pos, off, sz, facing, &b0, &b1);
        if (!(b0.y > 10 && !sh_find_collision(env, b0, b1)))
        {
            sz.y = 6;
            sh_orient_box(pos, off, sz, facing, &b0, &b1);
            if (b0.y <= 10 || sh_find_collision(env, b0, b1) != NULL)
                return 0;
        }
    }
    else if (type == SH_FILLER_CORRIDOR)
    {
        sh_orient_box(pos, off, sz, facing, &b0, &b1);
        const SHPiece *coll = sh_find_collision(env, b0, b1);
        if (!coll || coll->bb0.y != b0.y)
            return 0;

        int min_i = (env->mc < MC_1_17) ? 0 : 1;
        int found_fit = 0;
        for (int i = 2; i >= min_i; --i)
        {
            sz.z = i;
            sh_orient_box(pos, off, sz, facing, &b0, &b1);
            if (sh_boxes_intersect(coll->bb0, coll->bb1, b0, b1))
                continue;
            sz.z = i + 1;
            sh_orient_box(pos, off, sz, facing, &b0, &b1);
            if (b0.y > 1)
            {
                found_fit = 1;
                break;
            }
        }
        if (!found_fit) return 0;
    }
    else
    {
        sh_orient_box(pos, off, sz, facing, &b0, &b1);
        if (b0.y <= 10 || sh_find_collision(env, b0, b1) != NULL)
            return 0;
    }

    int idx = env->count;
    SHPiece *p = &env->pieces[idx];
    p->type = type;
    p->rot = facing;
    p->depth = depth;
    p->bb0 = b0;
    p->bb1 = b1;

    int data = 0;
    switch (type)
    {
    case SH_STRAIGHT:
        nextInt(&env->rng, 5);
        data |= (nextInt(&env->rng, 2) == 0) << 0;
        data |= (nextInt(&env->rng, 2) == 0) << 1;
        break;
    case SH_PRISON_HALL:
    case SH_LEFT_TURN:
    case SH_RIGHT_TURN:
    case SH_STRAIGHT_STAIRS_DOWN:
    case SH_STAIRS_DOWN:
    case SH_CHEST_CORRIDOR:
    case SH_LIBRARY:
        nextInt(&env->rng, 5);
        break;
    case SH_ROOM_CROSSING:
        nextInt(&env->rng, 5);
        data |= (nextInt(&env->rng, 5) == 2) << 0;
        break;
    case SH_FIVE_CROSSING:
        nextInt(&env->rng, 5);
        data |= next(&env->rng, 1) << 0;
        data |= next(&env->rng, 1) << 1;
        data |= next(&env->rng, 1) << 2;
        data |= (nextInt(&env->rng, 3) > 0) << 3;
        break;
    case SH_PORTAL_ROOM:
        env->has_portal = 1;
        env->portal_index = idx;
        break;
    case SH_FILLER_CORRIDOR:
    default:
        break;
    }
    p->data = data;

    env->count++;
    if (env->pending_count < SH_MAX_PENDING)
        env->pending[env->pending_count++] = idx;

    if (env->count >= SH_MAX_PIECES)
        env->generation_stopped = 1;

    return 1;
}

static void sh_extend_stronghold(SHEnv *env, const SHPiece *parent, int x, int y, int z, int facing)
{
    if (parent->depth > 50) return;
    if (sh_iabs(x - env->pieces[0].bb0.x) > 112 || sh_iabs(z - env->pieces[0].bb0.z) > 112) return;
    if (env->generation_stopped) return;

    int depth = parent->depth + 1;

    if (env->imposed_piece != -1)
    {
        int imp = env->imposed_piece;
        env->imposed_piece = -1;
        if (sh_add_piece(env, imp, x, y, z, depth, facing))
            return;
    }

    for (int attempt = 0; attempt < 5; attempt++)
    {
        int sel = nextInt(&env->rng, env->total_weight);
        for (int t = 0; t < 11; t++)
        {
            if ((env->removed_types >> t) & 1u) continue;
            int w = SH_SPECS[t].weight;
            sel -= w;
            if (sel >= 0) continue;

            if (!sh_can_place(env->placed_counts[t], t, depth) || t == env->last_piece_type)
                break;

            if (!sh_add_piece(env, t, x, y, z, depth, facing))
                continue;

            env->placed_counts[t]++;
            env->last_piece_type = t;
            if (!sh_is_valid_count(env->placed_counts[t], t))
            {
                env->total_weight -= w;
                env->removed_types |= (uint16_t)(1u << t);
                sh_update_generation_status(env);
            }
            return;
        }
    }

    sh_add_piece(env, SH_FILLER_CORRIDOR, x, y, z, depth, facing);
}

static void sh_child_forward(SHEnv *env, const SHPiece *p, int ox, int oy)
{
    switch (p->rot)
    {
    case 0: sh_extend_stronghold(env, p, p->bb0.x + ox, p->bb0.y + oy, p->bb0.z - 1, 0); break;
    case 1: sh_extend_stronghold(env, p, p->bb1.x + 1,  p->bb0.y + oy, p->bb0.z + ox, 1); break;
    case 2: sh_extend_stronghold(env, p, p->bb0.x + ox, p->bb0.y + oy, p->bb1.z + 1, 2); break;
    case 3: sh_extend_stronghold(env, p, p->bb0.x - 1,  p->bb0.y + oy, p->bb0.z + ox, 3); break;
    }
}

static void sh_child_left(SHEnv *env, const SHPiece *p, int oy, int oz)
{
    if (p->rot == 0 || p->rot == 2)
        sh_extend_stronghold(env, p, p->bb0.x - 1, p->bb0.y + oy, p->bb0.z + oz, 3);
    else
        sh_extend_stronghold(env, p, p->bb0.x + oz, p->bb0.y + oy, p->bb0.z - 1, 0);
}

static void sh_child_right(SHEnv *env, const SHPiece *p, int oy, int oz)
{
    if (p->rot == 0 || p->rot == 2)
        sh_extend_stronghold(env, p, p->bb1.x + 1, p->bb0.y + oy, p->bb0.z + oz, 1);
    else
        sh_extend_stronghold(env, p, p->bb0.x + oz, p->bb0.y + oy, p->bb1.z + 1, 2);
}

static void sh_expand_piece(SHEnv *env, int idx)
{
    SHPiece p = env->pieces[idx];
    switch (p.type)
    {
    case SH_STRAIGHT:
        sh_child_forward(env, &p, 1, 1);
        if (p.data & 1) sh_child_left(env, &p, 1, 2);
        if (p.data & 2) sh_child_right(env, &p, 1, 2);
        break;
    case SH_PRISON_HALL:
    case SH_STRAIGHT_STAIRS_DOWN:
    case SH_CHEST_CORRIDOR:
        sh_child_forward(env, &p, 1, 1);
        break;
    case SH_LEFT_TURN:
        if (p.rot == 0 || p.rot == 1) sh_child_left(env, &p, 1, 1);
        else sh_child_right(env, &p, 1, 1);
        break;
    case SH_RIGHT_TURN:
        if (p.rot == 0 || p.rot == 1) sh_child_right(env, &p, 1, 1);
        else sh_child_left(env, &p, 1, 1);
        break;
    case SH_ROOM_CROSSING:
        sh_child_forward(env, &p, 4, 1);
        sh_child_left(env, &p, 1, 4);
        sh_child_right(env, &p, 1, 4);
        break;
    case SH_STAIRS_DOWN:
        if (p.data != 0) env->imposed_piece = SH_FIVE_CROSSING;
        sh_child_forward(env, &p, 1, 1);
        break;
    case SH_FIVE_CROSSING: {
        int n1 = 3, n2 = 5;
        if (p.rot == 3 || p.rot == 0) { n1 = 5; n2 = 3; }
        sh_child_forward(env, &p, 5, 1);
        if (p.data & 1) sh_child_left(env, &p, n1, 1);
        if (p.data & 2) sh_child_left(env, &p, n2, 7);
        if (p.data & 4) sh_child_right(env, &p, n1, 1);
        if (p.data & 8) sh_child_right(env, &p, n2, 7);
        break;
    }
    default:
        break;
    }
}

static uint64_t sh_large_feature_seed(uint64_t world_seed, int chunk_x, int chunk_z)
{
    uint64_t rnd;
    setSeed(&rnd, world_seed);
    uint64_t a = nextLong(&rnd);
    uint64_t b = nextLong(&rnd);
    uint64_t s = ((uint64_t)(int64_t)chunk_x * a) ^ ((uint64_t)(int64_t)chunk_z * b) ^ world_seed;
    setSeed(&rnd, s);
    return rnd;
}

static uint64_t sh_population_seed_xoro(uint64_t world_seed, int block_x, int block_z)
{
    Xoroshiro xr;
    xSetSeed(&xr, world_seed);
    uint64_t a = xNextLongJ(&xr) | 1ULL;
    uint64_t b = xNextLongJ(&xr) | 1ULL;
    return (((uint64_t)(int64_t)block_x * a) + ((uint64_t)(int64_t)block_z * b)) ^ world_seed;
}

static uint64_t sh_stronghold_step_salt(int mc)
{
    /* Generation step + sorted registry index for minecraft:stronghold */
    if (mc < MC_1_19_2) return 50000ULL;
    if (mc < MC_1_19_4) return 40008ULL;
    return 40019ULL;
}

static void sh_skip_generate_box(const SHPiece *p, int cx, int cz,
                                 int x0, int y0, int z0, int x1, int y1, int z1,
                                 int skip_air, Xoroshiro *xr)
{
    if (!skip_air)
    {
        int w = x1 - x0 + 1;
        int d = z1 - z0 + 1;
        int h = y1 - y0 + 1;
        int skips = w * d * h;
        if (!(w == 1 || d == 1 || h == 1))
            skips -= (w - 2) * (d - 2) * (h - 2);
        xSkipN(xr, skips);
        return;
    }

    for (int y = y0; y <= y1; y++)
    {
        for (int x = x0; x <= x1; x++)
        {
            for (int z = z0; z <= z1; z++)
            {
                int wx, wz;
                sh_rot_pos(p->bb0, p->bb1, x, z, p->rot, &wx, &wz);
                if (wx >= cx && wx < cx + 16 && wz >= cz && wz < cz + 16)
                {
                    if (y == y0 || y == y1 || x == x0 || x == x1 || z == z0 || z == z1)
                        xNextLong(xr);
                }
            }
        }
    }
}

static void sh_advance_piece_rng_in_chunk(const SHPiece *p, int cx, int cz, Xoroshiro *xr)
{
    switch (p->type)
    {
    case SH_STRAIGHT:
        sh_skip_generate_box(p, cx, cz, 0, 0, 0, 4, 4, 6, 1, xr);
        xSkipN(xr, 4);
        break;
    case SH_PRISON_HALL:
        sh_skip_generate_box(p, cx, cz, 0, 0, 0, 8, 4, 10, 1, xr);
        xSkipN(xr, 12);
        break;
    case SH_LEFT_TURN:
    case SH_RIGHT_TURN:
        sh_skip_generate_box(p, cx, cz, 0, 0, 0, 4, 4, 4, 1, xr);
        break;
    case SH_ROOM_CROSSING:
        sh_skip_generate_box(p, cx, cz, 0, 0, 0, 10, 6, 10, 1, xr);
        if (p->data & 1)
        {
            int wx, wz;
            sh_rot_pos(p->bb0, p->bb1, 3, 8, p->rot, &wx, &wz);
            if (wx >= cx && wx < cx + 16 && wz >= cz && wz < cz + 16)
                xNextLongJ(xr);
        }
        break;
    case SH_STRAIGHT_STAIRS_DOWN:
        sh_skip_generate_box(p, cx, cz, 0, 0, 0, 4, 10, 7, 1, xr);
        break;
    case SH_STAIRS_DOWN:
        sh_skip_generate_box(p, cx, cz, 0, 0, 0, 4, 10, 4, 1, xr);
        break;
    case SH_FIVE_CROSSING:
        sh_skip_generate_box(p, cx, cz, 0, 0, 0, 9, 8, 10, 1, xr);
        xSkipN(xr, 109);
        break;
    case SH_CHEST_CORRIDOR:
        sh_skip_generate_box(p, cx, cz, 0, 0, 0, 4, 4, 6, 1, xr);
        {
            int wx, wz;
            sh_rot_pos(p->bb0, p->bb1, 3, 3, p->rot, &wx, &wz);
            if (wx >= cx && wx < cx + 16 && wz >= cz && wz < cz + 16)
                xNextLongJ(xr);
        }
        break;
    case SH_LIBRARY: {
        int h = (p->bb1.y - p->bb0.y + 1 > 6) ? 11 : 6;
        sh_skip_generate_box(p, cx, cz, 0, 0, 0, 13, h - 1, 14, 1, xr);
        xSkipN(xr, 4 * 10 * 13);
        {
            int wx, wz;
            sh_rot_pos(p->bb0, p->bb1, 3, 5, p->rot, &wx, &wz);
            if (wx >= cx && wx < cx + 16 && wz >= cz && wz < cz + 16)
                xNextLongJ(xr);
        }
        if (h == 11)
        {
            int wx, wz;
            sh_rot_pos(p->bb0, p->bb1, 12, 1, p->rot, &wx, &wz);
            if (wx >= cx && wx < cx + 16 && wz >= cz && wz < cz + 16)
                xNextLongJ(xr);
        }
        break;
    }
    default:
        break;
    }
}

const char *portal_status_name(PortalActivationStatus status)
{
    switch (status)
    {
    case PORTAL_STATUS_UNLIT_0_EYES: return "UNLIT_0_EYES";
    case PORTAL_STATUS_PARTIAL_EYES: return "PARTIAL_EYES";
    case PORTAL_STATUS_SPLIT_CHUNK_ANOMALY: return "SPLIT_CHUNK_ANOMALY";
    case PORTAL_STATUS_FULLY_ACTIVATED_12_EYE: return "FULLY_ACTIVATED_12_EYE";
    case PORTAL_STATUS_NONE:
    default:
        return "NONE";
    }
}

static int portal_run_internal(
    int mc_version,
    uint64_t step_salt_override,
    uint64_t world_seed,
    int start_chunk_x,
    int start_chunk_z,
    PortalRoomInfo *out_portal,
    int evaluate_eyes
)
{
    if (!out_portal) return 0;
    memset(out_portal, 0, sizeof(*out_portal));
    out_portal->status = PORTAL_STATUS_NONE;

    if (mc_version < MC_1_18)
        return 0;

    int sx = (start_chunk_x << 4) + 2;
    int sz = (start_chunk_z << 4) + 2;

    SHEnv env;
    int attempt = 0;

    do {
        if (attempt >= 64) return 0;

        memset(&env, 0, sizeof(env));
        env.mc = mc_version;
        env.portal_index = -1;
        env.imposed_piece = -1;
        env.last_piece_type = -1;
        env.total_weight = 145;
        env.rng = sh_large_feature_seed(world_seed + (uint64_t)attempt, start_chunk_x, start_chunk_z);
        attempt++;

        SHPiece *start = &env.pieces[0];
        start->type = SH_STAIRS_DOWN;
        start->rot = nextInt(&env.rng, 4);
        start->depth = 0;
        start->data = 1;
        start->bb0 = (SHPos3){ sx, 64, sz };
        /* Start staircase is always 5x11x5 in horizontal span (4 in X and Z) */
        start->bb1 = (SHPos3){ sx + 4, 74, sz + 4 };
        env.count = 1;

        sh_expand_piece(&env, 0);

        /* Vanilla drains pendingChildren completely before moveBelowSeaLevel */
        while (env.pending_count > 0)
        {
            int pick = nextInt(&env.rng, env.pending_count);
            int p_idx = env.pending[pick];
            for (int k = pick; k + 1 < env.pending_count; k++)
                env.pending[k] = env.pending[k + 1];
            env.pending_count--;
            sh_expand_piece(&env, p_idx);
        }

        /* StrongholdStructure.generatePieces calls moveBelowSeaLevel unconditionally */
        int min_y = env.pieces[0].bb0.y;
        int max_y = env.pieces[0].bb1.y;
        for (int i = 1; i < env.count; i++)
        {
            if (env.pieces[i].bb0.y < min_y) min_y = env.pieces[i].bb0.y;
            if (env.pieces[i].bb1.y > max_y) max_y = env.pieces[i].bb1.y;
        }
        int y_span = max_y - min_y + 1;
        int world_min_y = -64;
        int max_allowed = 63 - 10;
        int y1_pos = y_span + world_min_y + 1;
        if (y1_pos < max_allowed)
            y1_pos += nextInt(&env.rng, max_allowed - y1_pos);
        int dy = y1_pos - max_y;
        for (int i = 0; i < env.count; i++)
        {
            env.pieces[i].bb0.y += dy;
            env.pieces[i].bb1.y += dy;
        }
    } while (!env.has_portal || env.portal_index < 0);

    const SHPiece *pr = &env.pieces[env.portal_index];

    out_portal->found = 1;
    out_portal->piece_count = env.count;
    out_portal->generation_attempts = attempt;
    out_portal->facing = pr->rot;
    out_portal->room_min_x = pr->bb0.x;
    out_portal->room_min_y = pr->bb0.y;
    out_portal->room_min_z = pr->bb0.z;
    out_portal->room_max_x = pr->bb1.x;
    out_portal->room_max_y = pr->bb1.y;
    out_portal->room_max_z = pr->bb1.z;

    sh_rot_pos(pr->bb0, pr->bb1, 5, 10, pr->rot, &out_portal->portal_x, &out_portal->portal_z);
    out_portal->portal_y = pr->bb0.y + 3;

    int fmin_x = 0, fmax_x = 0, fmin_z = 0, fmax_z = 0;
    for (int j = 0; j < PORTAL_EYE_COUNT; j++)
    {
        int fx = 0, fz = 0;
        sh_rot_pos(pr->bb0, pr->bb1, PORTAL_EYE_LOCAL[j][0], PORTAL_EYE_LOCAL[j][1], pr->rot, &fx, &fz);
        out_portal->frame_x[j] = fx;
        out_portal->frame_z[j] = fz;
        if (j == 0)
        {
            fmin_x = fmax_x = fx;
            fmin_z = fmax_z = fz;
        }
        else
        {
            if (fx < fmin_x) fmin_x = fx;
            if (fx > fmax_x) fmax_x = fx;
            if (fz < fmin_z) fmin_z = fz;
            if (fz > fmax_z) fmax_z = fz;
        }
    }
    out_portal->frame_min_x = fmin_x;
    out_portal->frame_max_x = fmax_x;
    out_portal->frame_min_z = fmin_z;
    out_portal->frame_max_z = fmax_z;

    int fc_min_x = fmin_x >> 4;
    int fc_max_x = fmax_x >> 4;
    int fc_min_z = fmin_z >> 4;
    int fc_max_z = fmax_z >> 4;
    out_portal->chunk_span = (fc_max_x - fc_min_x + 1) * (fc_max_z - fc_min_z + 1);

    int rc_min_x = pr->bb0.x >> 4;
    int rc_max_x = pr->bb1.x >> 4;
    int rc_min_z = pr->bb0.z >> 4;
    int rc_max_z = pr->bb1.z >> 4;
    out_portal->room_chunk_span = (rc_max_x - rc_min_x + 1) * (rc_max_z - rc_min_z + 1);

    if (!evaluate_eyes)
        return 1;

    uint64_t step_salt = step_salt_override ? step_salt_override : sh_stronghold_step_salt(mc_version);
    uint16_t merged_mask = 0;
    int chunk_idx = 0;
    int any_chunk_activated = 0;
    int all_chunks_activated = 1;

    for (int cz_i = fc_min_z; cz_i <= fc_max_z && chunk_idx < PORTAL_MAX_RING_CHUNKS; cz_i++)
    {
        for (int cx_i = fc_min_x; cx_i <= fc_max_x && chunk_idx < PORTAL_MAX_RING_CHUNKS; cx_i++)
        {
            int b_cx = cx_i << 4;
            int b_cz = cz_i << 4;
            uint64_t pop = sh_population_seed_xoro(world_seed, b_cx, b_cz);
            Xoroshiro xr;
            xSetSeed(&xr, pop + step_salt);

            uint16_t local_all_mask = 0;
            uint16_t local_placed_mask = 0;

            for (int i = 0; i < env.count; i++)
            {
                const SHPiece *p = &env.pieces[i];
                if (p->bb1.x < b_cx || p->bb0.x > b_cx + 15 ||
                    p->bb1.z < b_cz || p->bb0.z > b_cz + 15)
                {
                    continue;
                }

                if (i == env.portal_index)
                {
                    /* PortalRoom skips 760 SmoothStoneSelector calls (skipAir=false) */
                    xSkipN(&xr, 760);

                    for (int j = 0; j < PORTAL_EYE_COUNT; j++)
                    {
                        /* nextFloat() > 0.9F <=> next(24) >= 15099495 */
                        if ((xNextLong(&xr) >> 40) >= 15099495ULL)
                        {
                            local_all_mask |= (uint16_t)(1u << j);
                            int fx = out_portal->frame_x[j];
                            int fz = out_portal->frame_z[j];
                            if (fx >= b_cx && fx < b_cx + 16 && fz >= b_cz && fz < b_cz + 16)
                                local_placed_mask |= (uint16_t)(1u << j);
                        }
                    }
                    break;
                }
                else
                {
                    sh_advance_piece_rng_in_chunk(p, b_cx, b_cz, &xr);
                }
            }

            int all_ok = (local_all_mask == 0xFFFu) ? 1 : 0;
            if (all_ok) any_chunk_activated = 1;
            else all_chunks_activated = 0;

            int c_eyes = 0;
            for (int j = 0; j < PORTAL_EYE_COUNT; j++)
                if (local_placed_mask & (1u << j)) c_eyes++;

            out_portal->chunk_x[chunk_idx] = cx_i;
            out_portal->chunk_z[chunk_idx] = cz_i;
            out_portal->chunk_eye_mask[chunk_idx] = local_placed_mask;
            out_portal->chunk_eye_count[chunk_idx] = c_eyes;
            out_portal->chunk_all_rolled[chunk_idx] = (uint8_t)all_ok;
            merged_mask |= local_placed_mask;
            chunk_idx++;
        }
    }

    int eye_count = 0;
    for (int j = 0; j < PORTAL_EYE_COUNT; j++)
        if (merged_mask & (1u << j)) eye_count++;

    out_portal->chunk_count = chunk_idx;
    out_portal->eyes_evaluated = 1;
    out_portal->eye_mask = merged_mask;
    out_portal->eye_count = eye_count;
    out_portal->is_activated = (eye_count == PORTAL_EYE_COUNT && all_chunks_activated) ? 1 : 0;

    if (out_portal->is_activated)
    {
        out_portal->is_split_anomaly = 0;
        out_portal->status = PORTAL_STATUS_FULLY_ACTIVATED_12_EYE;
    }
    else if (out_portal->chunk_span > 1 && any_chunk_activated)
    {
        /* Half-lit / asymmetric chunk-split where >= 1 chunk rolled 12/12 while neighbor chunk did not */
        out_portal->is_split_anomaly = 1;
        out_portal->status = PORTAL_STATUS_SPLIT_CHUNK_ANOMALY;
    }
    else if (eye_count == 0)
    {
        out_portal->status = PORTAL_STATUS_UNLIT_0_EYES;
    }
    else
    {
        out_portal->status = PORTAL_STATUS_PARTIAL_EYES;
    }

    return 1;
}

int portal_reconstruct_room(
    int mc_version,
    uint64_t world_seed,
    int start_chunk_x,
    int start_chunk_z,
    PortalRoomInfo *out_portal
)
{
    return portal_run_internal(mc_version, 0, world_seed, start_chunk_x, start_chunk_z, out_portal, 0);
}

int portal_evaluate_eyes(
    int mc_version,
    uint64_t world_seed,
    int start_chunk_x,
    int start_chunk_z,
    PortalRoomInfo *out_portal
)
{
    return portal_run_internal(mc_version, 0, world_seed, start_chunk_x, start_chunk_z, out_portal, 1);
}

int portal_evaluate_eyes_with_salt(
    int mc_version,
    uint64_t step_salt_override,
    uint64_t world_seed,
    int start_chunk_x,
    int start_chunk_z,
    PortalRoomInfo *out_portal
)
{
    return portal_run_internal(mc_version, step_salt_override, world_seed, start_chunk_x, start_chunk_z, out_portal, 1);
}
