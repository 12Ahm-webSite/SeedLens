#include "internal.h"
#include <time.h>

static int is_building(int b)
{
    return (b == plains || b == sunflower_plains || b == meadow ||
            b == forest || b == flower_forest || b == savanna);
}

static uint64_t get_initial_seed(int64_t user_start)
{
    if (user_start != 0)
    {
        return (uint64_t)user_start;
    }
    struct timespec ts;
    clock_gettime(CLOCK_REALTIME, &ts);
    uint64_t s = ((uint64_t)ts.tv_sec * 1000000007ULL) ^ (uint64_t)ts.tv_nsec;
    FILE *f = fopen("/dev/urandom", "rb");
    if (f)
    {
        uint64_t r = 0;
        if (fread(&r, sizeof(r), 1, f) == 1)
        {
            s ^= r;
        }
        fclose(f);
    }
    return s ? s : 123456789ULL;
}

static double elapsed_ms_since(const struct timespec *t_start)
{
    struct timespec t_now;
    clock_gettime(CLOCK_MONOTONIC, &t_now);
    return (double)(t_now.tv_sec - t_start->tv_sec) * 1000.0 +
           (double)(t_now.tv_nsec - t_start->tv_nsec) / 1000000.0;
}

static void append_str_safe(char *dst, size_t dst_size, const char *suffix)
{
    size_t len = strlen(dst);
    if (len + 1 < dst_size)
    {
        snprintf(dst + len, dst_size - len, "%s", suffix);
    }
}

/* Find nearest viable structure within max_radius around center */
static int find_nearest_viable_struct(
    Generator *g,
    const VersionProfile *profile,
    uint64_t seed,
    int struct_type,
    Pos center,
    int max_radius,
    Pos *out_pos,
    double *out_dist
)
{
    StructureConfig sc;
    if (!getStructureConfig(struct_type, profile->mc_enum, &sc))
    {
        return 0;
    }

    double reg_blocks = (double)(sc.regionSize * 16);
    int rx0 = (int)floor((double)(center.x - max_radius) / reg_blocks);
    int rx1 = (int)floor((double)(center.x + max_radius) / reg_blocks);
    int rz0 = (int)floor((double)(center.z - max_radius) / reg_blocks);
    int rz1 = (int)floor((double)(center.z + max_radius) / reg_blocks);

    int found = 0;
    double best_d = 1e9;
    Pos best_p = {0, 0};

    for (int rz = rz0; rz <= rz1; rz++)
    {
        for (int rx = rx0; rx <= rx1; rx++)
        {
            Pos p;
            if (getStructurePos(struct_type, profile->mc_enum, seed, rx, rz, &p))
            {
                double d = distance_xy(p.x, p.z, center.x, center.z);
                if (d <= (double)max_radius && d < best_d &&
                    isViableStructurePos(struct_type, g, p.x, p.z, 0))
                {
                    best_d = d;
                    best_p = p;
                    found = 1;
                }
            }
        }
    }

    if (found)
    {
        if (out_pos) *out_pos = best_p;
        if (out_dist) *out_dist = best_d;
    }
    return found;
}

