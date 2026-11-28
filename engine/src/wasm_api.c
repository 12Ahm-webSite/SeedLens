#include "seedlens.h"
#include <errno.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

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

const char *wasm_analyze(const char *seed_str, const char *version_str)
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

    int ret = seedlens_analyze(seed, ver, res);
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

void wasm_free(char *ptr)
{
    if (ptr)
    {
        seedlens_free_json(ptr);
    }
}
