#!/usr/bin/env python3
"""
SeedLens Priority P1 — Clustering Geometry & Search Boundary Unit/Regression Suite
Tests:
  1. Direct C unit tests for same_cluster() across all geometric relationships:
     - Overlapping (>= 0.60)
     - Adjacent (single shared vertex, distant centers)
     - Close but non-overlapping / disjoint (< 250m centers, intersection == 0)
     - Nested (100% subset)
     - Distant (no overlap, far centers)
     - Exact threshold boundary cases (overlap == 0.60, distance 249 vs 251, intersection 1 vs 2)
  2. Direct C boundary clustering tests via detect_clusters_internal():
     - Strictly inside [-5000, 5000]
     - Exact on boundary (x = +-5000)
     - Just outside boundary (5001..5500 partnering into <=5000 center)
     - Near corners (+-5000, +-5000)
     - Centroids outside +-5000 rejected cleanly
  3. End-to-end CLI boundary & cross-version checks across all 6 canonical Minecraft versions.
"""

import json
import os
import subprocess
import tempfile

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))
CUBIOMES_DIR = os.environ.get('CUBIOMES_DIR', '/home/pc/Downloads/cubiomes')

C_HARNESS = r"""
#include <stdio.h>
#include <assert.h>
#include <string.h>
#include <math.h>
#include "cluster.c"

static StructureRecord make_rec(int type, const char *name, int x, int z) {
    StructureRecord r;
    memset(&r, 0, sizeof(r));
    r.type = type;
    r.name = name;
    r.x = x;
    r.z = z;
    r.distance = sqrt((double)x * x + (double)z * z);
    r.distance_to_spawn = r.distance;
    r.viability_status = "biome_viable";
    return r;
}

static Cluster make_cluster_spec(double cx, double cz, const int *idxs, int cnt) {
    Cluster c;
    memset(&c, 0, sizeof(c));
    c.center_x = cx;
    c.center_z = cz;
    c.count = cnt;
    c.type_count = 2;
    for (int i = 0; i < cnt; i++) c.indices[i] = idxs[i];
    return c;
}

int main(void) {
    /* 1. Overlapping clusters (>= 60% of smaller cluster shared) -> MUST merge */
    int a1[] = {0, 1, 2, 3};
    int b1[] = {1, 2, 3, 4};
    Cluster ca1 = make_cluster_spec(0, 0, a1, 4);
    Cluster cb1 = make_cluster_spec(300, 0, b1, 4);
    assert(same_cluster(&ca1, &cb1) == 1);

    /* 2. Adjacent clusters (share 1 boundary node, centers >= 250m apart) -> MUST NOT merge */
    int a2[] = {0, 1, 2};
    int b2[] = {2, 3, 4};
    Cluster ca2 = make_cluster_spec(0, 0, a2, 3);
    Cluster cb2 = make_cluster_spec(320, 0, b2, 3);
    assert(same_cluster(&ca2, &cb2) == 0);

    /* 3. Close but DISJOINT non-overlapping clusters (center dist 50m < 250m, intersection == 0) -> MUST NOT merge */
    int a3[] = {0, 1, 2};
    int b3[] = {3, 4, 5};
    Cluster ca3 = make_cluster_spec(100, 100, a3, 3);
    Cluster cb3 = make_cluster_spec(150, 100, b3, 3);
    assert(same_cluster(&ca3, &cb3) == 0);

    /* 4. Nested clusters (smaller cluster 100% contained in larger) -> MUST merge */
    int a4[] = {0, 1, 2};
    int b4[] = {0, 1, 2, 3, 4, 5};
    Cluster ca4 = make_cluster_spec(0, 0, a4, 3);
    Cluster cb4 = make_cluster_spec(400, 0, b4, 6);
    assert(same_cluster(&ca4, &cb4) == 1);

    /* 5. Distant disjoint clusters -> MUST NOT merge */
    Cluster ca5 = make_cluster_spec(-2000, 0, a3, 3);
    Cluster cb5 = make_cluster_spec(2000, 0, b3, 3);
    assert(same_cluster(&ca5, &cb5) == 0);

    /* 6. Boundary conditions */
    /* 6a: exact 3/5 = 0.60 overlap even with distant centers -> merge */
    int a6[] = {0, 1, 2, 3, 4};
    int b6[] = {2, 3, 4, 5, 6};
    Cluster ca6 = make_cluster_spec(0, 0, a6, 5);
    Cluster cb6 = make_cluster_spec(350, 0, b6, 5);
    assert(same_cluster(&ca6, &cb6) == 1);

    /* 6b: 2/5 = 0.40 overlap with intersection == 2 and dist 249.0 < 250.0 -> merge */
    int b6b[] = {3, 4, 5, 6, 7};
    Cluster cb6b = make_cluster_spec(249, 0, b6b, 5);
    assert(same_cluster(&ca6, &cb6b) == 1);

    /* 6c: 2/5 = 0.40 overlap with intersection == 2 and dist 251.0 >= 250.0 -> no merge */
    Cluster cb6c = make_cluster_spec(251, 0, b6b, 5);
    assert(same_cluster(&ca6, &cb6c) == 0);

    /* 6d: 1 shared node only even when close -> no merge */
    Cluster cb2_close = make_cluster_spec(100, 0, b2, 3);
    assert(same_cluster(&ca2, &cb2_close) == 0);

    /* 7. Full detect_clusters_internal boundary preservation tests */
    StructureRecord recs[15];
    int idx = 0;
    /* 7a: Inside search box */
    recs[idx++] = make_rec(Village, "Village", 1000, 1000);
    recs[idx++] = make_rec(Ancient_City, "Ancient City", 1120, 1050);
    recs[idx++] = make_rec(Shipwreck, "Shipwreck", 1080, 1180);

    /* 7b: Exact boundary x = 5000 + partners inside */
    recs[idx++] = make_rec(Village, "Village", 5000, 0);
    recs[idx++] = make_rec(Ancient_City, "Ancient City", 4900, 80);
    recs[idx++] = make_rec(Shipwreck, "Shipwreck", 4960, -60);

    /* 7c: Boundary straddling cluster (partner at x = -5120 in margin +500, center inside >= -5000) */
    recs[idx++] = make_rec(Village, "Village", -4940, -1000);
    recs[idx++] = make_rec(Ancient_City, "Ancient City", -5120, -1020);
    recs[idx++] = make_rec(Shipwreck, "Shipwreck", -4930, -960);

    /* 7d: Corner straddling cluster near (+5000, +5000) */
    recs[idx++] = make_rec(Village, "Village", 4940, 4950);
    recs[idx++] = make_rec(Ancient_City, "Ancient City", 5050, 4960);
    recs[idx++] = make_rec(Shipwreck, "Shipwreck", 4970, 5040);

    /* 7e: Cluster wholly outside > 5000 (center at x = 5150) -> MUST be excluded */
    recs[idx++] = make_rec(Village, "Village", 5140, -2500);
    recs[idx++] = make_rec(Ancient_City, "Ancient City", 5180, -2520);
    recs[idx++] = make_rec(Shipwreck, "Shipwreck", 5130, -2480);

    Cluster detected[64];
    int cand_total = 0;
    int final_cnt = detect_clusters_internal(recs, idx, detected, 64, &cand_total);

    int found_inside = 0, found_exact_edge = 0, found_margin = 0, found_corner = 0, found_outside = 0;
    for (int i = 0; i < final_cnt; i++) {
        double cx = detected[i].center_x;
        double cz = detected[i].center_z;
        if (fabs(cx - 1066.6) < 20.0 && fabs(cz - 1076.6) < 20.0) found_inside = 1;
        if (fabs(cx - 4953.3) < 20.0 && fabs(cz - 6.6) < 20.0) found_exact_edge = 1;
        if (fabs(cx + 4996.6) < 20.0 && fabs(cz + 993.3) < 20.0) found_margin = 1;
        if (fabs(cx - 4986.6) < 20.0 && fabs(cz - 4983.3) < 20.0) found_corner = 1;
        if (cx > 5000.0 || cx < -5000.0 || cz > 5000.0 || cz < -5000.0) found_outside = 1;
    }

    assert(found_inside == 1);
    assert(found_exact_edge == 1);
    assert(found_margin == 1);
    assert(found_corner == 1);
    assert(found_outside == 0);

    printf("C_GEOMETRY_AND_BOUNDARY_HARNESS_OK (final_cnt=%d)\n", final_cnt);
    return 0;
}
"""


