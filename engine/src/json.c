#include "internal.h"
#include <stdarg.h>

typedef struct {
    char *data;
    size_t size;
    size_t capacity;
} JsonBuffer;

static void jbuf_init(JsonBuffer *b)
{
    b->capacity = 4096;
    b->size = 0;
    b->data = (char *)malloc(b->capacity);
    if (b->data)
    {
        b->data[0] = '\0';
    }
}

static void jbuf_ensure(JsonBuffer *b, size_t extra)
{
    if (!b->data) return;
    if (b->size + extra + 1 > b->capacity)
    {
        size_t new_cap = b->capacity * 2;
        if (new_cap < b->size + extra + 1)
        {
            new_cap = b->size + extra + 4096;
        }
        char *new_data = (char *)realloc(b->data, new_cap);
        if (!new_data)
        {
            return;
        }
        b->data = new_data;
        b->capacity = new_cap;
    }
}

static void jbuf_append(JsonBuffer *b, const char *str)
{
    if (!str || !b->data) return;
    size_t len = strlen(str);
    jbuf_ensure(b, len);
    if (b->size + len + 1 <= b->capacity)
    {
        memcpy(b->data + b->size, str, len);
        b->size += len;
        b->data[b->size] = '\0';
    }
}

static void jbuf_printf(JsonBuffer *b, const char *fmt, ...)
{
    if (!b->data) return;
    char tmp[1024];
    va_list args;
    va_start(args, fmt);
    int written = vsnprintf(tmp, sizeof(tmp), fmt, args);
    va_end(args);

    if (written > 0)
    {
        jbuf_ensure(b, (size_t)written);
        if (b->size + (size_t)written + 1 <= b->capacity)
        {
            memcpy(b->data + b->size, tmp, (size_t)written);
            b->size += (size_t)written;
            b->data[b->size] = '\0';
        }
    }
}

static void jbuf_append_escaped(JsonBuffer *b, const char *str)
{
    if (!str || !b->data) return;
    for (const char *p = str; *p; p++)
    {
        switch (*p)
        {
            case '\"': jbuf_append(b, "\\\""); break;
            case '\\': jbuf_append(b, "\\\\"); break;
            case '\b': jbuf_append(b, "\\b"); break;
            case '\f': jbuf_append(b, "\\f"); break;
            case '\n': jbuf_append(b, "\\n"); break;
            case '\r': jbuf_append(b, "\\r"); break;
            case '\t': jbuf_append(b, "\\t"); break;
            default:
                if ((unsigned char)*p < 0x20)
                {
                    jbuf_printf(b, "\\u%04x", (unsigned char)*p);
                }
                else
                {
                    char c[2] = {*p, '\0'};
                    jbuf_append(b, c);
                }
                break;
        }
    }
}

