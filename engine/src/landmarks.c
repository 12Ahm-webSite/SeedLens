#include "internal.h"
#include "util.h"
#include <math.h>

#define LANDMARKS_SCAN_RADIUS 4560
#define LANDMARKS_SCAN_STEP 120
#define MAX_CANDIDATE_LANDMARKS 256
#define MAX_CACHED_STRUCTURES 256

static int is_high_peak_biome(int b)
{
    return (b == jagged_peaks || b == frozen_peaks || b == stony_peaks || b == snowy_slopes);
}

static int is_ocean_biome(int b)
{
    return (b == ocean || b == deep_ocean || b == warm_ocean || b == lukewarm_ocean ||
            b == cold_ocean || b == deep_cold_ocean || b == deep_frozen_ocean ||
            b == deep_lukewarm_ocean || b == frozen_ocean);
}

static int is_building_biome(int b)
{
    return (b == plains || b == sunflower_plains || b == meadow ||
            b == forest || b == flower_forest || b == savanna);
}

static int is_valley_floor_biome(int b)
{
    return (b == plains || b == sunflower_plains || b == meadow ||
            b == river || b == frozen_river || b == forest ||
            b == flower_forest || b == birch_forest || b == grove ||
            b == cherry_grove);
}

static void add_unique_surrounding_biome(SeedLensLandmark *lm, const char *biome_name)
{
    if (!biome_name || lm->surrounding_biome_count >= 4)
    {
        return;
    }
    for (int i = 0; i < lm->surrounding_biome_count; i++)
    {
        if (strcmp(lm->surrounding_biomes[i], biome_name) == 0)
        {
            return;
        }
    }
    snprintf(lm->surrounding_biomes[lm->surrounding_biome_count],
             sizeof(lm->surrounding_biomes[0]), "%s", biome_name);
    lm->surrounding_biome_count++;
}

static int clamp_score(int val, int lo, int hi)
{
    if (val < lo) return lo;
    if (val > hi) return hi;
    return val;
}

/* Sample approximate terrain elevation (blocks) and clean surface biome without cave-biome leakage. */
int sample_surface_height_and_biome(
    const Generator *g,
    int block_x,
    int block_z,
    float *out_y
)
{
    int64_t np[6];
    int id = sampleBiomeNoise(&g->bn, np, block_x >> 2, 0, block_z >> 2, NULL, 0);
    float y = (float)np[NP_DEPTH] / 76.0f;
    if (out_y)
    {
        *out_y = y;
    }
    /* Underground cave biomes override 3D biome noise near Y=64; resample just above surface. */
    if (id == dripstone_caves || id == lush_caves || id == deep_dark)
    {
        int by = ((int)y + 24) >> 2;
        if (by < 16) by = 16;
        id = sampleBiomeNoise(&g->bn, np, block_x >> 2, by, block_z >> 2, NULL, 0);
    }
    return id;
}

static int category_matches_filter(const char *filter, const char *category)
{
    if (!filter || filter[0] == '\0' || strcmp(filter, "any") == 0)
    {
        return 1;
    }
    if (strcmp(filter, category) == 0)
    {
        return 1;
    }
    if (strcmp(filter, "cherry_or_crater") == 0)
    {
        return (strcmp(category, "cherry_caldera") == 0 ||
                strcmp(category, "cherry_grove") == 0 ||
                strcmp(category, "mountain_crater") == 0);
    }
    if (strcmp(filter, "peaks_or_cliffs") == 0)
    {
        return (strcmp(category, "mountain_crater") == 0 ||
                strcmp(category, "epic_clifftop") == 0);
    }
    return 0;
}

static void append_text_safely(char *dst, size_t dst_size, const char *suffix)
{
    size_t len = strlen(dst);
    if (len + 1 < dst_size)
    {
        snprintf(dst + len, dst_size - len, "%s", suffix);
    }
}