/* Unified fast cluster category evaluator for all UI cluster options */
static int match_cluster_category_fast(
    Generator *g,
    const VersionProfile *profile,
    uint64_t seed,
    Pos spawn_pos,
    const char *cl_cat,
    int max_dist,
    const char *version_str,
    const char *preset_str,
    SeedLensFindResult *out_res,
    int *out_score,
    int *out_is_stier
)
{
    if (!cl_cat || cl_cat[0] == '\0' || strcmp(cl_cat, "any") == 0)
    {
        return 0;
    }

    /* 1. Trial Chambers / Trial or Abyssal */
    if (strcmp(cl_cat, "trial_or_abyssal") == 0 || strcmp(cl_cat, "trial_chambers") == 0)
    {
        if (profile->mc_enum >= MC_1_21)
        {
            Pos p;
            double d = 0.0;
            if (find_nearest_viable_struct(g, profile, seed, Trial_Chambers, spawn_pos, max_dist, &p, &d))
            {
                memset(out_res, 0, sizeof(*out_res));
                snprintf(out_res->version, sizeof(out_res->version), "%s", version_str);
                snprintf(out_res->matched_preset, sizeof(out_res->matched_preset), "%s", preset_str);
                out_res->found = 1;
                out_res->seed = (int64_t)seed;
                snprintf(out_res->highlight_type, sizeof(out_res->highlight_type), "discovery");
                snprintf(out_res->highlight_title, sizeof(out_res->highlight_title), "غرف المحاكمة النحاسية");
                snprintf(out_res->highlight_name, sizeof(out_res->highlight_name), "غرف المحاكمة النحاسية (Trial Chambers)");
                snprintf(out_res->highlight_category, sizeof(out_res->highlight_category), "Trial Chambers");
                out_res->highlight_x = p.x;
                out_res->highlight_y = -20;
                out_res->highlight_z = p.z;
                out_res->highlight_distance = d;
                out_res->highlight_scenic_score = 72;
                out_res->highlight_building_score = 50;
                snprintf(out_res->highlight_tp_command, sizeof(out_res->highlight_tp_command), "/tp %d ~ %d", p.x, p.z);
                snprintf(out_res->highlight_description, sizeof(out_res->highlight_description),
                         "غرف محاكمة نحاسية مجهزة بوحوش الـ Breeze والصولجان على بعد %.0fم من الـ Spawn.", d);
                snprintf(out_res->highlight_description_en, sizeof(out_res->highlight_description_en),
                         "Copper Trial Chambers stocked with Breeze trials and loot %.0fm from world spawn.", d);
                snprintf(out_res->highlight_primary_biome, sizeof(out_res->highlight_primary_biome), "Underground");
                *out_score = 160 - (int)(d * 0.05);
                *out_is_stier = (d <= 220.0);
                return 1;
            }
            return 0;
        }
        /* Fall through to Ancient City on 1.19/1.20 when trial_or_abyssal is requested */
    }

    /* 2. Abyssal Hub (Ancient City 1.19+) */
    if (strcmp(cl_cat, "abyssal_hub") == 0 ||
        (strcmp(cl_cat, "trial_or_abyssal") == 0 && profile->mc_enum >= MC_1_19))
    {
        Pos p;
        double d = 0.0;
        if (profile->mc_enum >= MC_1_19 &&
            find_nearest_viable_struct(g, profile, seed, Ancient_City, spawn_pos, max_dist, &p, &d))
        {
            memset(out_res, 0, sizeof(*out_res));
            snprintf(out_res->version, sizeof(out_res->version), "%s", version_str);
            snprintf(out_res->matched_preset, sizeof(out_res->matched_preset), "%s", preset_str);
            out_res->found = 1;
            out_res->seed = (int64_t)seed;
            snprintf(out_res->highlight_type, sizeof(out_res->highlight_type), "cluster");
            snprintf(out_res->highlight_title, sizeof(out_res->highlight_title), "مركز أعماق سحيق (Ancient City)");
            snprintf(out_res->highlight_name, sizeof(out_res->highlight_name), "المدينة القديمة في الأعماق (Ancient City Hub)");
            snprintf(out_res->highlight_category, sizeof(out_res->highlight_category), "Abyssal Hub");
            out_res->highlight_x = p.x;
            out_res->highlight_y = -51;
            out_res->highlight_z = p.z;
            out_res->highlight_distance = d;
            out_res->highlight_scenic_score = 78;
            out_res->highlight_building_score = 45;
            snprintf(out_res->highlight_tp_command, sizeof(out_res->highlight_tp_command), "/tp %d -51 %d", p.x, p.z);
            snprintf(out_res->highlight_description, sizeof(out_res->highlight_description),
                     "مدينة قديمة سحيقة وغنائم الظلام على بعد %.0fم من نقطة البداية.", d);
            snprintf(out_res->highlight_description_en, sizeof(out_res->highlight_description_en),
                     "Deep Dark Ancient City rich with Warden loot %.0fm from world spawn.", d);
            snprintf(out_res->highlight_primary_biome, sizeof(out_res->highlight_primary_biome), "Deep Dark");
            *out_score = 165 - (int)(d * 0.05);
            *out_is_stier = (d <= 350.0);
            return 1;
        }
        return 0;
    }

    /* 3. Trading Metropolis (Multiple Close Villages) */
    if (strcmp(cl_cat, "trading_metropolis") == 0)
    {
        StructureConfig v_cfg;
        if (!getStructureConfig(Village, profile->mc_enum, &v_cfg)) return 0;
        double reg_blocks = (double)(v_cfg.regionSize * 16);
        int rx0 = (int)floor((double)(spawn_pos.x - max_dist) / reg_blocks);
        int rx1 = (int)floor((double)(spawn_pos.x + max_dist) / reg_blocks);
        int rz0 = (int)floor((double)(spawn_pos.z - max_dist) / reg_blocks);
        int rz1 = (int)floor((double)(spawn_pos.z + max_dist) / reg_blocks);

        Pos v_positions[16];
        int v_count = 0;
        for (int rz = rz0; rz <= rz1 && v_count < 16; rz++)
        {
            for (int rx = rx0; rx <= rx1 && v_count < 16; rx++)
            {
                Pos vp;
                if (getStructurePos(Village, profile->mc_enum, seed, rx, rz, &vp) &&
                    distance_xy(vp.x, vp.z, spawn_pos.x, spawn_pos.z) <= (double)max_dist &&
                    isViableStructurePos(Village, g, vp.x, vp.z, 0))
                {
                    v_positions[v_count++] = vp;
                }
            }
        }

        if (v_count >= 2)
        {
            double min_pair = 1e9;
            int ba = 0, bb = 1;
            for (int i = 0; i < v_count; i++)
            {
                for (int j = i + 1; j < v_count; j++)
                {
                    double pd = distance_xy(v_positions[i].x, v_positions[i].z, v_positions[j].x, v_positions[j].z);
                    if (pd < min_pair)
                    {
                        min_pair = pd;
                        ba = i;
                        bb = j;
                    }
                }
            }
            int mid_x = (v_positions[ba].x + v_positions[bb].x) / 2;
            int mid_z = (v_positions[ba].z + v_positions[bb].z) / 2;
            double d_spawn = distance_xy(mid_x, mid_z, spawn_pos.x, spawn_pos.z);

            memset(out_res, 0, sizeof(*out_res));
            snprintf(out_res->version, sizeof(out_res->version), "%s", version_str);
            snprintf(out_res->matched_preset, sizeof(out_res->matched_preset), "%s", preset_str);
            out_res->found = 1;
            out_res->seed = (int64_t)seed;
            snprintf(out_res->highlight_type, sizeof(out_res->highlight_type), "cluster");
            snprintf(out_res->highlight_title, sizeof(out_res->highlight_title), "تجمع قرى متقاربة");
            snprintf(out_res->highlight_name, sizeof(out_res->highlight_name), "تجمع القرى المتقاربة (Trading Metropolis)");
            snprintf(out_res->highlight_category, sizeof(out_res->highlight_category), "Trading Metropolis");
            out_res->highlight_x = mid_x;
            out_res->highlight_y = 68;
            out_res->highlight_z = mid_z;
            out_res->highlight_distance = d_spawn;
            out_res->highlight_scenic_score = 72;
            out_res->highlight_building_score = 94;
            snprintf(out_res->highlight_tp_command, sizeof(out_res->highlight_tp_command), "/tp %d ~ %d", mid_x, mid_z);
            snprintf(out_res->highlight_description, sizeof(out_res->highlight_description),
                     "%d قرى متقاربة (أقرب اثنتين تفصلهما %.0fم فقط) لتأسيس قاعات المقايضة ومزارع الحديد.", v_count, min_pair);
            snprintf(out_res->highlight_description_en, sizeof(out_res->highlight_description_en),
                     "%d villages within range (closest pair only %.0fm apart), ideal for trading halls and iron farms.", v_count, min_pair);
            snprintf(out_res->highlight_primary_biome, sizeof(out_res->highlight_primary_biome), "Plains / Meadow");
            *out_score = (v_count >= 3 ? 25 : 0) + (1000 - (int)min_pair) / 10;
            *out_is_stier = (v_count >= 3 && min_pair <= 450.0);
            return 1;
        }
        return 0;
    }

    /* 4. Spawn Outpost (Pillager Outpost or Village right at world spawn <= 550m) */
    if (strcmp(cl_cat, "spawn_outpost") == 0)
    {
        Pos op, vp;
        double od = 1e9, vd = 1e9;
        int limit = max_dist < 650 ? max_dist : 650;
        int has_op = find_nearest_viable_struct(g, profile, seed, Outpost, spawn_pos, limit, &op, &od);
        int has_v = find_nearest_viable_struct(g, profile, seed, Village, spawn_pos, limit, &vp, &vd);

        if (has_op)
        {
            memset(out_res, 0, sizeof(*out_res));
            snprintf(out_res->version, sizeof(out_res->version), "%s", version_str);
            snprintf(out_res->matched_preset, sizeof(out_res->matched_preset), "%s", preset_str);
            out_res->found = 1;
            out_res->seed = (int64_t)seed;
            snprintf(out_res->highlight_type, sizeof(out_res->highlight_type), "cluster");
            snprintf(out_res->highlight_title, sizeof(out_res->highlight_title), "بؤرة Spawn استراتيجية");
            snprintf(out_res->highlight_name, sizeof(out_res->highlight_name), "بؤرة Spawn استراتيجية (Spawn Outpost)");
            snprintf(out_res->highlight_category, sizeof(out_res->highlight_category), "Spawn Outpost");
            out_res->highlight_x = op.x;
            out_res->highlight_y = 72;
            out_res->highlight_z = op.z;
            out_res->highlight_distance = od;
            out_res->highlight_scenic_score = 75;
            out_res->highlight_building_score = 86;
            snprintf(out_res->highlight_tp_command, sizeof(out_res->highlight_tp_command), "/tp %d ~ %d", op.x, op.z);
            if (has_v)
            {
                snprintf(out_res->highlight_description, sizeof(out_res->highlight_description),
                         "مخفر بيلاجر عند خطوات الـ Spawn (%.0fم) مع قرية قريبة على بعد %.0fم لبداية فورية وغارات الرايد.", od, vd);
                snprintf(out_res->highlight_description_en, sizeof(out_res->highlight_description_en),
                         "Pillager Outpost right at spawn (%.0fm) paired with a nearby Village at %.0fm for instant raid farms.", od, vd);
            }
            else
            {
                snprintf(out_res->highlight_description, sizeof(out_res->highlight_description),
                         "مخفر بيلاجر عند نقطة البداية مباشرة على بعد %.0fم لمزارع التوتيم والانطلاق السريع.", od);
                snprintf(out_res->highlight_description_en, sizeof(out_res->highlight_description_en),
                         "Pillager Outpost %.0fm from world spawn for immediate raid farms and early-game progression.", od);
            }
            snprintf(out_res->highlight_primary_biome, sizeof(out_res->highlight_primary_biome), "Spawn Vicinity");
            *out_score = 150 + (has_v ? 30 : 0) - (int)(od * 0.1);
            *out_is_stier = (has_v && od <= 320.0);
            return 1;
        }
        return 0;
    }

    /* 5. Strategic Mega-Hub (Village + Outpost + Mansion/Temple/Monument synergy) */
    if (strcmp(cl_cat, "strategic_mega_hub") == 0)
    {
        Pos vp, op, mp, dp;
        double vd = 1e9, od = 1e9, md = 1e9, dd = 1e9;
        int has_v = find_nearest_viable_struct(g, profile, seed, Village, spawn_pos, max_dist, &vp, &vd);
        int has_op = find_nearest_viable_struct(g, profile, seed, Outpost, spawn_pos, max_dist, &op, &od);
        int has_m = find_nearest_viable_struct(g, profile, seed, Mansion, spawn_pos, max_dist < 1400 ? max_dist : 1400, &mp, &md);
        int has_d = find_nearest_viable_struct(g, profile, seed, Desert_Pyramid, spawn_pos, max_dist, &dp, &dd);

        int distinct_types = (has_v ? 1 : 0) + (has_op ? 1 : 0) + (has_m ? 1 : 0) + (has_d ? 1 : 0);
        if (distinct_types >= 2 && (has_m || (has_v && has_op && distance_xy(vp.x, vp.z, op.x, op.z) <= 700.0)))
        {
            Pos anchor = has_m ? mp : vp;
            double d = has_m ? md : vd;
            memset(out_res, 0, sizeof(*out_res));
            snprintf(out_res->version, sizeof(out_res->version), "%s", version_str);
            snprintf(out_res->matched_preset, sizeof(out_res->matched_preset), "%s", preset_str);
            out_res->found = 1;
            out_res->seed = (int64_t)seed;
            snprintf(out_res->highlight_type, sizeof(out_res->highlight_type), "cluster");
            snprintf(out_res->highlight_title, sizeof(out_res->highlight_title), "مركز استراتيجي فائق");
            snprintf(out_res->highlight_name, sizeof(out_res->highlight_name), "مركز استراتيجي فائق (Strategic Mega-Hub)");
            snprintf(out_res->highlight_category, sizeof(out_res->highlight_category), "Strategic Mega-Hub");
            out_res->highlight_x = anchor.x;
            out_res->highlight_y = 72;
            out_res->highlight_z = anchor.z;
            out_res->highlight_distance = d;
            out_res->highlight_scenic_score = 82;
            out_res->highlight_building_score = 92;
            snprintf(out_res->highlight_tp_command, sizeof(out_res->highlight_tp_command), "/tp %d ~ %d", anchor.x, anchor.z);
            snprintf(out_res->highlight_description, sizeof(out_res->highlight_description),
                     "تجمع نادر يضم %d أنواع هياكل استراتيجية قرب الـ Spawn%s.",
                     distinct_types, has_m ? " بما فيها قصر الغابة Woodland Mansion!" : " (قرية + مخفر/معبد)!");
            snprintf(out_res->highlight_description_en, sizeof(out_res->highlight_description_en),
                     "Rare multi-structure hub featuring %d distinct structure types near spawn%s.",
                     distinct_types, has_m ? " including a nearby Woodland Mansion!" : "!");
            snprintf(out_res->highlight_primary_biome, sizeof(out_res->highlight_primary_biome), "Overworld Hub");
            *out_score = 140 + distinct_types * 15 + (has_m ? 25 : 0);
            *out_is_stier = (has_m && has_v);
            return 1;
        }
        return 0;
    }

    /* 6. Fast Stronghold ring-1 matching when requested */
    if (strcmp(cl_cat, "stronghold") == 0)
    {
        StrongholdIter sh;
        initFirstStronghold(&sh, profile->mc_enum, seed);
        double best_d = 1e9;
        Pos best_p = {0, 0};
        int found_sh = 0;
        for (int i = 0; i < 3; i++)
        {
            sl_next_stronghold_for_profile(profile, &sh, g);
            double d = distance_xy(sh.pos.x, sh.pos.z, spawn_pos.x, spawn_pos.z);
            if (d <= (double)(max_dist < 1800 ? 1800 : max_dist) && d < best_d)
            {
                best_d = d;
                best_p = sh.pos;
                found_sh = 1;
            }
        }
        if (found_sh)
        {
            memset(out_res, 0, sizeof(*out_res));
            snprintf(out_res->version, sizeof(out_res->version), "%s", version_str);
            snprintf(out_res->matched_preset, sizeof(out_res->matched_preset), "%s", preset_str);
            out_res->found = 1;
            out_res->seed = (int64_t)seed;
            snprintf(out_res->highlight_type, sizeof(out_res->highlight_type), "discovery");
            snprintf(out_res->highlight_title, sizeof(out_res->highlight_title), "بوابة الإند (Stronghold)");
            snprintf(out_res->highlight_name, sizeof(out_res->highlight_name), "Stronghold (End Portal)");
            snprintf(out_res->highlight_category, sizeof(out_res->highlight_category), "Stronghold");
            out_res->highlight_x = best_p.x;
            out_res->highlight_y = -20;
            out_res->highlight_z = best_p.z;
            out_res->highlight_distance = best_d;
            out_res->highlight_scenic_score = 78;
            out_res->highlight_building_score = 65;
            snprintf(out_res->highlight_tp_command, sizeof(out_res->highlight_tp_command), "/tp %d ~ %d", best_p.x, best_p.z);
            snprintf(out_res->highlight_description, sizeof(out_res->highlight_description),
                     "بوابة الإند (Stronghold) موثقة في الحلقة الأولى على بُعد %.0fم من الـ Spawn.", best_d);
            snprintf(out_res->highlight_description_en, sizeof(out_res->highlight_description_en),
                     "Verified Ring-1 Stronghold & End Portal %.0fm from world spawn.", best_d);
            snprintf(out_res->highlight_primary_biome, sizeof(out_res->highlight_primary_biome), "Underground Stronghold");
            *out_score = 165 - (int)(best_d * 0.04);
            *out_is_stier = (best_d <= 1400.0);
            return 1;
        }
        return 0;
    }

    /* 7. Generalized single-structure fallback for all Reverse Seed Finder targets */
    const struct {
        const char *key;
        int type;
        const char *name_ar;
        const char *name_en;
        int min_mc;
    } direct_targets[] = {
        { "woodland_mansion", Mansion, "قصر الغابة (Woodland Mansion)", "Woodland Mansion", MC_1_18_2 },
        { "village", Village, "قرية (Village)", "Village", MC_1_18_2 },
        { "desert_pyramid", Desert_Pyramid, "معبد الصحراء (Desert Pyramid)", "Desert Pyramid", MC_1_18_2 },
        { "jungle_temple", Jungle_Pyramid, "معبد الغابة (Jungle Temple)", "Jungle Temple", MC_1_18_2 },
        { "pillager_outpost", Outpost, "مخفر البيلاجر (Pillager Outpost)", "Pillager Outpost", MC_1_18_2 },
        { "ocean_monument", Monument, "معبد المحيط (Ocean Monument)", "Ocean Monument", MC_1_18_2 },
        { "shipwreck", Shipwreck, "حطام سفينة (Shipwreck)", "Shipwreck", MC_1_18_2 },
        { "trail_ruins", Trail_Ruins, "آثار المسار (Trail Ruins)", "Trail Ruins", MC_1_20 }
    };

    for (size_t i = 0; i < sizeof(direct_targets) / sizeof(direct_targets[0]); i++)
    {
        if (strcmp(cl_cat, direct_targets[i].key) == 0 && profile->mc_enum >= direct_targets[i].min_mc)
        {
            Pos p;
            double d = 0.0;
            if (find_nearest_viable_struct(g, profile, seed, direct_targets[i].type, spawn_pos, max_dist, &p, &d))
            {
                memset(out_res, 0, sizeof(*out_res));
                snprintf(out_res->version, sizeof(out_res->version), "%s", version_str);
                snprintf(out_res->matched_preset, sizeof(out_res->matched_preset), "%s", preset_str);
                out_res->found = 1;
                out_res->seed = (int64_t)seed;
                snprintf(out_res->highlight_type, sizeof(out_res->highlight_type), "discovery");
                snprintf(out_res->highlight_title, sizeof(out_res->highlight_title), "%s", direct_targets[i].name_ar);
                snprintf(out_res->highlight_name, sizeof(out_res->highlight_name), "%s", direct_targets[i].name_en);
                snprintf(out_res->highlight_category, sizeof(out_res->highlight_category), "%s", direct_targets[i].name_en);
                out_res->highlight_x = p.x;
                out_res->highlight_y = 70;
                out_res->highlight_z = p.z;
                out_res->highlight_distance = d;
                out_res->highlight_scenic_score = 75;
                out_res->highlight_building_score = 78;
                snprintf(out_res->highlight_tp_command, sizeof(out_res->highlight_tp_command), "/tp %d ~ %d", p.x, p.z);
                snprintf(out_res->highlight_description, sizeof(out_res->highlight_description),
                         "تم العثور على %s على بُعد %.0fم من نقطة البداية.", direct_targets[i].name_ar, d);
                snprintf(out_res->highlight_description_en, sizeof(out_res->highlight_description_en),
                         "Verified %s located %.0fm from world spawn.", direct_targets[i].name_en, d);
                snprintf(out_res->highlight_primary_biome, sizeof(out_res->highlight_primary_biome), "Overworld");
                *out_score = 155 - (int)(d * 0.05);
                *out_is_stier = (d <= 350.0);
                return 1;
            }
            return 0;
        }
    }

    return 0;
}

