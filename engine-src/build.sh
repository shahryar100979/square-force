#!/usr/bin/env bash
# Builds app/engine/arasan.{mjs,wasm} from the Arasan sources in the iOS checkout.
# Usage: engine-src/build.sh /path/to/square-force-ios
set -euo pipefail
IOS="${1:?path to the square-force-ios checkout}"
HERE="$(cd "$(dirname "$0")" && pwd)"
OUT="$HERE/../app/engine"
SRC="$IOS/Engines/Arasan/ThirdParty/Arasan/src"
mkdir -p "$OUT"
FILES=(globals board boardio material chess attacks bitutil chessio epdrec bhash scoring see
  movearr notation options bitprobe bookread bookwrit search searchc learn movegen hash calctime
  eco legal stats threadp threadc evaluate protocol input bench tester syzygy)
SOURCES=("$HERE/arasan_web.cpp" "$IOS/Engines/Arasan/Sources/CArasanEmbedded/ArasanSyzygyProbe.cpp")
for f in "${FILES[@]}"; do SOURCES+=("$SRC/$f.cpp"); done
# USE_INTRINSICS matters: without it Arasan finds bits through a table that is still empty when its network code
# builds its own table at start-up, and most of the network is then skipped. tools/check_engine.mjs notices that.
em++ -O3 -std=c++17 -flto \
  -D_64BIT -DSYZYGY_TBS -DSIMD -DSSE2 -DARASAN_EMBEDDED_STREAM_INPUT -DARASAN_VERSION=26.1 \
  -DNETWORK=arasan.nnue -DNDEBUG -DUSE_INTRINSICS \
  -msimd128 -msse2 \
  -I"$SRC" -I"$SRC/nnue" -I"$SRC/syzygy/src" \
  "${SOURCES[@]}" \
  -sMODULARIZE=1 -sEXPORT_ES6=1 -sEXPORT_NAME=createArasan -sENVIRONMENT=worker,node \
  -sALLOW_MEMORY_GROWTH=1 -sINITIAL_MEMORY=134217728 -sSTACK_SIZE=8388608 \
  -sEXPORTED_FUNCTIONS=_sf_init,_sf_run,_malloc,_free \
  -sEXPORTED_RUNTIME_METHODS=FS,ccall,UTF8ToString \
  -sFORCE_FILESYSTEM=1 -sEXIT_RUNTIME=0 -sDISABLE_EXCEPTION_CATCHING=0 \
  -o "$OUT/arasan.mjs"
ls -la "$OUT"
node "$HERE/../tools/check_engine.mjs"