int evaluate_landmark_point(
    const Generator *g,
    const VersionProfile *profile,
    int x,
    int z,
    const char *filter_category,
    SeedLensLandmark *out_spot
)
{
    if (!g || !profile || !out_spot)
    {
        return 0;
    }

    float center_y = 64.0f;
    int b_surf = sample_surface_height_and_biome(g, x, z, &center_y);
    int check_all = (!filter_category || filter_category[0] == '\0' || strcmp(filter_category, "any") == 0);

    SeedLensLandmark spot;
    memset(&spot, 0, sizeof(spot));

    /* 1. Cherry Blossom Caldera / Sunken Cherry Ring Bowl (or Highland) */
    if ((check_all ||
         strcmp(filter_category, "cherry_caldera") == 0 ||
         strcmp(filter_category, "cherry_or_crater") == 0) &&
        profile->mc_enum >= MC_1_20 &&
        !is_ocean_biome(b_surf) &&
        (b_surf == cherry_grove || (center_y <= 120.0f && is_valley_floor_biome(b_surf))))
    {
        int peak_rim = 0;
        int cherry_rim = 0;
        int rise20 = 0;
        float max_ry = -999.0f;
        float sum_ry = 0.0f;
        int surf_is_cherry = (b_surf == cherry_grove);

        for (int a = 0; a < 8; a++)
        {
            double rad = (double)a * 45.0 * M_PI / 180.0;
            int sx = x + (int)(165.0 * cos(rad));
            int sz = z + (int)(165.0 * sin(rad));
            float ry = 64.0f;
            int rb = sample_surface_height_and_biome(g, sx, sz, &ry);

            if (ry > max_ry) max_ry = ry;
            sum_ry += ry;
            if (ry >= center_y + 20.0f) rise20++;
            if (rb == cherry_grove) cherry_rim++;
            if (is_high_peak_biome(rb)) peak_rim++;

            const char *s_name = biome2str(profile->mc_enum, rb);
            if (s_name) add_unique_surrounding_biome(&spot, s_name);
        }

        float relief = max_ry - center_y;
        float avg_rise = (sum_ry / 8.0f) - center_y;
        int is_cherry_ring_bowl = (cherry_rim >= 3 && (rise20 >= 4 || peak_rim >= 2) && relief >= 28.0f);
        int is_classic_cherry_caldera = (surf_is_cherry && peak_rim >= 4 && relief >= 12.0f);

        if (is_cherry_ring_bowl || is_classic_cherry_caldera)
        {
            snprintf(spot.category, sizeof(spot.category), "cherry_caldera");
            snprintf(spot.name_ar, sizeof(spot.name_ar),
                     is_cherry_ring_bowl ? "فوهة كرز طبيعية محاطة بساكورا" : "فوهة كرز جبلية");
            snprintf(spot.name_en, sizeof(spot.name_en), "Cherry Blossom Caldera");

            int bonus = (int)(relief / 14.0f) + cherry_rim + peak_rim + (avg_rise >= 30.0f ? 2 : 0);
            spot.scenic_score = clamp_score(89 + bonus, 90, 99);
            spot.building_score = clamp_score(84 + (b_surf == plains || b_surf == meadow ? 6 : 2), 82, 95);
            spot.y = clamp_score((int)roundf(center_y), 30, 220);

            snprintf(spot.tags[0], sizeof(spot.tags[0]), "cherry_blossom");
            snprintf(spot.tags[1], sizeof(spot.tags[1]), "caldera_bowl");
            snprintf(spot.tags[2], sizeof(spot.tags[2]),
                     (b_surf == river || b_surf == frozen_river) ? "caldera_lake" : "scenic_valley");
            spot.tag_count = 3;

            snprintf(spot.description_ar, sizeof(spot.description_ar),
                     "منخفض طبيعي تحيط به حواف الكرز الوردي والقمم بارتفاع فارق %.0f بلوكاً (أعلى حافة Y=%.0f)؛ موقع سينمائي مبهر للبناء داخل الفوهة أو على حوافها.",
                     relief, max_ry);
            snprintf(spot.description_en, sizeof(spot.description_en),
                     "Enclosed caldera ringed by cherry blossom walls and mountain peaks (%.0f-block vertical relief, rim up to Y=%.0f).",
                     relief, max_ry);

            const char *pb = biome2str(profile->mc_enum, b_surf);
            snprintf(spot.primary_biome, sizeof(spot.primary_biome), "%s", pb ? pb : "cherry_grove");
            *out_spot = spot;
            return 1;
        }
        else if (surf_is_cherry && check_all)
        {
            snprintf(spot.category, sizeof(spot.category), "cherry_grove");
            snprintf(spot.name_ar, sizeof(spot.name_ar), "بستان كرز جبلي");
            snprintf(spot.name_en, sizeof(spot.name_en), "Cherry Blossom Highland");
            spot.scenic_score = 86;
            spot.building_score = 82;
            spot.y = clamp_score((int)roundf(center_y), 63, 210);
            snprintf(spot.tags[0], sizeof(spot.tags[0]), "cherry_blossom");
            snprintf(spot.tags[1], sizeof(spot.tags[1]), "highland");
            snprintf(spot.tags[2], sizeof(spot.tags[2]), "pink_canopy");
            spot.tag_count = 3;
            snprintf(spot.description_ar, sizeof(spot.description_ar),
                     "مرتفعات خلابة من بساتين الكرز على تلال مرتفعة (Y=%d)؛ إطلالة طبيعية مبهجة لتأسيس قرية هادئة.",
                     spot.y);
            snprintf(spot.description_en, sizeof(spot.description_en),
                     "Elevated cherry grove plateau (Y=%d) with open floral slopes.",
                     spot.y);
            snprintf(spot.primary_biome, sizeof(spot.primary_biome), "cherry_grove");
            *out_spot = spot;
            return 1;
        }
    }

    /* 2. Enclosed Caldera Lake / Deep Sinkhole Chasm (True 3D Sunken Bowl) */
    if ((check_all || strcmp(filter_category, "deep_chasm_lake") == 0) &&
        !is_ocean_biome(b_surf) &&
        center_y <= 72.0f &&
        is_valley_floor_biome(b_surf))
    {
        memset(&spot, 0, sizeof(spot));
        int rise30 = 0;
        int high_rim = 0;
        int cherry_rim = 0;
        float max_ry = -999.0f;
        float sum_ry = 0.0f;

        for (int a = 0; a < 8; a++)
        {
            double rad = (double)a * 45.0 * M_PI / 180.0;
            int sx = x + (int)(165.0 * cos(rad));
            int sz = z + (int)(165.0 * sin(rad));
            float ry = 64.0f;
            int rb = sample_surface_height_and_biome(g, sx, sz, &ry);

            if (ry > max_ry) max_ry = ry;
            sum_ry += ry;
            if (ry >= center_y + 30.0f) rise30++;
            if (is_high_peak_biome(rb)) high_rim++;
            if (rb == cherry_grove) cherry_rim++;

            const char *s_name = biome2str(profile->mc_enum, rb);
            if (s_name) add_unique_surrounding_biome(&spot, s_name);
        }

        float avg_rise = (sum_ry / 8.0f) - center_y;
        float max_relief = max_ry - center_y;
        int is_water_center = (b_surf == river || b_surf == frozen_river);

        /* Strict 3D caldera walls: at least 5 of 8 directions must rise 30+ blocks,
           average rim at least +32 blocks higher, max rim at least +50 blocks higher */
        if (rise30 >= 5 && avg_rise >= 32.0f && max_relief >= 50.0f)
        {
            snprintf(spot.category, sizeof(spot.category), "deep_chasm_lake");
            snprintf(spot.name_ar, sizeof(spot.name_ar),
                     is_water_center ? "بحيرة الفوهة الجبلية المحاطة بالقمم" : "فوهة الهبوط العميق والمجرى السفلي");
            snprintf(spot.name_en, sizeof(spot.name_en),
                     is_water_center ? "Enclosed Caldera Lake (Mountain Bowl)" : "Deep Sunken Crater Basin");

            int base_scenic = 85 + (rise30 >= 7 ? 5 : 2) + (int)(avg_rise / 12.0f) +
                              (cherry_rim >= 2 ? 3 : 0) + (high_rim >= 2 ? 2 : 0) + (is_water_center ? 2 : 0);
            spot.scenic_score = clamp_score(base_scenic, 87, 99);
            spot.building_score = clamp_score(84 + (max_relief >= 75.0f ? 6 : 2), 84, 94);

            spot.y = (int)roundf(center_y);
            if (is_water_center && spot.y < 63)
            {
                spot.y = 63;
            }
            spot.y = clamp_score(spot.y, 15, 75);

            snprintf(spot.tags[0], sizeof(spot.tags[0]), is_water_center ? "caldera_lake" : "deep_sinkhole");
            snprintf(spot.tags[1], sizeof(spot.tags[1]), "mountain_ring");
            snprintf(spot.tags[2], sizeof(spot.tags[2]), "enclosed_basin");
            if (cherry_rim >= 2)
            {
                snprintf(spot.tags[3], sizeof(spot.tags[3]), "cherry_rim");
                spot.tag_count = 4;
            }
            else
            {
                snprintf(spot.tags[3], sizeof(spot.tags[3]), "hardcore_build");
                spot.tag_count = 4;
            }

            snprintf(spot.description_ar, sizeof(spot.description_ar),
                     "حوض منخفض حقيقي عند Y=%d محاصر من %d جهات بجدران ترتفع حتى Y=%.0f (فارق عمودي %.0f بلوكاً)؛ %s.",
                     spot.y, rise30, max_ry, max_relief,
                     is_water_center ? "يضعك مباشرة على ماء البحيرة وسط طوق الجبال" : "قعر فوهة عميقة مثالي لتحديات البناء الصعب");
            snprintf(spot.description_en, sizeof(spot.description_en),
                     "Verified 3D sunken basin at Y=%d enclosed on %d/8 sides by walls rising up to Y=%.0f (%.0f-block relief).",
                     spot.y, rise30, max_ry, max_relief);

            const char *pb = biome2str(profile->mc_enum, b_surf);
            snprintf(spot.primary_biome, sizeof(spot.primary_biome), "%s", pb ? pb : "river");
            *out_spot = spot;
            return 1;
        }
    }

    /* 3. Mountain Crater (Meadow / Plains enclosed by high snowy/jagged peaks) */
    if ((check_all || category_matches_filter(filter_category, "mountain_crater")) &&
        (b_surf == meadow || b_surf == plains || b_surf == grove || b_surf == river) &&
        center_y <= 125.0f)
    {
        memset(&spot, 0, sizeof(spot));
        int high_peaks = 0;
        int rise25 = 0;
        float max_ry = -999.0f;

        for (int a = 0; a < 8; a++)
        {
            double rad = (double)a * 45.0 * M_PI / 180.0;
            int sx = x + (int)(200.0 * cos(rad));
            int sz = z + (int)(200.0 * sin(rad));
            float ry = 64.0f;
            int rb = sample_surface_height_and_biome(g, sx, sz, &ry);
            if (ry > max_ry) max_ry = ry;
            if (ry >= center_y + 25.0f) rise25++;
            if (is_high_peak_biome(rb)) high_peaks++;

            const char *s_name = biome2str(profile->mc_enum, rb);
            if (s_name) add_unique_surrounding_biome(&spot, s_name);
        }

        if (high_peaks >= 3 && rise25 >= 5 && max_ry >= 132.0f)
        {
            snprintf(spot.category, sizeof(spot.category), "mountain_crater");
            snprintf(spot.name_ar, sizeof(spot.name_ar), "فوهة جبلية محاطة بقمم");
            snprintf(spot.name_en, sizeof(spot.name_en), "Mountain Crater Ring");
            spot.scenic_score = clamp_score(89 + high_peaks + (max_ry >= 170.0f ? 3 : 0), 90, 99);
            spot.building_score = clamp_score(86 + (b_surf == plains || b_surf == meadow ? 6 : 2), 86, 95);
            spot.y = clamp_score((int)roundf(center_y), 63, 140);
            snprintf(spot.tags[0], sizeof(spot.tags[0]), "crater_ring");
            snprintf(spot.tags[1], sizeof(spot.tags[1]), "secluded_valley");
            snprintf(spot.tags[2], sizeof(spot.tags[2]), "natural_fortress");
            spot.tag_count = 3;
            snprintf(spot.description_ar, sizeof(spot.description_ar),
                     "وادٍ محمي عند Y=%d تحيط به قمم جبلية شاهقة تصل إلى Y=%.0f؛ حماية طبيعية وإطلالة بانورامية للقواعد الضخمة.",
                     spot.y, max_ry);
            snprintf(spot.description_en, sizeof(spot.description_en),
                     "Alpine valley (Y=%d) enclosed by towering peaks reaching Y=%.0f.",
                     spot.y, max_ry);

            const char *pb = biome2str(profile->mc_enum, b_surf);
            snprintf(spot.primary_biome, sizeof(spot.primary_biome), "%s", pb ? pb : "meadow");
            *out_spot = spot;
            return 1;
        }
    }

    /* 4. Epic Clifftop / Vista (True Sheer Vertical Drop >= 55 blocks) */
    if ((check_all || category_matches_filter(filter_category, "epic_clifftop")) &&
        !is_ocean_biome(b_surf) &&
        center_y >= 120.0f)
    {
        memset(&spot, 0, sizeof(spot));
        int steep_drops = 0;
        float min_ry = 999.0f;

        for (int a = 0; a < 8; a++)
        {
            double rad = (double)a * 45.0 * M_PI / 180.0;
            int sx = x + (int)(160.0 * cos(rad));
            int sz = z + (int)(160.0 * sin(rad));
            float ry = 64.0f;
            int rb = sample_surface_height_and_biome(g, sx, sz, &ry);
            if (ry < min_ry) min_ry = ry;
            if (ry <= center_y - 45.0f) steep_drops++;

            const char *s_name = biome2str(profile->mc_enum, rb);
            if (s_name) add_unique_surrounding_biome(&spot, s_name);
        }

        float drop = center_y - min_ry;
        if ((steep_drops >= 3 && drop >= 55.0f) || (center_y >= 165.0f && drop >= 50.0f))
        {
            snprintf(spot.category, sizeof(spot.category), "epic_clifftop");
            snprintf(spot.name_ar, sizeof(spot.name_ar), "جرف بانورامي شاهق");
            snprintf(spot.name_en, sizeof(spot.name_en), "Epic Clifftop Vista");
            spot.scenic_score = clamp_score(88 + (int)(drop / 15.0f), 90, 99);
            spot.building_score = 76;
            spot.y = clamp_score((int)roundf(center_y), 120, 260);
            snprintf(spot.tags[0], sizeof(spot.tags[0]), "extreme_drop");
            snprintf(spot.tags[1], sizeof(spot.tags[1]), "panoramic_peak");
            snprintf(spot.tags[2], sizeof(spot.tags[2]), "cliff_base");
            spot.tag_count = 3;
            snprintf(spot.description_ar, sizeof(spot.description_ar),
                     "حافة جبلية شاهقة عند ارتفاع Y=%d تنحدر فجأة بمقدار %.0f بلوكاً نحو الأسفل (Y=%.0f)؛ إطلالة ملحمية للقلاع المعلقة.",
                     spot.y, drop, min_ry);
            snprintf(spot.description_en, sizeof(spot.description_en),
                     "Sheer cliff vantage at Y=%d dropping %.0f blocks down to Y=%.0f.",
                     spot.y, drop, min_ry);

            const char *pb = biome2str(profile->mc_enum, b_surf);
            snprintf(spot.primary_biome, sizeof(spot.primary_biome), "%s", pb ? pb : "jagged_peaks");
            *out_spot = spot;
            return 1;
        }
    }

    /* 5. Prime Building Basin (Verified Flat Fertile Ground + Water Access) */
    if ((check_all || strcmp(filter_category, "prime_building_basin") == 0) &&
        is_building_biome(b_surf) &&
        center_y >= 63.0f && center_y <= 84.0f)
    {
        memset(&spot, 0, sizeof(spot));
        int build_count = 0;
        int water_access = 0;
        float max_diff = 0.0f;

        for (int a = 0; a < 8; a++)
        {
            double rad = (double)a * 45.0 * M_PI / 180.0;
            int sx = x + (int)(120.0 * cos(rad));
            int sz = z + (int)(120.0 * sin(rad));
            float ry = 64.0f;
            int rb = sample_surface_height_and_biome(g, sx, sz, &ry);

            float diff = fabsf(ry - center_y);
            if (diff > max_diff) max_diff = diff;
            if (is_building_biome(rb)) build_count++;
            if (rb == river || is_ocean_biome(rb) || rb == beach) water_access = 1;

            const char *s_name = biome2str(profile->mc_enum, rb);
            if (s_name) add_unique_surrounding_biome(&spot, s_name);
        }

        if (build_count >= 7 && water_access && max_diff <= 16.0f)
        {
            snprintf(spot.category, sizeof(spot.category), "prime_building_basin");
            snprintf(spot.name_ar, sizeof(spot.name_ar), "حوض بناء مستوٍ واسع");
            snprintf(spot.name_en, sizeof(spot.name_en), "Prime Building Basin");
            spot.scenic_score = clamp_score(78 + (max_diff <= 8.0f ? 6 : 2), 78, 86);
            spot.building_score = clamp_score(92 + (max_diff <= 8.0f ? 6 : 2), 92, 98);
            spot.y = clamp_score((int)roundf(center_y), 64, 84);
            snprintf(spot.tags[0], sizeof(spot.tags[0]), "flat_terrain");
            snprintf(spot.tags[1], sizeof(spot.tags[1]), "waterfront");
            snprintf(spot.tags[2], sizeof(spot.tags[2]), "fertile");
            spot.tag_count = 3;
            snprintf(spot.description_ar, sizeof(spot.description_ar),
                     "أرض مستوية فعلياً (تباين ارتفاع %.0f بلوكاً فقط) عند Y=%d وبجوار مجرى مائي وموارد؛ مثالية لتأسيس المدن والمزارع بلا حفر.",
                     max_diff, spot.y);
            snprintf(spot.description_en, sizeof(spot.description_en),
                     "Verified flat terrain (max elevation variance %.0f blocks) at Y=%d near water and wood.",
                     max_diff, spot.y);

            const char *pb = biome2str(profile->mc_enum, b_surf);
            snprintf(spot.primary_biome, sizeof(spot.primary_biome), "%s", pb ? pb : "plains");
            *out_spot = spot;
            return 1;
        }
    }

    /* 6. Isolated Survival Island */
    if ((check_all || strcmp(filter_category, "isolated_island") == 0) &&
        !is_ocean_biome(b_surf) &&
        center_y >= 63.0f)
    {
        memset(&spot, 0, sizeof(spot));
        int ocean_count = 0;
        for (int a = 0; a < 8; a++)
        {
            double rad = (double)a * 45.0 * M_PI / 180.0;
            int sx = x + (int)(250.0 * cos(rad));
            int sz = z + (int)(250.0 * sin(rad));
            float ry = 64.0f;
            int rb = sample_surface_height_and_biome(g, sx, sz, &ry);
            if (is_ocean_biome(rb)) ocean_count++;

            const char *s_name = biome2str(profile->mc_enum, rb);
            if (s_name) add_unique_surrounding_biome(&spot, s_name);
        }

        if (ocean_count >= 7)
        {
            snprintf(spot.category, sizeof(spot.category), "isolated_island");
            snprintf(spot.name_ar, sizeof(spot.name_ar), "جزيرة نجاة معزولة");
            snprintf(spot.name_en, sizeof(spot.name_en), "Isolated Survival Island");
            spot.scenic_score = 86 + (ocean_count == 8 ? 3 : 0);
            spot.building_score = 82;
            spot.y = clamp_score((int)roundf(center_y), 64, 110);
            snprintf(spot.tags[0], sizeof(spot.tags[0]), "isolated");
            snprintf(spot.tags[1], sizeof(spot.tags[1]), "ocean_sanctuary");
            snprintf(spot.tags[2], sizeof(spot.tags[2]), "island_survival");
            spot.tag_count = 3;
            snprintf(spot.description_ar, sizeof(spot.description_ar),
                     "جزيرة طبيعية معزولة عند Y=%d محاطة بالمحيط من %d/8 جهات؛ مثالية لتحديات البقاء وبناء المنارات.",
                     spot.y, ocean_count);
            snprintf(spot.description_en, sizeof(spot.description_en),
                     "Secluded survival island (Y=%d) encircled by ocean on %d/8 directions.",
                     spot.y, ocean_count);

            const char *pb = biome2str(profile->mc_enum, b_surf);
            snprintf(spot.primary_biome, sizeof(spot.primary_biome), "%s", pb ? pb : "island");
            *out_spot = spot;
            return 1;
        }
    }

    /* 7. Pale Garden (1.21.4+ / Winter Drop) */
    if ((check_all || strcmp(filter_category, "pale_garden") == 0) &&
        b_surf == pale_garden)
    {
        memset(&spot, 0, sizeof(spot));
        snprintf(spot.category, sizeof(spot.category), "pale_garden");
        snprintf(spot.name_ar, sizeof(spot.name_ar), "الحديقة الشاحبة الغامضة");
        snprintf(spot.name_en, sizeof(spot.name_en), "Eerie Pale Garden");
        spot.scenic_score = 91;
        spot.building_score = 80;
        spot.y = clamp_score((int)roundf(center_y), 64, 150);
        for (int a = 0; a < 8; a++)
        {
            double rad = (double)a * 45.0 * M_PI / 180.0;
            int sx = x + (int)(160.0 * cos(rad));
            int sz = z + (int)(160.0 * sin(rad));
            float ry = 64.0f;
            int rb = sample_surface_height_and_biome(g, sx, sz, &ry);
            const char *s_name = biome2str(profile->mc_enum, rb);
            if (s_name) add_unique_surrounding_biome(&spot, s_name);
        }
        snprintf(spot.tags[0], sizeof(spot.tags[0]), "pale_garden");
        snprintf(spot.tags[1], sizeof(spot.tags[1]), "creaking");
        snprintf(spot.tags[2], sizeof(spot.tags[2]), "atmospheric");
        spot.tag_count = 3;
        snprintf(spot.description_ar, sizeof(spot.description_ar),
                 "غابة الحديقة الشاحبة الغامضة عند Y=%d؛ مظهر بصري قوطي فريد لأصحاب القواعد الغامضة.",
                 spot.y);
        snprintf(spot.description_en, sizeof(spot.description_en),
                 "Mysterious Pale Garden biome at Y=%d with monochromatic gothic atmosphere.",
                 spot.y);
        snprintf(spot.primary_biome, sizeof(spot.primary_biome), "pale_garden");
        *out_spot = spot;
        return 1;
    }

    return 0;
}