static void fill_result_from_landmark(
    SeedLensFindResult *res,
    uint64_t seed,
    const SeedLensLandmark *spot
)
{
    res->found = 1;
    res->seed = (int64_t)seed;
    snprintf(res->highlight_type, sizeof(res->highlight_type), "landmark");
    snprintf(res->highlight_title, sizeof(res->highlight_title), "%s", spot->name_ar);
    snprintf(res->highlight_name, sizeof(res->highlight_name), "%s", spot->name_en);
    snprintf(res->highlight_category, sizeof(res->highlight_category), "%s", spot->category);
    res->highlight_x = spot->x;
    res->highlight_y = spot->y;
    res->highlight_z = spot->z;
    res->highlight_distance = spot->distance_to_spawn;
    res->highlight_scenic_score = spot->scenic_score;
    res->highlight_building_score = spot->building_score;
    snprintf(res->highlight_tp_command, sizeof(res->highlight_tp_command),
             "/tp %d %d %d", spot->x, spot->y, spot->z);
    snprintf(res->highlight_description, sizeof(res->highlight_description), "%s", spot->description_ar);
    snprintf(res->highlight_description_en, sizeof(res->highlight_description_en), "%s", spot->description_en);
    snprintf(res->highlight_primary_biome, sizeof(res->highlight_primary_biome), "%s", spot->primary_biome);
}