char *seedlens_result_to_json(const SeedLensAnalysisResult *result)
{
    if (!result) return NULL;

    JsonBuffer b;
    jbuf_init(&b);
    if (!b.data) return NULL;

    jbuf_append(&b, "{\n");
    jbuf_printf(&b, "  \"schema_version\": %d,\n", (result->schema_version > 0) ? result->schema_version : 1);
    jbuf_printf(&b, "  \"seed\": %lld,\n", (long long)result->seed);
    jbuf_printf(&b, "  \"seed_string\": \"%lld\",\n", (long long)result->seed);
    jbuf_printf(&b, "  \"minecraft_version\": \"%s\",\n", result->minecraft_version);

    /* World Spawn */
    jbuf_append(&b, "  \"world_spawn\": {\n");
    jbuf_printf(&b, "    \"x\": %d,\n", result->world_spawn.x);
    jbuf_printf(&b, "    \"z\": %d\n", result->world_spawn.z);
    jbuf_append(&b, "  },\n");

    /* Search bounds */
    jbuf_append(&b, "  \"search\": {\n");
    jbuf_printf(&b, "    \"min_x\": %d,\n", result->search.min_x);
    jbuf_printf(&b, "    \"max_x\": %d,\n", result->search.max_x);
    jbuf_printf(&b, "    \"min_z\": %d,\n", result->search.min_z);
    jbuf_printf(&b, "    \"max_z\": %d,\n", result->search.max_z);
    jbuf_printf(&b, "    \"boundary_margin\": %d,\n", result->search.boundary_margin);
    jbuf_append(&b, "    \"bounded\": true,\n");
    jbuf_append(&b, "    \"exhaustive\": false\n");
    jbuf_append(&b, "  },\n");

    /* Summary */
    jbuf_append(&b, "  \"summary\": {\n");
    jbuf_printf(&b, "    \"total_candidates\": %d,\n", result->summary.total_candidates);
    jbuf_printf(&b, "    \"total_clusters\": %d,\n", result->summary.total_clusters);
    jbuf_printf(&b, "    \"useful_clusters\": %d,\n", result->summary.useful_clusters);
    jbuf_printf(&b, "    \"clusters_truncated\": %s\n", result->summary.clusters_truncated ? "true" : "false");
    jbuf_append(&b, "  },\n");

    /* Clusters */
    jbuf_append(&b, "  \"clusters\": [\n");

    for (int i = 0; i < result->cluster_count; i++)
    {
        const SeedLensClusterResult *cr = &result->clusters[i];

        jbuf_append(&b, "    {\n");
        jbuf_printf(&b, "      \"id\": %d,\n", cr->id);
        jbuf_printf(&b, "      \"primary_category\": \"%s\",\n", cr->category_info.primary_category);

        /* Categories array */
        jbuf_append(&b, "      \"categories\": [\n");
        for (int c = 0; c < cr->category_info.category_count; c++)
        {
            jbuf_printf(&b, "        \"%s\"%s\n",
                cr->category_info.categories[c],
                (c + 1 < cr->category_info.category_count) ? "," : "");
        }
        jbuf_append(&b, "      ],\n");

        /* Center */
        jbuf_append(&b, "      \"center\": {\n");
        jbuf_printf(&b, "        \"x\": %.1f,\n", cr->metrics.center_x);
        jbuf_printf(&b, "        \"z\": %.1f\n", cr->metrics.center_z);
        jbuf_append(&b, "      },\n");

        /* Cluster metrics */
        jbuf_append(&b, "      \"cluster\": {\n");
        jbuf_printf(&b, "        \"count\": %d,\n", cr->metrics.count);
        jbuf_printf(&b, "        \"type_count\": %d,\n", cr->metrics.type_count);
        jbuf_printf(&b, "        \"diameter\": %.1f,\n", cr->metrics.diameter);
        jbuf_printf(&b, "        \"closest_pair\": %.1f,\n", cr->metrics.closest_pair);
        jbuf_printf(&b, "        \"nearest_spawn\": %.1f,\n", cr->metrics.nearest_spawn);
        jbuf_printf(&b, "        \"nearest_origin\": %.1f,\n", cr->metrics.nearest_origin);
        jbuf_printf(&b, "        \"density\": %.8f\n", cr->metrics.density);
        jbuf_append(&b, "      },\n");

        /* Structures Summary (Inventory) */
        jbuf_append(&b, "      \"structures_summary\": [\n");
        for (int inv = 0; inv < cr->inventory_type_count; inv++)
        {
            jbuf_append(&b, "        {\n");
            jbuf_printf(&b, "          \"type\": \"%s\",\n", cr->inventory[inv].type_name);
            jbuf_printf(&b, "          \"count\": %d\n", cr->inventory[inv].count);
            jbuf_printf(&b, "        }%s\n", (inv + 1 < cr->inventory_type_count) ? "," : "");
        }
        jbuf_append(&b, "      ],\n");

        /* Detailed structures */
        jbuf_append(&b, "      \"structures\": [\n");
        for (int s = 0; s < cr->structure_count; s++)
        {
            const SeedLensStructure *st = &cr->structures[s];
            jbuf_append(&b, "        {\n");
            jbuf_printf(&b, "          \"type\": \"%s\",\n", st->name);
            jbuf_printf(&b, "          \"x\": %d,\n", st->x);
            jbuf_printf(&b, "          \"z\": %d,\n", st->z);
            jbuf_printf(&b, "          \"distance_to_spawn\": %.1f,\n", st->distance_to_spawn);
            jbuf_printf(&b, "          \"distance_to_origin\": %.1f,\n", st->distance_to_origin);
            jbuf_printf(&b, "          \"viability_status\": \"%s\"\n", st->viability_status ? st->viability_status : "biome_viable");
            jbuf_printf(&b, "        }%s\n", (s + 1 < cr->structure_count) ? "," : "");
        }
        jbuf_append(&b, "      ],\n");

        /* Explanation */
        jbuf_append(&b, "      \"explanation\": \"");
        jbuf_append_escaped(&b, cr->explanation);
        jbuf_append(&b, "\"\n");

        jbuf_printf(&b, "    }%s\n", (i + 1 < result->cluster_count) ? "," : "");
    }

    jbuf_append(&b, "  ],\n");

    /* Discovered structures outside Useful v3.1 scoring */
    jbuf_append(&b, "  \"discovery\": {\n");
    jbuf_printf(&b, "    \"total_discovered\": %d,\n", result->discovery_summary.total_discovered);
    jbuf_printf(&b, "    \"truncated\": %s,\n", result->discovery_summary.truncated ? "true" : "false");
    jbuf_append(&b, "    \"by_type\": {\n");
    jbuf_printf(&b, "      \"Pillager Outpost\": %d,\n", result->discovery_summary.outpost_count);
    jbuf_printf(&b, "      \"Ocean Monument\": %d,\n", result->discovery_summary.monument_count);
    jbuf_printf(&b, "      \"Woodland Mansion\": %d,\n", result->discovery_summary.mansion_count);
    jbuf_printf(&b, "      \"Trail Ruins\": %d,\n", result->discovery_summary.trail_ruins_count);
    if (result->discovery_summary.abandoned_camp_count > 0 ||
        strcmp(result->minecraft_version, "26.3") == 0 ||
        strcmp(result->minecraft_version, "26.4") == 0)
    {
        jbuf_printf(&b, "      \"Trial Chambers\": %d,\n", result->discovery_summary.trial_chambers_count);
        jbuf_printf(&b, "      \"Abandoned Camp\": %d\n", result->discovery_summary.abandoned_camp_count);
    }
    else
    {
        jbuf_printf(&b, "      \"Trial Chambers\": %d\n", result->discovery_summary.trial_chambers_count);
    }
    jbuf_append(&b, "    },\n");
    jbuf_append(&b, "    \"structures\": [\n");

    for (int i = 0; i < result->discovered_count; i++)
    {
        const SeedLensDiscoveredStructure *ds = &result->discovered_structures[i];
        jbuf_append(&b, "      {\n");
        jbuf_printf(&b, "        \"type\": \"%s\",\n", ds->name);
        jbuf_printf(&b, "        \"x\": %d,\n", ds->x);
        jbuf_printf(&b, "        \"z\": %d,\n", ds->z);
        jbuf_printf(&b, "        \"distance_to_spawn\": %.1f,\n", ds->distance_to_spawn);
        jbuf_printf(&b, "        \"distance_to_origin\": %.1f,\n", ds->distance_to_origin);
        jbuf_printf(&b, "        \"viability_status\": \"%s\"\n", ds->viability_status ? ds->viability_status : "biome_viable");
        jbuf_printf(&b, "      }%s\n", (i + 1 < result->discovered_count) ? "," : "");
    }

    jbuf_append(&b, "    ]\n");
    jbuf_append(&b, "  },\n");

    /* Landmarks: Scenic views, building basins, and aesthetic biomes */
    jbuf_append(&b, "  \"landmarks\": {\n");
    jbuf_printf(&b, "    \"total_found\": %d,\n", result->landmarks.total_found);
    jbuf_printf(&b, "    \"spot_count\": %d,\n", result->landmarks.spot_count);
    jbuf_append(&b, "    \"spots\": [\n");

    for (int i = 0; i < result->landmarks.spot_count; i++)
    {
        const SeedLensLandmark *lm = &result->landmarks.spots[i];
        jbuf_append(&b, "      {\n");
        jbuf_printf(&b, "        \"id\": %d,\n", lm->id);
        jbuf_printf(&b, "        \"category\": \"%s\",\n", lm->category);
        jbuf_append(&b, "        \"name_ar\": \"");
        jbuf_append_escaped(&b, lm->name_ar);
        jbuf_append(&b, "\",\n");
        jbuf_append(&b, "        \"name_en\": \"");
        jbuf_append_escaped(&b, lm->name_en);
        jbuf_append(&b, "\",\n");
        jbuf_printf(&b, "        \"x\": %d,\n", lm->x);
        jbuf_printf(&b, "        \"y\": %d,\n", lm->y);
        jbuf_printf(&b, "        \"z\": %d,\n", lm->z);
        jbuf_printf(&b, "        \"distance_to_spawn\": %.1f,\n", lm->distance_to_spawn);
        jbuf_printf(&b, "        \"primary_biome\": \"%s\",\n", lm->primary_biome);

        /* Surrounding biomes */
        jbuf_append(&b, "        \"surrounding_biomes\": [");
        for (int sb = 0; sb < lm->surrounding_biome_count; sb++)
        {
            jbuf_printf(&b, "\"%s\"%s", lm->surrounding_biomes[sb], (sb + 1 < lm->surrounding_biome_count) ? ", " : "");
        }
        jbuf_append(&b, "],\n");

        jbuf_printf(&b, "        \"scenic_score\": %d,\n", lm->scenic_score);
        jbuf_printf(&b, "        \"building_score\": %d,\n", lm->building_score);

        /* Tags */
        jbuf_append(&b, "        \"tags\": [");
        for (int tg = 0; tg < lm->tag_count; tg++)
        {
            jbuf_printf(&b, "\"%s\"%s", lm->tags[tg], (tg + 1 < lm->tag_count) ? ", " : "");
        }
        jbuf_append(&b, "],\n");

        jbuf_printf(&b, "        \"teleport_command\": \"%s\",\n", lm->teleport_command);
        jbuf_append(&b, "        \"description_ar\": \"");
        jbuf_append_escaped(&b, lm->description_ar);
        jbuf_append(&b, "\",\n");
        jbuf_append(&b, "        \"description_en\": \"");
        jbuf_append_escaped(&b, lm->description_en);
        jbuf_append(&b, "\"\n");

        jbuf_printf(&b, "      }%s\n", (i + 1 < result->landmarks.spot_count) ? "," : "");
    }

    jbuf_append(&b, "    ]\n");
    jbuf_append(&b, "  },\n");

    /* Worldgen Anomalies: Glitched and rare world generation phenomena (v4.5) */
    jbuf_append(&b, "  \"anomalies\": {\n");
    jbuf_printf(&b, "    \"total_found\": %d,\n", result->anomalies.total_found);
    jbuf_printf(&b, "    \"anomaly_count\": %d,\n", result->anomalies.anomaly_count);
    jbuf_printf(&b, "    \"verified_glitch_count\": %d,\n", result->anomalies.verified_glitch_count);
    jbuf_printf(&b, "    \"anomaly_tier_count\": %d,\n", result->anomalies.anomaly_tier_count);
    jbuf_printf(&b, "    \"rare_generation_count\": %d,\n", result->anomalies.rare_generation_count);
    jbuf_printf(&b, "    \"unclassified_count\": %d,\n", result->anomalies.unclassified_count);
    jbuf_append(&b, "    \"items\": [\n");

    for (int i = 0; i < result->anomalies.anomaly_count; i++)
    {
        const SeedLensAnomaly *an = &result->anomalies.items[i];
        jbuf_append(&b, "      {\n");
        jbuf_printf(&b, "        \"id\": %d,\n", an->id);
        jbuf_printf(&b, "        \"discovery_uuid\": \"%s\",\n", an->discovery_uuid);
        jbuf_printf(&b, "        \"tier\": %d,\n", an->tier);
        jbuf_printf(&b, "        \"tier_name\": \"%s\",\n", an->tier_name);
        jbuf_printf(&b, "        \"category\": \"%s\",\n", an->category);
        jbuf_printf(&b, "        \"subcategory\": \"%s\",\n", an->subcategory);
        jbuf_printf(&b, "        \"severity\": \"%s\",\n", an->severity);
        jbuf_append(&b, "        \"name_ar\": \"");
        jbuf_append_escaped(&b, an->name_ar);
        jbuf_append(&b, "\",\n");
        jbuf_append(&b, "        \"name_en\": \"");
        jbuf_append_escaped(&b, an->name_en);
        jbuf_append(&b, "\",\n");
        jbuf_printf(&b, "        \"x\": %d,\n", an->x);
        jbuf_printf(&b, "        \"y\": %d,\n", an->y);
        jbuf_printf(&b, "        \"z\": %d,\n", an->z);
        jbuf_printf(&b, "        \"distance_to_spawn\": %.1f,\n", an->distance_to_spawn);
        jbuf_printf(&b, "        \"dimension\": \"%s\",\n", an->dimension);
        jbuf_printf(&b, "        \"edition_support\": \"%s\",\n", an->edition_support);
        jbuf_printf(&b, "        \"tested_version\": \"%s\",\n", an->tested_version);
        jbuf_printf(&b, "        \"axis\": \"%s\",\n", an->axis);
        jbuf_printf(&b, "        \"component\": %d,\n", an->component);
        jbuf_printf(&b, "        \"component_name\": \"%s\",\n", an->component_name);
        jbuf_printf(&b, "        \"validation_status\": %d,\n", an->validation_status);
        jbuf_printf(&b, "        \"validation_status_name\": \"%s\",\n", an->validation_status_name);
        jbuf_printf(&b, "        \"is_unclassified\": %s,\n", an->is_unclassified ? "true" : "false");
        jbuf_printf(&b, "        \"outlier_metric\": \"%s\",\n", an->outlier_metric);
        jbuf_printf(&b, "        \"confidence_score\": %d,\n", an->confidence_score);
        jbuf_printf(&b, "        \"rarity_estimate\": %.6f,\n", an->rarity_estimate);
        jbuf_append(&b, "        \"technical_evidence\": \"");
        jbuf_append_escaped(&b, an->technical_evidence);
        jbuf_append(&b, "\",\n");
        jbuf_printf(&b, "        \"teleport_command\": \"%s\",\n", an->teleport_command);

        /* Tags */
        jbuf_append(&b, "        \"tags\": [");
        for (int tg = 0; tg < an->tag_count; tg++)
        {
            jbuf_printf(&b, "\"%s\"%s", an->tags[tg], (tg + 1 < an->tag_count) ? ", " : "");
        }
        jbuf_append(&b, "],\n");

        jbuf_append(&b, "        \"description_ar\": \"");
        jbuf_append_escaped(&b, an->description_ar);
        jbuf_append(&b, "\",\n");
        jbuf_append(&b, "        \"description_en\": \"");
        jbuf_append_escaped(&b, an->description_en);
        jbuf_append(&b, "\"\n");

        jbuf_printf(&b, "      }%s\n", (i + 1 < result->anomalies.anomaly_count) ? "," : "");
    }

    jbuf_append(&b, "    ]\n");
    jbuf_append(&b, "  },\n");

    /* Interactive Nether Matrix (Fortress & Bastion Remnant + 1:8 Portal Link) */
    jbuf_append(&b, "  \"nether\": {\n");
    jbuf_printf(&b, "    \"total_found\": %d,\n", result->nether.total_found);
    jbuf_printf(&b, "    \"fortress_count\": %d,\n", result->nether.fortress_count);
    jbuf_printf(&b, "    \"bastion_count\": %d,\n", result->nether.bastion_count);
    jbuf_printf(&b, "    \"search_radius_nether\": %d,\n", result->nether.search_radius_nether);
    jbuf_append(&b, "    \"structures\": [\n");
    for (int i = 0; i < result->nether.total_found; i++)
    {
        jbuf_append(&b, "      {\n");
        jbuf_printf(&b, "        \"type\": \"%s\",\n", result->nether.structures[i].name);
        jbuf_printf(&b, "        \"x\": %d,\n", result->nether.structures[i].x);
        jbuf_printf(&b, "        \"z\": %d,\n", result->nether.structures[i].z);
        jbuf_printf(&b, "        \"overworld_x\": %d,\n", result->nether.structures[i].overworld_x);
        jbuf_printf(&b, "        \"overworld_z\": %d,\n", result->nether.structures[i].overworld_z);
        jbuf_printf(&b, "        \"distance_to_origin\": %.1f,\n", result->nether.structures[i].distance_to_origin);
        jbuf_printf(&b, "        \"distance_to_spawn_portal\": %.1f\n", result->nether.structures[i].distance_to_spawn_portal);
        jbuf_printf(&b, "      }%s\n", (i + 1 < result->nether.total_found) ? "," : "");
    }
    jbuf_append(&b, "    ]\n");
    jbuf_append(&b, "  },\n");

    /* Strongholds (End Portal Fortresses + 12-Eye Portal Room reconstruction) */
    jbuf_append(&b, "  \"strongholds\": {\n");
    jbuf_printf(&b, "    \"total_found\": %d,\n", result->strongholds.total_found);
    jbuf_printf(&b, "    \"scan_limit\": %d,\n", result->strongholds.scan_limit);
    jbuf_printf(&b, "    \"activated_count\": %d,\n", result->strongholds.activated_count);
    jbuf_printf(&b, "    \"max_eye_count\": %d,\n", result->strongholds.max_eye_count);
    jbuf_printf(&b, "    \"split_anomaly_count\": %d,\n", result->strongholds.split_anomaly_count);
    jbuf_append(&b, "    \"structures\": [\n");
    for (int i = 0; i < result->strongholds.total_found; i++)
    {
        const __typeof__(result->strongholds.structures[0]) *sh = &result->strongholds.structures[i];
        const PortalRoomInfo *pr = &sh->portal;
        static const char *const FACING_NAMES[4] = { "north", "east", "south", "west" };
        const char *facing_str = (pr->facing >= 0 && pr->facing < 4) ? FACING_NAMES[pr->facing] : "north";

        jbuf_append(&b, "      {\n");
        jbuf_printf(&b, "        \"ring\": %d,\n", sh->ring);
        jbuf_printf(&b, "        \"x\": %d,\n", sh->x);
        jbuf_printf(&b, "        \"z\": %d,\n", sh->z);
        jbuf_printf(&b, "        \"distance_to_origin\": %.1f,\n", sh->distance_to_origin);
        jbuf_printf(&b, "        \"distance_to_spawn\": %.1f,\n", sh->distance_to_spawn);
        jbuf_append(&b, "        \"portal\": {\n");
        jbuf_printf(&b, "          \"found\": %s,\n", pr->found ? "true" : "false");
        jbuf_printf(&b, "          \"piece_count\": %d,\n", pr->piece_count);
        jbuf_printf(&b, "          \"facing\": \"%s\",\n", facing_str);
        jbuf_printf(&b, "          \"portal_x\": %d,\n", pr->portal_x);
        jbuf_printf(&b, "          \"portal_y\": %d,\n", pr->portal_y);
        jbuf_printf(&b, "          \"portal_z\": %d,\n", pr->portal_z);
        jbuf_printf(&b, "          \"room_bounds\": [%d, %d, %d, %d, %d, %d],\n",
                    pr->room_min_x, pr->room_min_y, pr->room_min_z,
                    pr->room_max_x, pr->room_max_y, pr->room_max_z);
        jbuf_printf(&b, "          \"frame_bounds\": [%d, %d, %d, %d],\n",
                    pr->frame_min_x, pr->frame_min_z, pr->frame_max_x, pr->frame_max_z);
        jbuf_printf(&b, "          \"eye_count\": %d,\n", pr->eye_count);
        jbuf_printf(&b, "          \"eye_mask\": %u,\n", (unsigned)pr->eye_mask);
        jbuf_append(&b, "          \"frames\": [");
        for (int f = 0; f < PORTAL_EYE_COUNT; f++)
        {
            jbuf_printf(&b, "%s%s", ((pr->eye_mask >> f) & 1u) ? "true" : "false",
                        (f + 1 < PORTAL_EYE_COUNT) ? ", " : "");
        }
        jbuf_append(&b, "],\n");
        jbuf_append(&b, "          \"frame_coords\": [");
        for (int f = 0; f < PORTAL_EYE_COUNT; f++)
        {
            jbuf_printf(&b, "[%d, %d]%s", pr->frame_x[f], pr->frame_z[f],
                        (f + 1 < PORTAL_EYE_COUNT) ? ", " : "");
        }
        jbuf_append(&b, "],\n");
        jbuf_printf(&b, "          \"chunk_span\": %d,\n", pr->chunk_span);
        jbuf_printf(&b, "          \"room_chunk_span\": %d,\n", pr->room_chunk_span);
        jbuf_printf(&b, "          \"is_activated\": %s,\n", pr->is_activated ? "true" : "false");
        jbuf_printf(&b, "          \"is_split_anomaly\": %s,\n", pr->is_split_anomaly ? "true" : "false");
        jbuf_printf(&b, "          \"status\": \"%s\",\n", portal_status_name(pr->status));
        jbuf_append(&b, "          \"chunks\": [");
        for (int c = 0; c < pr->chunk_count; c++)
        {
            jbuf_printf(&b, "{\"cx\": %d, \"cz\": %d, \"eye_count\": %d, \"eye_mask\": %u, \"all_rolled\": %s}%s",
                        pr->chunk_x[c], pr->chunk_z[c], pr->chunk_eye_count[c],
                        (unsigned)pr->chunk_eye_mask[c], pr->chunk_all_rolled[c] ? "true" : "false",
                        (c + 1 < pr->chunk_count) ? ", " : "");
        }
        jbuf_append(&b, "],\n");
        jbuf_printf(&b, "          \"teleport_command\": \"/tp %d %d %d\"\n",
                    pr->portal_x, pr->portal_y, pr->portal_z);
        jbuf_append(&b, "        },\n");
        jbuf_append(&b, "        \"access\": {\n");
        jbuf_printf(&b, "          \"staircase_to_portal_distance\": %.1f,\n", sh->staircase_to_portal_distance);
        jbuf_printf(&b, "          \"surface_y\": %d,\n", sh->surface_y);
        jbuf_printf(&b, "          \"dig_depth\": %d,\n", sh->dig_depth);
        jbuf_printf(&b, "          \"is_ocean_surface\": %s,\n", sh->is_ocean_surface ? "true" : "false");
        jbuf_printf(&b, "          \"nearby_trial_chambers\": %s,\n", sh->nearby_trial_chambers ? "true" : "false");
        jbuf_printf(&b, "          \"nearby_ancient_city\": %s\n", sh->nearby_ancient_city ? "true" : "false");
        jbuf_append(&b, "        }\n");
        jbuf_printf(&b, "      }%s\n", (i + 1 < result->strongholds.total_found) ? "," : "");
    }
    jbuf_append(&b, "    ]\n");
    jbuf_append(&b, "  }\n");
    jbuf_append(&b, "}\n");

    return b.data;
}

void seedlens_free_json(char *json_str)
{
    if (json_str)
    {
        free(json_str);
    }
}
