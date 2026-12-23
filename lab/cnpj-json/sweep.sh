#!/usr/bin/env bash
# Run from LAB after the one-object reference has finished.
set -eu
run() {
  python "$SCRIPTS/bench.py" "$@" || [ "$?" = 124 ]
}
for width in 1 4 8 16 32; do run pack tuple gz "$width"; done
for width in 128 64 256 512 2048; do run bucket tuple gz "$width"; done
for pair in '8 4096' '16 8192' '4 2048' '16 6144' '32 12288'; do
  read -r width stride <<< "$pair"
  run fixed tuple gz "$width" "$stride"
done
for mode in named msgpack codes shared; do run bucket "$mode" gz 128; done
for codec in raw br zstd; do run bucket tuple "$codec" 128; done
run keyed tuple gz 1
run keyed tuple raw 1
run sqlite tuple gz 1
run bucket named br 128
run pack codes gz 8
run pack tuple zstd 8