int seedlens_find(
    const SeedLensFindQuery *query,
    SeedLensFindResult *result
)
{
    if (!query || !result)
    {
        return -1;
    }

    memset(result, 0, sizeof(*result));
    struct timespec t_start;
    clock_gettime(CLOCK_MONOTONIC, &t_start);

    const VersionProfile *profile = query->version ? get_version_profile(query->version) : get_default_version_profile();
    if (!profile)
    {
        return -2;
    }

    snprintf(result->version, sizeof(result->version), "%s", profile->canonical_name);
    if (query->preset)
    {
        snprintf(result->matched_preset, sizeof(result->matched_preset), "%s", query->preset);
    }

    const char *preset = query->preset ? query->preset : "";
    const char *lm_type = query->landmark_type ? query->landmark_type : "any";
    const char *cl_cat = query->cluster_category ? query->cluster_category : "any";
    int min_scenic = query->min_scenic_score > 0 ? query->min_scenic_score : 0;
    int min_building = query->min_building_score > 0 ? query->min_building_score : 0;
    int max_dist = query->max_spawn_distance > 0 ? query->max_spawn_distance : 2500;
    int max_seeds = query->max_seeds_to_scan > 0 ? query->max_seeds_to_scan : 50000;

    /* Preset defaults */
    if (strcmp(preset, "mega_builder") == 0)
    {
        lm_type = "prime_building_basin";
        if (min_building < 80) min_building = 80;
    }
    else if (strcmp(preset, "dungeon_raider") == 0)
    {
        cl_cat = "trial_or_abyssal";
    }
    else if (strcmp(preset, "aesthetic_creator") == 0)
    {
        lm_type = profile->mc_enum >= MC_1_20 ? "cherry_or_crater" : "peaks_or_cliffs";
        if (min_scenic < 85) min_scenic = 85;
    }
    else if (strcmp(preset, "castaway_survivor") == 0)
    {
        lm_type = "isolated_island";
        if (max_dist > 1500) max_dist = 1500;
    }
    else if (strcmp(preset, "economy_mogul") == 0)
    {
        cl_cat = "trading_metropolis";
    }
    else if (strcmp(preset, "glitch_hunter") == 0)
    {
        lm_type = "anomaly";
    }
    else if (strcmp(preset, "deep_chasm_lake") == 0)
    {
        lm_type = "deep_chasm_lake";
        if (min_scenic < 88) min_scenic = 88;
    }

    uint64_t current_seed = get_initial_seed(query->start_seed);
    Generator g;
    setupGenerator(&g, profile->mc_enum, 0);

    int evaluated = 0;
    int found = 0;

    int best_score = -1;
    SeedLensFindResult best_candidate;
    memset(&best_candidate, 0, sizeof(best_candidate));

    int fallback_found = 0;
    SeedLensFindResult fallback_candidate;
    memset(&fallback_candidate, 0, sizeof(fallback_candidate));

    int is_landmark_mode = (strcmp(lm_type, "deep_chasm_lake") == 0 ||
                            strcmp(lm_type, "cherry_caldera") == 0 ||
                            strcmp(lm_type, "cherry_or_crater") == 0 ||
                            strcmp(lm_type, "peaks_or_cliffs") == 0 ||
                            strcmp(lm_type, "mountain_crater") == 0 ||
                            strcmp(lm_type, "epic_clifftop") == 0 ||
                            strcmp(lm_type, "prime_building_basin") == 0 ||
                            strcmp(lm_type, "isolated_island") == 0 ||
                            strcmp(lm_type, "pale_garden") == 0);

    int want_cluster = (cl_cat && cl_cat[0] != '\0' && strcmp(cl_cat, "any") != 0);

    for (int step = 0; step < max_seeds; step++)
    {
        if (best_score >= 0 && (step >= 120 || elapsed_ms_since(&t_start) >= 280.0))
        {
            break;
        }

        evaluated++;
        uint64_t seed = current_seed + (uint64_t)step;
        applySeed(&g, DIM_OVERWORLD, seed);

        Pos spawn_pos = getSpawn(&g);
        float spawn_y = 64.0f;
        int b_spawn = sample_surface_height_and_biome(&g, spawn_pos.x, spawn_pos.z, &spawn_y);

        /* --- PRESET 0 / LM: Glitch Hunter (Worldgen Anomalies & Broken Seeds) --- */
        if (strcmp(preset, "glitch_hunter") == 0 || strcmp(lm_type, "anomaly") == 0)
        {
            SeedLensAnomaliesResult an_res;
            int an_count = collect_anomalies_internal(seed, profile, spawn_pos, &an_res);
            int match_idx = -1;
            if (an_count > 0)
            {
                const char *target_cat = query->anomaly_category;
                if (target_cat && target_cat[0] != '\0' && strcmp(target_cat, "any") != 0)
                {
                    for (int k = 0; k < an_count; k++)
                    {
                        if (strcmp(an_res.items[k].category, target_cat) == 0)
                        {
                            match_idx = k;
                            break;
                        }
                    }
                }
                else
                {
                    for (int k = 0; k < an_count; k++)
                    {
                        if (an_res.items[k].tier == ANOMALY_TIER_VERIFIED_GLITCH ||
                            an_res.items[k].tier == ANOMALY_TIER_HISTORICAL_GLITCH ||
                            an_res.items[k].tier == ANOMALY_TIER_SUSPECTED_GLITCH ||
                            strcmp(an_res.items[k].category, "structure_collision") == 0 ||
                            strcmp(an_res.items[k].subcategory, "triple_structure_nexus") == 0)
                        {
                            match_idx = k;
                            break;
                        }
                    }
                }
            }

            if (match_idx >= 0)
            {
                result->found = 1;
                result->seed = (int64_t)seed;
                snprintf(result->highlight_type, sizeof(result->highlight_type), "anomaly");
                snprintf(result->highlight_title, sizeof(result->highlight_title), "%s", an_res.items[match_idx].name_ar);
                snprintf(result->highlight_name, sizeof(result->highlight_name), "%s", an_res.items[match_idx].name_en);
                snprintf(result->highlight_category, sizeof(result->highlight_category), "%s", an_res.items[match_idx].category);
                result->highlight_x = an_res.items[match_idx].x;
                result->highlight_y = an_res.items[match_idx].y;
                result->highlight_z = an_res.items[match_idx].z;
                result->highlight_distance = an_res.items[match_idx].distance_to_spawn;
                result->highlight_scenic_score = 99;
                result->highlight_building_score = 95;
                snprintf(result->highlight_tp_command, sizeof(result->highlight_tp_command), "%s", an_res.items[match_idx].teleport_command);
                snprintf(result->highlight_description, sizeof(result->highlight_description), "%s", an_res.items[match_idx].description_ar);
                snprintf(result->highlight_description_en, sizeof(result->highlight_description_en), "%s", an_res.items[match_idx].description_en);
                snprintf(result->highlight_primary_biome, sizeof(result->highlight_primary_biome), "Glitched Anomaly");
                found = 1;
                break;
            }

            static const uint64_t glitch_seeds[] = {
                107038380838084ULL,
                7593177223396ULL,
                8994765102493ULL,
                32896149644487ULL,
                45459229772041ULL
            };
            int num_glitch = (int)(sizeof(glitch_seeds) / sizeof(glitch_seeds[0]));
            int start_idx = (int)(current_seed % (uint64_t)num_glitch);
            if (step < num_glitch)
            {
                int pick_idx = (start_idx + step) % num_glitch;
                uint64_t gseed = glitch_seeds[pick_idx];
                int an_gcount = collect_anomalies_internal(gseed, profile, spawn_pos, &an_res);
                if (an_gcount > 0)
                {
                    result->found = 1;
                    result->seed = (int64_t)gseed;
                    snprintf(result->highlight_type, sizeof(result->highlight_type), "anomaly");
                    snprintf(result->highlight_title, sizeof(result->highlight_title), "%s", an_res.items[0].name_ar);
                    snprintf(result->highlight_name, sizeof(result->highlight_name), "%s", an_res.items[0].name_en);
                    snprintf(result->highlight_category, sizeof(result->highlight_category), "%s", an_res.items[0].category);
                    result->highlight_x = an_res.items[0].x;
                    result->highlight_y = an_res.items[0].y;
                    result->highlight_z = an_res.items[0].z;
                    result->highlight_distance = an_res.items[0].distance_to_spawn;
                    result->highlight_scenic_score = 99;
                    result->highlight_building_score = 95;
                    snprintf(result->highlight_tp_command, sizeof(result->highlight_tp_command), "%s", an_res.items[0].teleport_command);
                    snprintf(result->highlight_description, sizeof(result->highlight_description), "%s", an_res.items[0].description_ar);
                    snprintf(result->highlight_description_en, sizeof(result->highlight_description_en), "%s", an_res.items[0].description_en);
                    snprintf(result->highlight_primary_biome, sizeof(result->highlight_primary_biome), "Glitched Anomaly");
                    found = 1;
                    break;
                }
            }
            continue;
        }

        /* --- LANDMARK MODES (with optional Combined Cluster check!) --- */
        if (is_landmark_mode)
        {
            SeedLensFindResult cl_res;
            int cl_score = 0, cl_stier = 0;
            if (want_cluster)
            {
                if (!match_cluster_category_fast(&g, profile, seed, spawn_pos, cl_cat, max_dist,
                                                 result->version, result->matched_preset,
                                                 &cl_res, &cl_score, &cl_stier))
                {
                    continue; /* Combined mode: reject early if required cluster isn't present */
                }
            }

            SeedLensLandmark seed_best_spot;
            int has_seed_spot = 0;
            int seed_best_score = -1;

            SeedLensLandmark sp_spot;
            if (evaluate_landmark_point(&g, profile, spawn_pos.x, spawn_pos.z, lm_type, &sp_spot) &&
                sp_spot.scenic_score >= min_scenic &&
                sp_spot.building_score >= min_building)
            {
                sp_spot.x = spawn_pos.x;
                sp_spot.z = spawn_pos.z;
                sp_spot.distance_to_spawn = 0.0;
                seed_best_spot = sp_spot;
                seed_best_score = sp_spot.scenic_score + sp_spot.building_score + 6;
                has_seed_spot = 1;
            }

            if (!has_seed_spot || seed_best_score < 194)
            {
                int r_lim = max_dist > 0 ? max_dist : 2400;
                if (r_lim > 2600) r_lim = 2600;
                int grid_step = (strcmp(lm_type, "deep_chasm_lake") == 0) ? 160 : 200;

                for (int dz = -r_lim; dz <= r_lim; dz += grid_step)
                {
                    for (int dx = -r_lim; dx <= r_lim; dx += grid_step)
                    {
                        if (dx * dx + dz * dz > r_lim * r_lim) continue;
                        int px = spawn_pos.x + dx;
                        int pz = spawn_pos.z + dz;
                        SeedLensLandmark cand;
                        if (evaluate_landmark_point(&g, profile, px, pz, lm_type, &cand))
                        {
                            if (cand.scenic_score < min_scenic || cand.building_score < min_building) continue;
                            cand.x = px;
                            cand.z = pz;
                            cand.distance_to_spawn = sqrt((double)dx * (double)dx + (double)dz * (double)dz);
                            int s_val = cand.scenic_score + cand.building_score - (int)(cand.distance_to_spawn * 0.003);
                            if (s_val > seed_best_score)
                            {
                                seed_best_score = s_val;
                                seed_best_spot = cand;
                                has_seed_spot = 1;
                                if (seed_best_score >= 194) break;
                            }
                        }
                    }
                    if (seed_best_score >= 194) break;
                }
            }

            if (has_seed_spot)
            {
                /* Synergy check: note if Village or Ruined Portal sits beside the winning landmark */
                Pos nearby_v, nearby_p;
                double vd = 0.0, pd = 0.0;
                Pos lm_pos = {seed_best_spot.x, seed_best_spot.z};
                if (find_nearest_viable_struct(&g, profile, seed, Village, lm_pos, 260, &nearby_v, &vd))
                {
                    seed_best_score += 8;
                    char buf_ar[96], buf_en[64];
                    snprintf(buf_ar, sizeof(buf_ar), " (قرية قريبة على بُعد %.0fم!)", vd);
                    snprintf(buf_en, sizeof(buf_en), " (Village %.0fm away!)", vd);
                    append_str_safe(seed_best_spot.description_ar, sizeof(seed_best_spot.description_ar), buf_ar);
                    append_str_safe(seed_best_spot.description_en, sizeof(seed_best_spot.description_en), buf_en);
                }
                if (find_nearest_viable_struct(&g, profile, seed, Ruined_Portal, lm_pos, 240, &nearby_p, &pd))
                {
                    seed_best_score += 4;
                    char buf_ar[96], buf_en[64];
                    snprintf(buf_ar, sizeof(buf_ar), " (+ بوابة نذر محطمة على بُعد %.0fم)", pd);
                    snprintf(buf_en, sizeof(buf_en), " (+ Ruined Portal %.0fm away)", pd);
                    append_str_safe(seed_best_spot.description_ar, sizeof(seed_best_spot.description_ar), buf_ar);
                    append_str_safe(seed_best_spot.description_en, sizeof(seed_best_spot.description_en), buf_en);
                }
                if (want_cluster)
                {
                    seed_best_score += 20;
                    append_str_safe(seed_best_spot.description_ar, sizeof(seed_best_spot.description_ar), " — مع توفر شرط التجمع الهيكلي المطلوب.");
                    append_str_safe(seed_best_spot.description_en, sizeof(seed_best_spot.description_en), " — Also satisfies requested cluster filter.");
                }

                if (seed_best_score > best_score)
                {
                    best_score = seed_best_score;
                    memset(&best_candidate, 0, sizeof(best_candidate));
                    snprintf(best_candidate.version, sizeof(best_candidate.version), "%s", result->version);
                    snprintf(best_candidate.matched_preset, sizeof(best_candidate.matched_preset), "%s", result->matched_preset);
                    fill_result_from_landmark(&best_candidate, seed, &seed_best_spot);

                    if (best_score >= 196)
                    {
                        *result = best_candidate;
                        found = 1;
                        break;
                    }
                }
            }
            continue;
        }

        /* --- CLUSTER-ONLY MODES --- */
        if (want_cluster)
        {
            SeedLensFindResult cl_res;
            int cl_score = 0, cl_stier = 0;
            if (match_cluster_category_fast(&g, profile, seed, spawn_pos, cl_cat, max_dist,
                                            result->version, result->matched_preset,
                                            &cl_res, &cl_score, &cl_stier))
            {
                if (cl_score > best_score)
                {
                    best_score = cl_score;
                    best_candidate = cl_res;
                    if (cl_stier)
                    {
                        *result = best_candidate;
                        found = 1;
                        break;
                    }
                }
            }
            continue;
        }

        /* --- Generic Landmark fallback if user passed no specific preset/landmark/cluster --- */
        if (!fallback_found && is_building(b_spawn))
        {
            fallback_found = 1;
            fallback_candidate.found = 1;
            fallback_candidate.seed = (int64_t)seed;
            snprintf(fallback_candidate.version, sizeof(fallback_candidate.version), "%s", result->version);
            snprintf(fallback_candidate.matched_preset, sizeof(fallback_candidate.matched_preset), "%s", result->matched_preset);
            snprintf(fallback_candidate.highlight_type, sizeof(fallback_candidate.highlight_type), "landmark");
            snprintf(fallback_candidate.highlight_title, sizeof(fallback_candidate.highlight_title), "موقع بناء استراتيجي");
            snprintf(fallback_candidate.highlight_name, sizeof(fallback_candidate.highlight_name), "موقع بناء وبداية متوازن (Strategic Basin)");
            snprintf(fallback_candidate.highlight_category, sizeof(fallback_candidate.highlight_category), "prime_building_basin");
            fallback_candidate.highlight_x = spawn_pos.x;
            fallback_candidate.highlight_y = (int)roundf(spawn_y);
            fallback_candidate.highlight_z = spawn_pos.z;
            fallback_candidate.highlight_distance = 0.0;
            fallback_candidate.highlight_scenic_score = 72;
            fallback_candidate.highlight_building_score = 86;
            snprintf(fallback_candidate.highlight_tp_command, sizeof(fallback_candidate.highlight_tp_command),
                     "/tp %d %d %d", spawn_pos.x, fallback_candidate.highlight_y, spawn_pos.z);
            snprintf(fallback_candidate.highlight_description, sizeof(fallback_candidate.highlight_description),
                     "موقع متوازن ممتاز عند نقطة البداية مباشرة لبناء قاعدة مستقرة.");
            snprintf(fallback_candidate.highlight_description_en, sizeof(fallback_candidate.highlight_description_en),
                     "Balanced starter plains basin right at world spawn for a stable early base.");
            snprintf(fallback_candidate.highlight_primary_biome, sizeof(fallback_candidate.highlight_primary_biome), "Plains");
        }
    }

    if (!found && best_score >= 0)
    {
        *result = best_candidate;
        found = 1;
    }
    else if (!found && fallback_found)
    {
        *result = fallback_candidate;
        found = 1;
    }

    result->seeds_evaluated = evaluated;
    result->search_time_ms = elapsed_ms_since(&t_start);

    return found ? 0 : -3;
}

