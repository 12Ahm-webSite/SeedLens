CC ?= gcc
CFLAGS ?= -Wall -Wextra -O3

# Resolve Cubiomes directory: environment variable > relative paths > fallback
ifeq ($(CUBIOMES_DIR),)
  ifneq ($(wildcard ../cubiomes),)
    CUBIOMES_DIR = ../cubiomes
  else ifneq ($(wildcard ../../Downloads/cubiomes),)
    CUBIOMES_DIR = ../../Downloads/cubiomes
  else
    CUBIOMES_DIR = /home/pc/Downloads/cubiomes
  endif
endif

CUBIOMES_DIR_ABS = $(abspath $(CUBIOMES_DIR))
CUBIOMES_BUILD ?= $(CUBIOMES_DIR_ABS)/build

INCLUDES = -Iengine/include -I$(CUBIOMES_DIR_ABS)

# Prefer static linking if libcubiomes_static.a exists, otherwise fallback to dynamic
ifneq ($(wildcard $(CUBIOMES_BUILD)/libcubiomes_static.a),)
  CUBIOMES_LIB = $(CUBIOMES_BUILD)/libcubiomes_static.a
  LDFLAGS = -Lengine -lseedlens $(CUBIOMES_LIB) -lm
else
  LDFLAGS = -Lengine -lseedlens -L$(CUBIOMES_BUILD) -lcubiomes -lm -Wl,-rpath,$(CUBIOMES_BUILD)
endif

TARGET = seedlens

EMCC ?= $(shell which emcc 2>/dev/null || echo $(HOME)/.emsdk/upstream/emscripten/emcc)
ENGINE_SRCS = engine/src/version.c engine/src/discovery.c engine/src/cluster.c \
              engine/src/analysis.c engine/src/explanation.c engine/src/landmarks.c \
              engine/src/anomalies.c engine/src/stronghold_portal.c engine/src/worldgen_26_3.c \
              engine/src/finder.c engine/src/engine.c engine/src/json.c engine/src/wasm_api.c
CUBIOMES_SRCS = $(CUBIOMES_DIR_ABS)/finders.c $(CUBIOMES_DIR_ABS)/generator.c \
                $(CUBIOMES_DIR_ABS)/layers.c $(CUBIOMES_DIR_ABS)/biomenoise.c \
                $(CUBIOMES_DIR_ABS)/biomes.c $(CUBIOMES_DIR_ABS)/noise.c \
                $(CUBIOMES_DIR_ABS)/util.c $(CUBIOMES_DIR_ABS)/quadbase.c
WASM_OUT = frontend/public/wasm/seedlens_wasm.js

all: $(TARGET)

engine/libseedlens.a:
	$(MAKE) -C engine CUBIOMES_DIR="$(CUBIOMES_DIR_ABS)"

$(TARGET): cli/main.c engine/libseedlens.a
	$(CC) $(CFLAGS) $(INCLUDES) cli/main.c -o $@ $(LDFLAGS)

wasm: $(ENGINE_SRCS) $(CUBIOMES_SRCS)
	@mkdir -p frontend/public/wasm
	$(EMCC) -O3 -Iengine/include -I$(CUBIOMES_DIR_ABS) \
		$(ENGINE_SRCS) $(CUBIOMES_SRCS) -o $(WASM_OUT) -lm \
		-sMODULARIZE=1 -sEXPORT_NAME=SeedLensWasmModule \
		-sENVIRONMENT=web,worker,node \
		-sALLOW_MEMORY_GROWTH=1 -sINITIAL_MEMORY=160MB -sSTACK_SIZE=2MB \
		-sEXPORTED_FUNCTIONS='["_wasm_analyze","_wasm_analyze_strongholds","_wasm_find","_wasm_find_portal","_wasm_render_biome_tile","_wasm_sample_biome","_wasm_free","_malloc","_free"]' \
		-sEXPORTED_RUNTIME_METHODS='["ccall","cwrap","UTF8ToString","HEAPU8"]'

test: $(TARGET)
	@bash tests/test_cli.sh

clean:
	$(MAKE) -C engine clean
	rm -f $(TARGET)

.PHONY: all clean test wasm