static int gather_nearby_structures(
    Generator *g,
    uint64_t seed,
    const VersionProfile *profile,
    int struct_type,
    Pos center,
    int max_radius,
    Pos *out_arr,
    int max_out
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

    int count = 0;
    for (int rz = rz0; rz <= rz1 && count < max_out; rz++)
    {
        for (int rx = rx0; rx <= rx1 && count < max_out; rx++)
        {
            Pos p;
            if (getStructurePos(struct_type, profile->mc_enum, seed, rx, rz, &p))
            {
                if (distance_xy(p.x, p.z, center.x, center.z) <= (double)max_radius &&
                    isViableStructurePos(struct_type, g, p.x, p.z, 0))
                {
                    out_arr[count++] = p;
                }
            }
        }
    }
    return count;
}

int collect_landmarks_internal(
    uint64_t seed,
    const VersionProfile *profile,
    Pos spawn_pos,
    SeedLensLandmarksResult *out_landmarks
)
{
    if (!profile || !out_landmarks)
    {
        return 0;
    }

    memset(out_landmarks, 0, sizeof(*out_landmarks));

    Generator g;
    setupGenerator(&g, profile->mc_enum, 0);
    applySeed(&g, DIM_OVERWORLD, seed);

    /* Gather nearby Villages, Outposts, Mansions, and Ruined Portals once (<1ms) for spot strength synergy (info-only, no extra map pins). */
    Pos villages[MAX_CACHED_STRUCTURES];
    int village_count = gather_nearby_structures(&g, seed, profile, Village, (Pos){0, 0}, LANDMARKS_SCAN_RADIUS, villages, MAX_CACHED_STRUCTURES);

    Pos outposts[MAX_CACHED_STRUCTURES];
    int outpost_count = gather_nearby_structures(&g, seed, profile, Outpost, spawn_pos, 2400, outposts, MAX_CACHED_STRUCTURES);

    Pos portals[MAX_CACHED_STRUCTURES];
    int portal_count = gather_nearby_structures(&g, seed, profile, Ruined_Portal, (Pos){0, 0}, LANDMARKS_SCAN_RADIUS, portals, MAX_CACHED_STRUCTURES);

    Pos mansions[16];
    int mansion_count = gather_nearby_structures(&g, seed, profile, Mansion, spawn_pos, 1500, mansions, 16);

    static SeedLensLandmark candidates[MAX_CANDIDATE_LANDMARKS];
    int candidate_count = 0;

    /* Helper macro-like loop over priority points (spawn + villages) + 120m Cartesian grid */
    int extra_count = 1 + village_count;
    for (int idx = 0; idx < extra_count && candidate_count < MAX_CANDIDATE_LANDMARKS; idx++)
    {
        int x = (idx == 0) ? spawn_pos.x : villages[idx - 1].x;
        int z = (idx == 0) ? spawn_pos.z : villages[idx - 1].z;

        SeedLensLandmark spot;
        if (evaluate_landmark_point(&g, profile, x, z, NULL, &spot))
        {
            spot.x = x;
            spot.z = z;
            spot.distance_to_spawn = distance_xy(x, z, spawn_pos.x, spawn_pos.z);
            snprintf(spot.teleport_command, sizeof(spot.teleport_command), "/tp %d %d %d", spot.x, spot.y, spot.z);
            candidates[candidate_count++] = spot;
        }
    }

    for (int z = -LANDMARKS_SCAN_RADIUS; z <= LANDMARKS_SCAN_RADIUS && candidate_count < MAX_CANDIDATE_LANDMARKS; z += LANDMARKS_SCAN_STEP)
    {
        for (int x = -LANDMARKS_SCAN_RADIUS; x <= LANDMARKS_SCAN_RADIUS && candidate_count < MAX_CANDIDATE_LANDMARKS; x += LANDMARKS_SCAN_STEP)
        {
            if (x * x + z * z > LANDMARKS_SCAN_RADIUS * LANDMARKS_SCAN_RADIUS)
            {
                continue;
            }

            SeedLensLandmark spot;
            if (evaluate_landmark_point(&g, profile, x, z, NULL, &spot))
            {
                spot.x = x;
                spot.z = z;
                spot.distance_to_spawn = distance_xy(x, z, spawn_pos.x, spawn_pos.z);
                snprintf(spot.teleport_command, sizeof(spot.teleport_command), "/tp %d %d %d", spot.x, spot.y, spot.z);
                candidates[candidate_count++] = spot;
            }
        }
    }

    /* Enrich candidate scores with nearby Village / Ruined Portal / Outpost / Mansion synergy */
    for (int i = 0; i < candidate_count; i++)
    {
        SeedLensLandmark *sp = &candidates[i];
        int near_village = 0;
        double best_village_dist = 1e9;
        for (int v = 0; v < village_count; v++)
        {
            double vd = distance_xy(sp->x, sp->z, villages[v].x, villages[v].z);
            if (vd <= 260.0)
            {
                near_village++;
                if (vd < best_village_dist) best_village_dist = vd;
            }
        }

        double best_portal_dist = 1e9;
        for (int p = 0; p < portal_count; p++)
        {
            double pd = distance_xy(sp->x, sp->z, portals[p].x, portals[p].z);
            if (pd <= 240.0 && pd < best_portal_dist)
            {
                best_portal_dist = pd;
            }
        }

        int near_outpost = 0;
        for (int o = 0; o < outpost_count; o++)
        {
            if (distance_xy(sp->x, sp->z, outposts[o].x, outposts[o].z) <= 320.0)
            {
                near_outpost = 1;
                break;
            }
        }

        int near_mansion = (mansion_count > 0 && sp->distance_to_spawn <= 550.0);

        if (near_village > 0)
        {
            sp->scenic_score = clamp_score(sp->scenic_score + 3, 0, 99);
            sp->building_score = clamp_score(sp->building_score + 5, 0, 99);
            if (sp->tag_count < 4)
            {
                snprintf(sp->tags[sp->tag_count++], sizeof(sp->tags[0]), "crater_village");
            }
            char vbuf_ar[96], vbuf_en[64];
            snprintf(vbuf_ar, sizeof(vbuf_ar), " (قرية قريبة على بُعد %.0fم!)", best_village_dist);
            snprintf(vbuf_en, sizeof(vbuf_en), " (Village %.0fm away!)", best_village_dist);
            append_text_safely(sp->description_ar, sizeof(sp->description_ar), vbuf_ar);
            append_text_safely(sp->description_en, sizeof(sp->description_en), vbuf_en);
        }
        if (best_portal_dist <= 240.0)
        {
            sp->scenic_score = clamp_score(sp->scenic_score + 1, 0, 99);
            sp->building_score = clamp_score(sp->building_score + 2, 0, 99);
            if (sp->tag_count < 4)
            {
                snprintf(sp->tags[sp->tag_count++], sizeof(sp->tags[0]), "ruined_portal");
            }
            char pbuf_ar[96], pbuf_en[64];
            snprintf(pbuf_ar, sizeof(pbuf_ar), " (+ بوابة نذر محطمة على بُعد %.0fم)", best_portal_dist);
            snprintf(pbuf_en, sizeof(pbuf_en), " (+ Ruined Portal %.0fm away)", best_portal_dist);
            append_text_safely(sp->description_ar, sizeof(sp->description_ar), pbuf_ar);
            append_text_safely(sp->description_en, sizeof(sp->description_en), pbuf_en);
        }
        if (near_outpost && sp->tag_count < 4)
        {
            snprintf(sp->tags[sp->tag_count++], sizeof(sp->tags[0]), "pillager_outpost");
            sp->scenic_score = clamp_score(sp->scenic_score + 1, 0, 99);
        }
        if (near_mansion)
        {
            sp->scenic_score = clamp_score(sp->scenic_score + 2, 0, 99);
            if (sp->tag_count < 4)
            {
                snprintf(sp->tags[sp->tag_count++], sizeof(sp->tags[0]), "nearby_mansion");
            }
            append_text_safely(sp->description_ar, sizeof(sp->description_ar), " (وقريب من قصر الغابة Woodland Mansion!)");
            append_text_safely(sp->description_en, sizeof(sp->description_en), " (Near Woodland Mansion!)");
        }
    }

    out_landmarks->total_found = candidate_count;

    /* Sort candidates by combined score (favoring rare/creative relief & synergy and closer spawn distance) */
    for (int i = 0; i < candidate_count; i++)
    {
        for (int j = i + 1; j < candidate_count; j++)
        {
            double rare_i = (strcmp(candidates[i].category, "prime_building_basin") == 0 ||
                             strcmp(candidates[i].category, "cherry_grove") == 0) ? 0.0 : 10.0;
            double rare_j = (strcmp(candidates[j].category, "prime_building_basin") == 0 ||
                             strcmp(candidates[j].category, "cherry_grove") == 0) ? 0.0 : 10.0;
            double score_i = (double)(candidates[i].scenic_score + candidates[i].building_score) + rare_i -
                             (candidates[i].distance_to_spawn * 0.005);
            double score_j = (double)(candidates[j].scenic_score + candidates[j].building_score) + rare_j -
                             (candidates[j].distance_to_spawn * 0.005);

            if (score_j > score_i)
            {
                SeedLensLandmark tmp = candidates[i];
                candidates[i] = candidates[j];
                candidates[j] = tmp;
            }
        }
    }

    /* Deduplicate within 350m per category and cap at 6 spots per category */
    int final_count = 0;
    for (int i = 0; i < candidate_count && final_count < SEEDLENS_MAX_LANDMARKS; i++)
    {
        int duplicate = 0;
        int category_instances = 0;

        for (int j = 0; j < final_count; j++)
        {
            if (strcmp(candidates[i].category, out_landmarks->spots[j].category) == 0)
            {
                category_instances++;
                double d = distance_xy(candidates[i].x, candidates[i].z,
                                       out_landmarks->spots[j].x, out_landmarks->spots[j].z);
                if (d < 350.0)
                {
                    duplicate = 1;
                    break;
                }
            }
        }

        if (category_instances >= 6)
        {
            continue;
        }

        if (!duplicate)
        {
            out_landmarks->spots[final_count] = candidates[i];
            out_landmarks->spots[final_count].id = final_count + 1;
            final_count++;
        }
    }

    out_landmarks->spot_count = final_count;
    return final_count;
}