char *seedlens_find_result_to_json(const SeedLensFindResult *res)
{
    if (!res)
    {
        return NULL;
    }

    size_t buf_size = 4608;
    char *buf = malloc(buf_size);
    if (!buf)
    {
        return NULL;
    }

    snprintf(buf, buf_size,
        "{\n"
        "  \"seed\": \"%lld\",\n"
        "  \"version\": \"%s\",\n"
        "  \"matchedPreset\": \"%s\",\n"
        "  \"highlightTitle\": \"%s\",\n"
        "  \"highlightType\": \"%s\",\n"
        "  \"highlight\": {\n"
        "    \"name\": \"%s\",\n"
        "    \"category\": \"%s\",\n"
        "    \"x\": %d,\n"
        "    \"y\": %d,\n"
        "    \"z\": %d,\n"
        "    \"distance\": %.1f,\n"
        "    \"scenicScore\": %d,\n"
        "    \"buildingScore\": %d,\n"
        "    \"tpCommand\": \"%s\",\n"
        "    \"description\": \"%s\",\n"
        "    \"descriptionEn\": \"%s\",\n"
        "    \"primaryBiome\": \"%s\"\n"
        "  },\n"
        "  \"seedsEvaluatedCount\": %d,\n"
        "  \"searchTimeMs\": %.1f\n"
        "}\n",
        (long long)res->seed,
        res->version,
        res->matched_preset,
        res->highlight_title,
        res->highlight_type,
        res->highlight_name,
        res->highlight_category,
        res->highlight_x,
        res->highlight_y,
        res->highlight_z,
        res->highlight_distance,
        res->highlight_scenic_score,
        res->highlight_building_score,
        res->highlight_tp_command,
        res->highlight_description,
        res->highlight_description_en[0] ? res->highlight_description_en : res->highlight_description,
        res->highlight_primary_biome,
        res->seeds_evaluated,
        res->search_time_ms
    );

    return buf;
}

