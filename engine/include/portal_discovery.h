#ifndef SEEDLENS_PORTAL_DISCOVERY_H
#define SEEDLENS_PORTAL_DISCOVERY_H

#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

#define PORTAL_EYE_COUNT 12
#define PORTAL_MAX_RING_CHUNKS 4

typedef enum {
    PORTAL_STATUS_NONE = 0,
    PORTAL_STATUS_UNLIT_0_EYES = 1,
    PORTAL_STATUS_PARTIAL_EYES = 2,
    PORTAL_STATUS_SPLIT_CHUNK_ANOMALY = 3,
    PORTAL_STATUS_FULLY_ACTIVATED_12_EYE = 4
} PortalActivationStatus;

typedef struct {
    int found;                  /* 1 if PortalRoom was placed in this Stronghold */
    int piece_count;            /* total StrongholdPieces generated */
    int generation_attempts;    /* do-while retry count until PortalRoom spawned */
    int facing;                 /* 0=north, 1=east, 2=south, 3=west */

    /* Exact PortalRoom world bounding box (after moveBelowSeaLevel) */
    int room_min_x, room_min_y, room_min_z;
    int room_max_x, room_max_y, room_max_z;

    /* Exact 3x3 End Portal center coordinates (portal_y = room_min_y + 3) */
    int portal_x, portal_y, portal_z;

    /* Inclusive XZ bounds of the 12 End Portal frames (5x5 outer ring) */
    int frame_min_x, frame_min_z;
    int frame_max_x, frame_max_z;

    /* Individual world XZ coordinates of the 12 End Portal frame blocks */
    int frame_x[PORTAL_EYE_COUNT];
    int frame_z[PORTAL_EYE_COUNT];

    /* Chunk span of the 5x5 portal frame ring (1, 2, or 4) */
    int chunk_span;
    int room_chunk_span;
    int chunk_count;
    int chunk_x[PORTAL_MAX_RING_CHUNKS];
    int chunk_z[PORTAL_MAX_RING_CHUNKS];
    int chunk_eye_count[PORTAL_MAX_RING_CHUNKS];
    uint16_t chunk_eye_mask[PORTAL_MAX_RING_CHUNKS];
    uint8_t chunk_all_rolled[PORTAL_MAX_RING_CHUNKS]; /* 1 if all 12 rolls succeeded in chunk */

    /* Merged eye state across owning chunk(s) */
    int eyes_evaluated;         /* 1 if eye states were evaluated */
    int eye_count;              /* 0..12 */
    uint16_t eye_mask;          /* 12-bit mask of placed Eyes of Ender */
    int is_activated;           /* 1 if all 12 eyes are placed & interior activated */
    int is_split_anomaly;       /* 1 if chunk_span > 1 with partial/asymmetric portal blocks */
    PortalActivationStatus status;
} PortalRoomInfo;

/**
 * Return the status enum string identifier (e.g. "FULLY_ACTIVATED_12_EYE").
 */
const char *portal_status_name(PortalActivationStatus status);

/**
 * Reconstruct StrongholdPieces for a Stronghold starting in (start_chunk_x, start_chunk_z)
 * and extract exact PortalRoom geometry (X, Y, Z), facing, 12 frame coordinates,
 * and chunk_span. Does not evaluate Eye of Ender rolls (sets eyes_evaluated = 0).
 *
 * Returns 1 if a PortalRoom was reconstructed, 0 otherwise.
 */
int portal_reconstruct_room(
    int mc_version,
    uint64_t world_seed,
    int start_chunk_x,
    int start_chunk_z,
    PortalRoomInfo *out_portal
);

/**
 * Reconstruct StrongholdPieces AND evaluate all 12 Eye of Ender rolls across
 * every chunk intersecting the 5x5 portal frame ring, setting eye_mask, eye_count,
 * per-chunk split states, and activation status.
 *
 * Returns 1 if a PortalRoom was reconstructed and evaluated, 0 otherwise.
 */
int portal_evaluate_eyes(
    int mc_version,
    uint64_t world_seed,
    int start_chunk_x,
    int start_chunk_z,
    PortalRoomInfo *out_portal
);

/**
 * Same as portal_evaluate_eyes, with an explicit decoration step+index salt override
 * (pass 0 to derive automatically from mc_version; e.g. 40019 for 1.19.4-26.2,
 * 40037 for 26.3).
 */
int portal_evaluate_eyes_with_salt(
    int mc_version,
    uint64_t step_salt_override,
    uint64_t world_seed,
    int start_chunk_x,
    int start_chunk_z,
    PortalRoomInfo *out_portal
);

#ifdef __cplusplus
}
#endif

#endif /* SEEDLENS_PORTAL_DISCOVERY_H */