def main():
    print("=== Running SeedLens P1 Geometry & Boundary Suite ===")

    with tempfile.TemporaryDirectory(prefix='seedlens_geom_') as tmp:
        c_file = os.path.join(tmp, 'harness.c')
        bin_file = os.path.join(tmp, 'harness')
        with open(c_file, 'w') as f:
            f.write(C_HARNESS)

        cubiomes_lib = os.path.join(CUBIOMES_DIR, 'build', 'libcubiomes_static.a')
        cmd = [
            'gcc', '-Wall', '-Wextra', '-O2',
            f'-I{os.path.join(ROOT, "engine/include")}',
            f'-I{os.path.join(ROOT, "engine/src")}',
            f'-I{CUBIOMES_DIR}',
            c_file,
            os.path.join(ROOT, 'engine/src/discovery.c'),
            cubiomes_lib, '-lm',
            '-o', bin_file,
        ]
        comp = subprocess.run(cmd, cwd=ROOT, capture_output=True, text=True)
        if comp.returncode != 0:
            print(comp.stdout)
            print(comp.stderr)
            raise AssertionError('Failed to compile C geometry test harness')

        run = subprocess.run([bin_file], capture_output=True, text=True)
        assert run.returncode == 0, f'C geometry harness failed: {run.stdout}\n{run.stderr}'
        assert 'C_GEOMETRY_AND_BOUNDARY_HARNESS_OK' in run.stdout
        print("[Test 1] Direct C clustering & boundary edge-cases: PASSED")

    # Test 2: Cross-version boundary execution across all 6 canonical versions
    versions = ['1.18.2', '1.19.4', '1.20.6', '1.21.1', '1.21.3', '1.21.4']
    for ver in versions:
        proc = subprocess.run([os.path.join(ROOT, 'seedlens'), '123456789', '--version', ver],
                              cwd=ROOT, capture_output=True, text=True)
        assert proc.returncode == 0, f'Failed on version {ver}: {proc.stderr}'
        data = json.loads(proc.stdout)
        assert data['minecraft_version'] == ver
        assert data['search']['bounded'] is True
        assert data['search']['exhaustive'] is False
        assert data['search']['boundary_margin'] == 500
        for cl in data['clusters']:
            assert -5000.0 <= cl['center']['x'] <= 5000.0
            assert -5000.0 <= cl['center']['z'] <= 5000.0

    print("[Test 2] All 6 canonical versions respect bounded perimeter + margin metadata: PASSED")
    print("ALL P1 GEOMETRY & BOUNDARY TESTS PASSED!")


if __name__ == '__main__':
    main()