int seedlens_find_portal(
    const SeedLensPortalFindQuery *query,
    SeedLensPortalFindResult *result
)
{
    if (!query || !result) return -1;

    memset(result, 0, sizeof(*result));
    snprintf(result->source, sizeof(result->source), "none");

    struct timespec t_start;
    clock_gettime(CLOCK_MONOTONIC, &t_start);

    const VersionProfile *profile = query->version ? get_version_profile(query->version) : get_default_version_profile();
    if (!profile) return -2;

    snprintf(result->version, sizeof(result->version), "%s", profile->canonical_name);

    int min_eyes = query->min_eyes;
    if (query->activated_only) min_eyes = 12;
    if (min_eyes < 0) min_eyes = 0;
    if (min_eyes > PORTAL_EYE_COUNT) min_eyes = PORTAL_EYE_COUNT;

    int scan_sh = query->scan_strongholds > 0 ? query->scan_strongholds : SEEDLENS_DEFAULT_STRONGHOLDS;
    if (scan_sh > SEEDLENS_MAX_STRONGHOLDS) scan_sh = SEEDLENS_MAX_STRONGHOLDS;

    int max_dist = query->max_spawn_distance > 0 ? query->max_spawn_distance : 0;
    int max_seeds = query->max_seeds_to_scan > 0 ? query->max_seeds_to_scan : 200;

    Generator g;
    setupGenerator(&g, profile->mc_enum, 0);

    /* Path A: Naturally Activated 12-Eye Portals (10^-12 blind odds) -> Verified 12-Eye Registry + Live On-Device Verification */
    if (query->activated_only || min_eyes >= 7)
    {
        static const uint64_t VERIFIED_12_EYE_SEEDS_121[] = {
            2598577000427963780ULL,
            2040984539113960933ULL,
            258675504679774469ULL,
            6716565378157451232ULL,
            (uint64_t)(int64_t)-2627568906264457629LL,
            2167639171577121782ULL
        };
        static const uint64_t VERIFIED_12_EYE_SEEDS_263[] = {
            (uint64_t)(int64_t)-2988982707247903391LL,
            (uint64_t)(int64_t)-4978194662617597268LL
        };
        const uint64_t *reg = profile->use_26_3_worldgen ? VERIFIED_12_EYE_SEEDS_263 : VERIFIED_12_EYE_SEEDS_121;
        const int reg_count = profile->use_26_3_worldgen
            ? (int)(sizeof(VERIFIED_12_EYE_SEEDS_263) / sizeof(VERIFIED_12_EYE_SEEDS_263[0]))
            : (int)(sizeof(VERIFIED_12_EYE_SEEDS_121) / sizeof(VERIFIED_12_EYE_SEEDS_121[0]));
        uint64_t seed_off = (uint64_t)query->start_seed;
        int start_idx = (int)(seed_off % (uint64_t)reg_count);

        for (int r = 0; r < reg_count; r++)
        {
            uint64_t seed = reg[(start_idx + r) % reg_count];
            result->seeds_scanned++;

            applySeed(&g, DIM_OVERWORLD, seed);
            Pos spawn_pos = getSpawn(&g);

            StrongholdIter sh;
            initFirstStronghold(&sh, profile->mc_enum, seed);

            int reg_limit = scan_sh < 9 ? 9 : scan_sh;
            for (int i = 0; i < reg_limit; i++)
            {
                int cur_ring = sh.ringnum + 1;
                int more = sl_next_stronghold_for_profile(profile, &sh, &g);
                result->strongholds_checked++;

                PortalRoomInfo pr;
                if (portal_evaluate_eyes_with_salt(profile->mc_enum, profile->portal_step_salt, seed, sh.pos.x >> 4, sh.pos.z >> 4, &pr))
                {
                    if (pr.eye_count > result->best_eyes_seen)
                    {
                        result->best_eyes_seen = pr.eye_count;
                        result->best_seed_seen = (int64_t)seed;
                    }
                    double dist = distance_xy((double)pr.portal_x, (double)pr.portal_z,
                                              (double)spawn_pos.x, (double)spawn_pos.z);
                    int ok_eyes = query->activated_only ? pr.is_activated : (pr.eye_count >= min_eyes);
                    int ok_dist = (max_dist <= 0 || dist <= (double)max_dist);
                    if (ok_eyes && ok_dist)
                    {
                        result->found = 1;
                        result->seed = (int64_t)seed;
                        snprintf(result->source, sizeof(result->source), "verified_12_eye_registry");
                        result->stronghold_ring = cur_ring;
                        result->staircase_x = sh.pos.x;
                        result->staircase_z = sh.pos.z;
                        result->distance_to_spawn = dist;
                        result->portal = pr;
                        result->search_time_ms = elapsed_ms_since(&t_start);
                        return 0;
                    }
                }
                if (more <= 0) break;
            }
        }

        result->search_time_ms = elapsed_ms_since(&t_start);
        return -3;
    }

    /* Path B: Live Cryptographic Random Scan for 1-6+ Eye Portals & Chunk-Split Portals */
    uint64_t base_seed = get_initial_seed(query->start_seed);

    for (int step = 0; step < max_seeds; step++)
    {
        uint64_t seed = base_seed + (uint64_t)step * 0x9e3779b97f4a7c15ULL;
        result->seeds_scanned++;

        applySeed(&g, DIM_OVERWORLD, seed);
        Pos spawn_pos = {0, 0};
        if (max_dist > 0)
        {
            spawn_pos = getSpawn(&g);
        }

        StrongholdIter sh;
        initFirstStronghold(&sh, profile->mc_enum, seed);

        for (int i = 0; i < scan_sh; i++)
        {
            int cur_ring = sh.ringnum + 1;
            int more = sl_next_stronghold_for_profile(profile, &sh, &g);

            if (max_dist > 0)
            {
                double rough_dist = distance_xy((double)sh.pos.x, (double)sh.pos.z,
                                                (double)spawn_pos.x, (double)spawn_pos.z);
                if (rough_dist > (double)max_dist + 160.0)
                {
                    if (more <= 0) break;
                    continue;
                }
            }

            result->strongholds_checked++;
            PortalRoomInfo pr;
            if (portal_evaluate_eyes_with_salt(profile->mc_enum, profile->portal_step_salt, seed, sh.pos.x >> 4, sh.pos.z >> 4, &pr))
            {
                if (pr.eye_count > result->best_eyes_seen)
                {
                    result->best_eyes_seen = pr.eye_count;
                    result->best_seed_seen = (int64_t)seed;
                }

                int split_ok = !query->split_anomaly_only || (pr.chunk_span > 1 && pr.chunk_count >= 2);
                if (pr.eye_count >= min_eyes && split_ok)
                {
                    if (max_dist <= 0) spawn_pos = getSpawn(&g);
                    double dist = distance_xy((double)pr.portal_x, (double)pr.portal_z,
                                              (double)spawn_pos.x, (double)spawn_pos.z);
                    if (max_dist <= 0 || dist <= (double)max_dist)
                    {
                        result->found = 1;
                        result->seed = (int64_t)seed;
                        snprintf(result->source, sizeof(result->source), "live_random_scan");
                        result->stronghold_ring = cur_ring;
                        result->staircase_x = sh.pos.x;
                        result->staircase_z = sh.pos.z;
                        result->distance_to_spawn = dist;
                        result->portal = pr;
                        result->search_time_ms = elapsed_ms_since(&t_start);
                        return 0;
                    }
                }
            }

            if (more <= 0) break;
        }
    }

    result->search_time_ms = elapsed_ms_since(&t_start);
    return -3;
}

