
import subprocess
import json
import os
import sys
import math

BIN_PATH = os.path.join(os.path.dirname(__file__), '..', 'seedlens')

def run_seedlens(seed, version='1.20.6'):
    cmd = [BIN_PATH, str(seed), '--version', str(version)]
    res = subprocess.run(cmd, capture_output=True, text=True)
    if res.returncode != 0:
        raise RuntimeError(f'Execution failed for seed {seed} ver {version}: {res.stderr}')
    return json.loads(res.stdout)

def main():
    print('=== SeedLens v4 Phase 1: Property & Benchmark Foundation Suite ===')

    # Property 1: No Duplicate Structures
    print('[Test 1] Property: Structure Deduplication & Coordinate Uniqueness')
    test_seeds = ['123456789', '-1467692750553100038', '1844674407370955161', '739208174635920481', '202620262026202626']

    for s in test_seeds:
        for ver in ['1.20.6', '1.21.1']:
            data = run_seedlens(s, ver)

            # Check within discovery structures
            disc_structures = data.get('discovery', {}).get('structures', [])
            seen_disc = set()
            for st in disc_structures:
                key = (st['type'], st['x'], st['z'])
                assert key not in seen_disc, f'Duplicate discovered structure found in seed {s}: {key}'
                seen_disc.add(key)

            # Check within each individual cluster
            for cl in data.get('clusters', []):
                seen_cl = set()
                for st in cl['structures']:
                    key = (st['type'], st['x'], st['z'])
                    assert key not in seen_cl, f'Duplicate structure within cluster #{cl["id"]} in seed {s}: {key}'
                    seen_cl.add(key)

    print('  -> PASSED: Zero duplicate structures found within discovery or individual clusters.')

    # Property 2: Mathematical Correctness of Distances
    print('[Test 2] Property: Euclidean Distance Calculations Accuracy')
    for s in test_seeds:
        data = run_seedlens(s)
        sp_x = data['world_spawn']['x']
        sp_z = data['world_spawn']['z']

        # Check discovery structures
        for st in data.get('discovery', {}).get('structures', []):
            dx_sp = st['x'] - sp_x
            dz_sp = st['z'] - sp_z
            expected_sp = math.sqrt(dx_sp * dx_sp + dz_sp * dz_sp)
            assert abs(st['distance_to_spawn'] - expected_sp) < 0.2, f'Spawn distance error: got {st["distance_to_spawn"]}, expected {expected_sp}'

            expected_org = math.sqrt(st['x'] * st['x'] + st['z'] * st['z'])
            assert abs(st['distance_to_origin'] - expected_org) < 0.2, f'Origin distance error: got {st["distance_to_origin"]}, expected {expected_org}'

        # Check cluster centers
        for cl in data.get('clusters', []):
            cx = cl['center']['x']
            cz = cl['center']['z']
            expected_cx = sum(st['x'] for st in cl['structures']) / len(cl['structures'])
            expected_cz = sum(st['z'] for st in cl['structures']) / len(cl['structures'])
            assert abs(cx - expected_cx) < 0.2, f'Center X mismatch in cluster #{cl["id"]}'
            assert abs(cz - expected_cz) < 0.2, f'Center Z mismatch in cluster #{cl["id"]}'

    print('  -> PASSED: All Euclidean distances and centroid coordinates mathematically verified.')

    # Property 3: Disjoint Cluster Preservation Verification (V4-DEFECT-01 Fixed)
    print('[Test 3] Property: Non-Overlapping Disjoint Clusters Not Falsely Merged (V4-DEFECT-01)')
    d_1844 = run_seedlens('1844674407370955161')
    assert any(
        c['primary_category'] == 'Trading Metropolis' and abs(c['center']['x'] - 2480.0) < 1.0 and abs(c['center']['z'] + 2576.0) < 1.0
        for c in d_1844['clusters']
    ), 'Expected un-merged interior cluster at (2480.0, -2576.0) to be preserved!'
    print('  -> PASSED: V4-DEFECT-01 remediated; disjoint clusters preserve distinct cluster entries.')

    # Property 4: Boundary Margin Preservation at +/-5000m (V4-DEFECT-02 Fixed)
    print('[Test 4] Property: Boundary Margin Rescue at +/-5000m (V4-DEFECT-02)')
    d_base = run_seedlens('123456789')
    assert d_base['search'].get('boundary_margin') == 500
    assert d_base['search'].get('bounded') is True and d_base['search'].get('exhaustive') is False
    boundary_hub = next((c for c in d_base['clusters'] if abs(c['center']['x'] + 1180.0) < 1.0 and abs(c['center']['z'] + 4960.0) < 1.0), None)
    assert boundary_hub is not None, 'Expected rescued boundary Abyssal Hub at (-1180.0, -4960.0)!'
    assert any(abs(st['z']) > 5000 for st in boundary_hub['structures']), 'Expected boundary margin member (>5000m) inside cluster!'
    print('  -> PASSED: V4-DEFECT-02 remediated; boundary clusters at +-5000m retain margin partner structures.')

    # Property 5: Viability Tagging Strictness
    print('[Test 5] Property: Strict Viability Tagging Separation')
    data = run_seedlens('123456789')
    disc = data['discovery']['structures']

    for st in disc:
        if st['type'] == 'Woodland Mansion':
            assert st['viability_status'] in ('terrain_validated', 'terrain_unlikely'), f'Mansion had invalid status: {st["viability_status"]}'
        elif st['type'] in ('Pillager Outpost', 'Ocean Monument', 'Trail Ruins'):
            assert st['viability_status'] == 'biome_viable', f'Expected biome_viable for {st["type"]}, got {st["viability_status"]}'

    print('  -> PASSED: terrain_validated is strictly reserved for structures with actual terrain depth checks.')

    # Property 6: Cross-Run Bit-Level Determinism
    print('[Test 6] Property: Determinism & Exact Reproducibility')
    for s in ['123456789', '202620262026202626']:
        r1 = subprocess.run([BIN_PATH, s], capture_output=True, text=True)
        r2 = subprocess.run([BIN_PATH, s], capture_output=True, text=True)
        assert r1.stdout == r2.stdout, f'Seed {s} output non-deterministic!'
    print('  -> PASSED: 100% bit-identical JSON determinism confirmed across runs.')

    # Property 7: Baseline Cluster Preservation Guard (Strict Non-Loss Superset Compatibility)
    print('[Test 7] Guard: Baseline Useful v3.1 Cluster Non-Loss Preservation')
    snap_path = os.path.join(os.path.dirname(__file__), 'data', 'baseline_v3_1_snapshot.json')
    assert os.path.exists(snap_path), f'Snapshot file missing: {snap_path}'

    with open(snap_path, 'r') as f:
        snapshot = json.load(f)

    for s, ver_data in snapshot.items():
        for ver, expected_summary in ver_data.items():
            curr_data = run_seedlens(s, ver)

            assert curr_data['summary']['useful_clusters'] >= expected_summary['useful_clusters'], (
                f'Seed {s} ver {ver} lost useful clusters: {curr_data["summary"]["useful_clusters"]} < {expected_summary["useful_clusters"]}'
            )

            # Every single pre-fix useful cluster must remain intact with matching center, count, diameter & closest_pair
            for c_exp in expected_summary['clusters']:
                match = next(
                    (
                        c_curr for c_curr in curr_data['clusters']
                        if c_curr['primary_category'] == c_exp['primary_category']
                        and abs(c_curr['center']['x'] - c_exp['center']['x']) < 1e-3
                        and abs(c_curr['center']['z'] - c_exp['center']['z']) < 1e-3
                    ),
                    None
                )
                assert match is not None, f'Seed {s} ver {ver} lost baseline cluster at {c_exp["center"]}'
                assert match['categories'] == c_exp['categories']
                assert match['cluster']['count'] == c_exp['cluster']['count']
                assert abs(match['cluster']['diameter'] - c_exp['cluster']['diameter']) < 1e-3
                assert abs(match['cluster']['closest_pair'] - c_exp['cluster']['closest_pair']) < 1e-3

    print('  -> PASSED: All 100% of original baseline Useful v3.1 clusters preserved without loss.')

    # Property 8: Reverse Seed Finder & Fast-Reject C Pipeline
    print('[Test 8] Reverse Seed Finder & Fast-Reject C Pipeline (Phase 3)')
    presets_to_test = [
        ('mega_builder', '1.20.6', 'landmark'),
        ('castaway_survivor', '1.20.6', 'landmark'),
        ('dungeon_raider', '1.21.1', ['discovery', 'cluster']),
        ('economy_mogul', '1.20.6', 'cluster'),
    ]

    for preset, ver, expected_types in presets_to_test:
        cmd = [BIN_PATH, 'find', '--version', ver, '--preset', preset, '--max-seeds', '10000']
        res = subprocess.run(cmd, capture_output=True, text=True)
        assert res.returncode == 0, f'seedlens find failed for {preset} on {ver}: {res.stderr}'

        parsed = json.loads(res.stdout)
        assert 'seed' in parsed and len(parsed['seed']) > 0, f'No seed returned for {preset}'
        assert parsed['matchedPreset'] == preset, f'Preset mismatch: {parsed.get("matchedPreset")} vs {preset}'
        assert 'highlight' in parsed, f'Missing highlight for {preset}'
        assert 'searchTimeMs' in parsed and parsed['searchTimeMs'] >= 0, f'Missing searchTimeMs for {preset}'

        if isinstance(expected_types, list):
            assert parsed['highlightType'] in expected_types, f'Unexpected highlightType: {parsed["highlightType"]}'
        else:
            assert parsed['highlightType'] == expected_types, f'Expected {expected_types}, got {parsed["highlightType"]}'

    print('  -> PASSED: Ultra-fast C Fast-Reject Finder successfully verified across all RPG presets.')

    # Property 9: Worldgen Anomalies & Glitched Seeds Detection (v4.5)
    print('[Test 9] Worldgen Anomalies & Glitched Seeds Detection (v4.5)')

    # 1. Infinite repeating mineshafts along X axis
    data_glitch = run_seedlens('107038380838084', '1.21.1')
    assert 'anomalies' in data_glitch, 'Missing anomalies in seed 107038380838084'
    assert data_glitch['anomalies']['anomaly_count'] >= 1, 'Expected at least 1 anomaly in 107038380838084'
    an0 = data_glitch['anomalies']['items'][0]
    assert an0['category'] == 'infinite_repeating_mineshaft', f'Unexpected category: {an0["category"]}'
    assert an0['severity'] == 'legendary', f'Unexpected severity: {an0["severity"]}'
    assert an0['axis'] == 'x_axis', f'Unexpected axis: {an0["axis"]}'
    assert an0['confidence_score'] == 100, f'Unexpected confidence: {an0["confidence_score"]}'

    # 2. Void Main End Island (MC-267423)
    data_void = run_seedlens('7593177223396', '1.21.1')
    assert 'anomalies' in data_void, 'Missing anomalies in seed 7593177223396'
    assert data_void['anomalies']['anomaly_count'] >= 1, 'Expected at least 1 anomaly in 7593177223396'
    an_void = data_void['anomalies']['items'][0]
    assert an_void['category'] == 'void_end_island', f'Unexpected category: {an_void["category"]}'
    assert an_void['severity'] == 'legendary', f'Unexpected severity: {an_void["severity"]}'
    assert an_void['axis'] == 'dimension_end', f'Unexpected axis: {an_void["axis"]}'

    # 3. Reverse finder for glitch_hunter preset
    cmd_find = [BIN_PATH, 'find', '--version', '1.21.1', '--preset', 'glitch_hunter']
    res_find = subprocess.run(cmd_find, capture_output=True, text=True)
    assert res_find.returncode == 0, f'Finder failed: {res_find.stderr}'
    parsed_find = json.loads(res_find.stdout)
    assert parsed_find['matchedPreset'] == 'glitch_hunter'
    assert parsed_find['highlightType'] == 'anomaly'
    print('  -> PASSED: Worldgen Anomalies & Glitched Seeds successfully detected in C Engine.')

    # Property 10: Unknown Anomaly Discovery & Multi-Category Architectural Framework (v4.5)
    print('[Test 10] Unknown Anomaly Discovery & Multi-Category Architectural Framework')

    # 1. Structure Collision & Unknown Engine verification in Seed 7593177223396
    data_adv = run_seedlens('7593177223396', '1.21.1')
    anomalies_adv = data_adv['anomalies']

    assert anomalies_adv['total_found'] >= 3, f'Expected at least 3 anomalies, got {anomalies_adv["total_found"]}'
    assert anomalies_adv['verified_glitch_count'] >= 1, 'Expected at least 1 verified glitch'
    assert anomalies_adv['unclassified_count'] >= 1, 'Expected at least 1 unclassified discovery from unknown engine'

    # Check Structure Collision
    collision_items = [an for an in anomalies_adv['items'] if an['category'] == 'structure_collision']
    assert len(collision_items) > 0, 'Missing structure collision in seed 7593177223396'
    col = collision_items[0]
    assert col['subcategory'] == 'ancient_city_trial_chamber'
    assert col['tier'] == 3  # suspected_glitch
    assert 'Trial Chambers' in col['technical_evidence']

    # Check Unknown Engine Discovery (Statistical Outlier & Triple Nexus)
    unknown_items = [an for an in anomalies_adv['items'] if an.get('is_unclassified') is True]
    assert len(unknown_items) >= 1, 'No unclassified discoveries found from unknown engine'
    outlier = unknown_items[0]
    assert outlier['component_name'] == 'unknown_engine'
    assert len(outlier['discovery_uuid']) == 36, f'Invalid UUID: {outlier["discovery_uuid"]}'
    assert '-' in outlier['discovery_uuid']
    assert len(outlier['outlier_metric']) > 0, 'Missing outlier metric string'

    print('  -> PASSED: Unknown Anomaly Discovery Engine, 3D Collisions & Architectural UUIDs verified.')

    # Property 11: End Portal Reconstruction, 12-Eye Ground Truth, 128 Strongholds & Finder
    print('[Test 11] End Portal Discovery & 12-Eye Eye-of-Ender RNG Reconstruction')

    # 1. Verify all 4 canonical 12-eye seeds at exact Portal Room coordinates & 0xfff bitmask
    expected_12_eye = {
        '2598577000427963780': (633, -21, 1367),
        '2040984539113960933': (1371, -2, 1419),
        '258675504679774469': (1301, -3, 700),
        '6716565378157451232': (-2393, 7, -173),
        '-2627568906264457629': (-2085, 30, 567),
        '2167639171577121782': (-331, -14, -2516),
    }
    for seed_str, coords in expected_12_eye.items():
        d_12 = run_seedlens(seed_str, '1.21.4')
        sh_data = d_12['strongholds']
        assert sh_data['activated_count'] >= 1, f'No activated portal in {seed_str}'
        lit = [s for s in sh_data['structures'] if s.get('portal', {}).get('is_activated')]
        assert any(
            (s['portal']['portal_x'], s['portal']['portal_y'], s['portal']['portal_z']) == coords
            and s['portal']['eye_count'] == 12
            and s['portal']['eye_mask'] == 0xfff
            for s in lit
        ), f'Coords/mask mismatch for 12-eye seed {seed_str}'
        if seed_str == '2598577000427963780':
            assert any(
                a['category'] == 'activated_end_portal' for a in d_12['anomalies']['items']
            ), 'Missing activated_end_portal anomaly tag'

    # 2. Verify Ring 1..8 full 128-stronghold deep scan
    res_128 = subprocess.run(
        [BIN_PATH, '123456789', '--version', '1.21.4', '--all-strongholds'],
        capture_output=True, text=True, check=True
    )
    d_128 = json.loads(res_128.stdout)
    assert d_128['strongholds']['scan_limit'] == 128
    assert d_128['strongholds']['total_found'] == 128

    # 3. Verify find-portal CLI (both verified 12/12 registry & live partial scan)
    res_act = subprocess.run(
        [BIN_PATH, 'find-portal', '--version', '1.21.4', '--activated'],
        capture_output=True, text=True, check=True
    )
    p_act = json.loads(res_act.stdout)
    assert p_act['found'] is True and p_act['is_activated'] is True
    assert p_act['eye_count'] == 12 and p_act['source'] == 'verified_12_eye_registry'

    res_part = subprocess.run(
        [BIN_PATH, 'find-portal', '--version', '1.21.4', '--min-eyes', '4'],
        capture_output=True, text=True, check=True
    )
    p_part = json.loads(res_part.stdout)
    assert p_part['found'] is True and p_part['eye_count'] >= 4
    assert p_part['source'] == 'live_random_scan'

    res_act_263 = subprocess.run(
        [BIN_PATH, 'find-portal', '--version', '26.3', '--activated'],
        capture_output=True, text=True, check=True
    )
    p_act_263 = json.loads(res_act_263.stdout)
    assert p_act_263['found'] is True and p_act_263['is_activated'] is True
    assert p_act_263['eye_count'] == 12 and p_act_263['source'] == 'verified_12_eye_registry'

    # 5. Verify Minecraft 26.4 ("Deep Freeze") support (step_salt=40037 + btree264 + Abandoned Camp)
    d_264 = run_seedlens('123456789', '26.4')
    assert d_264['minecraft_version'] == '26.4'
    assert d_264['discovery']['by_type'].get('Abandoned Camp', 0) > 0
    res_part_264 = subprocess.run(
        [BIN_PATH, 'find-portal', '--version', '26.4', '--min-eyes', '4'],
        capture_output=True, text=True, check=True
    )
    p_part_264 = json.loads(res_part_264.stdout)
    assert p_part_264['found'] is True and p_part_264['eye_count'] >= 4

    # 4. Verify Minecraft 26.3 (step_salt=40037 + 26.3 biome tree / Stronghold relocation / Abandoned Camp)
    d_263 = run_seedlens('2040984539113960933', '26.3')
    assert d_263['minecraft_version'] == '26.3'
    sh_263 = d_263['strongholds']
    assert sh_263['activated_count'] == 0
    s_1371 = [s for s in sh_263['structures'] if s['portal']['portal_x'] == 1371][0]
    assert s_1371['portal']['eye_count'] == 0 and s_1371['portal']['eye_mask'] == 0
    s_neg = [s for s in sh_263['structures'] if s['portal']['portal_x'] == -2150][0]
    assert s_neg['portal']['eye_count'] == 3 and s_neg['portal']['eye_mask'] == 0x604
    s_2888 = [s for s in sh_263['structures'] if s['x'] == 2836 and s['z'] == -4028][0]
    assert s_2888['portal']['portal_x'] == 2888 and s_2888['portal']['portal_z'] == -3992
    assert s_2888['portal']['eye_count'] == 1 and s_2888['portal']['eye_mask'] == 0x20

    # Verify Abandoned Camp discovery is 26.3-only and preserves 1.21.4 isolation
    d_123_214 = run_seedlens('123456789', '1.21.4')
    d_123_263 = run_seedlens('123456789', '26.3')
    assert 'Abandoned Camp' not in d_123_214['discovery']['by_type']
    assert d_123_263['discovery']['by_type'].get('Abandoned Camp', 0) > 0
    assert any(st['type'] == 'Abandoned Camp' for st in d_123_263['discovery']['structures'])

    print('  -> PASSED: All 4 12-Eye Ground-Truth Portals, 26.3 Stronghold/Abandoned Camp/Portal & 128-Stronghold scan verified.')

    print()
    print('======================================================================')
    print('ALL 11 PROPERTY & BENCHMARK FOUNDATION TESTS COMPLETED SUCCESSFULLY!')
    print('======================================================================')

if __name__ == '__main__':
    main()