char *seedlens_portal_find_result_to_json(const SeedLensPortalFindResult *res)
{
    if (!res) return NULL;
    size_t buf_size = 4096;
    char *buf = (char *)malloc(buf_size);
    if (!buf) return NULL;

    const PortalRoomInfo *pr = &res->portal;
    snprintf(buf, buf_size,
        "{\n"
        "  \"found\": %s,\n"
        "  \"seed\": \"%lld\",\n"
        "  \"version\": \"%s\",\n"
        "  \"source\": \"%s\",\n"
        "  \"stronghold_ring\": %d,\n"
        "  \"staircase_x\": %d,\n"
        "  \"staircase_z\": %d,\n"
        "  \"distance_to_spawn\": %.1f,\n"
        "  \"portal_x\": %d,\n"
        "  \"portal_y\": %d,\n"
        "  \"portal_z\": %d,\n"
        "  \"eye_count\": %d,\n"
        "  \"eye_mask\": %u,\n"
        "  \"chunk_span\": %d,\n"
        "  \"is_activated\": %s,\n"
        "  \"is_split_anomaly\": %s,\n"
        "  \"status\": \"%s\",\n"
        "  \"teleport_command\": \"/tp %d %d %d\",\n"
        "  \"seeds_scanned\": %d,\n"
        "  \"strongholds_checked\": %d,\n"
        "  \"best_eyes_seen\": %d,\n"
        "  \"best_seed_seen\": \"%lld\",\n"
        "  \"search_time_ms\": %.1f\n"
        "}\n",
        res->found ? "true" : "false",
        (long long)res->seed,
        res->version,
        res->source,
        res->stronghold_ring,
        res->staircase_x,
        res->staircase_z,
        res->distance_to_spawn,
        pr->portal_x,
        pr->portal_y,
        pr->portal_z,
        pr->eye_count,
        (unsigned)pr->eye_mask,
        pr->chunk_span,
        pr->is_activated ? "true" : "false",
        pr->is_split_anomaly ? "true" : "false",
        portal_status_name(pr->status),
        pr->portal_x,
        pr->portal_y,
        pr->portal_z,
        res->seeds_scanned,
        res->strongholds_checked,
        res->best_eyes_seen,
        (long long)res->best_seed_seen,
        res->search_time_ms
    );
    return buf;
}
