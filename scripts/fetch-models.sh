#!/bin/sh
# scripts/fetch-models.sh — vendor the Wave H ONNX models at Netlify build time
# (owner: netlify-static-deploy-expert). Also usable locally: `sh scripts/fetch-models.sh`.
# Contract: docs/handoffs/H-contract.md §2a.
#
# Downloads three pinned models from opencv_zoo (YuNet, PP-HumanSeg; NanoDet-Plus since Wave O) into vendor/models/, checks each file's
# exact size and SHA-256 (hard-coded below, measured 2026-12-12), and FAILS the build on
# any mismatch. Also writes vendor/LICENSES-models.txt with both upstream licence texts.
# The licence file sits OUTSIDE vendor/models/ on purpose: the /vendor/models/* rule in
# _headers sets Content-Type: application/octet-stream, and a separate text/plain rule
# for the licence would overlap it (Netlify does not document how overlapping rules
# merge). Outside that path, Netlify serves the .txt file as plain text by default.
# vendor/ is git-ignored: the models are never committed.
set -eu

ZOO_MEDIA="https://media.githubusercontent.com/media/opencv/opencv_zoo/main/models"
ZOO_RAW="https://raw.githubusercontent.com/opencv/opencv_zoo/main/models"
ROOT="$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)"
DEST_DIR="${ROOT}/vendor/models"
LICENSES="${ROOT}/vendor/LICENSES-models.txt"

# name | zoo dir | bytes | sha256 | licence
YUNET_NAME="face_detection_yunet_2023mar.onnx"
YUNET_DIR="face_detection_yunet"
YUNET_BYTES=232589
YUNET_SHA="8f2383e4dd3cfbb4553ea8718107fc0423210dc964f9f4280604804ed2552fa4"

SEG_NAME="human_segmentation_pphumanseg_2023mar.onnx"
SEG_DIR="human_segmentation_pphumanseg"
SEG_BYTES=6163938
SEG_SHA="552d8a984054e59b5d773d24b9b12022b22046ceb2bbc4c9aaeaceb36a9ddf24"

# Wave O: NanoDet-Plus object detector (80 COCO classes), Apache-2.0, measured 2026-12-14
DET_NAME="object_detection_nanodet_2022nov.onnx"
DET_DIR="object_detection_nanodet"
DET_BYTES=3800954
DET_SHA="4b82da9944b88577175ee23a459dce2e26e6e4be573def65b1055dc2d9720186"

log() { echo "[fetch-models] $*"; }
die() { echo "[fetch-models] ERROR: $*" >&2; exit 1; }
size_of() { wc -c < "$1" | tr -d ' '; }
sha_of() {
  if command -v sha256sum >/dev/null 2>&1; then sha256sum "$1" | cut -d' ' -f1
  elif command -v shasum >/dev/null 2>&1; then shasum -a 256 "$1" | cut -d' ' -f1
  else die "neither sha256sum nor shasum is available"; fi
}
download() { # url dest
  if command -v curl >/dev/null 2>&1; then
    curl --fail --location --silent --show-error --retry 3 --retry-delay 2 \
         --connect-timeout 20 --max-time 300 -o "$2" "$1"
  elif command -v wget >/dev/null 2>&1; then
    wget -q -O "$2" "$1"
  else
    die "neither curl nor wget is available"
  fi
}
matches() { # file bytes sha
  [ -f "$1" ] && [ "$(size_of "$1")" = "$2" ] && [ "$(sha_of "$1")" = "$3" ]
}

fetch_model() { # name dir bytes sha
  dest="${DEST_DIR}/$1"
  if matches "$dest" "$3" "$4"; then
    log "already present and verified: $1 ($3 bytes), skipping download"
    return 0
  fi
  url="${ZOO_MEDIA}/$2/$1"
  log "downloading $url"
  tmp="${dest}.part"
  rm -f "$tmp" "$dest"
  download "$url" "$tmp" || { rm -f "$tmp"; die "download failed: $url"; }
  got_bytes="$(size_of "$tmp")"
  got_sha="$(sha_of "$tmp")"
  if [ "$got_bytes" != "$3" ]; then
    rm -f "$tmp"
    die "$1 size mismatch: expected $3 bytes, got $got_bytes (a ~130-byte file means a Git LFS pointer, not the model)"
  fi
  if [ "$got_sha" != "$4" ]; then
    rm -f "$tmp"
    die "$1 SHA-256 mismatch: expected $4, got $got_sha"
  fi
  mv "$tmp" "$dest"
  log "$1: ${got_bytes} bytes ($((got_bytes / 1024)) KiB), sha256 ${got_sha} OK"
}

fetch_license() { # dir label -> appends to $LICENSES.part
  url="${ZOO_RAW}/$1/LICENSE"
  tmp="${ROOT}/vendor/.license.part"
  rm -f "$tmp"
  download "$url" "$tmp" || { rm -f "$tmp"; die "licence download failed: $url"; }
  [ -s "$tmp" ] || die "licence file is empty: $url"
  case "$(head -c 64 "$tmp" | tr -d '\n\r\t ')" in
    "<"*) rm -f "$tmp"; die "licence download looks like HTML: $url" ;;
  esac
  {
    echo "================================================================================"
    echo "$2"
    echo "Source: $url"
    echo "Retrieved: $(date -u +%Y-%m-%dT%H:%M:%SZ)  sha256: $(sha_of "$tmp")"
    echo "================================================================================"
    echo
    cat "$tmp"
    echo
  } >> "${LICENSES}.part"
  rm -f "$tmp"
}

mkdir -p "$DEST_DIR"

fetch_model "$YUNET_NAME" "$YUNET_DIR" "$YUNET_BYTES" "$YUNET_SHA"
fetch_model "$SEG_NAME"   "$SEG_DIR"   "$SEG_BYTES"   "$SEG_SHA"
fetch_model "$DET_NAME"   "$DET_DIR"   "$DET_BYTES"   "$DET_SHA"

rm -f "${LICENSES}.part"
{
  echo "Third-party model licences for LensLab Studio (models in vendor/models/)"
  echo "Models from OpenCV Zoo: https://github.com/opencv/opencv_zoo"
  echo
  echo "  ${YUNET_NAME}  ${YUNET_BYTES} bytes  sha256 ${YUNET_SHA}  MIT"
  echo "    from ${ZOO_MEDIA}/${YUNET_DIR}/${YUNET_NAME}"
  echo "  ${SEG_NAME}  ${SEG_BYTES} bytes  sha256 ${SEG_SHA}  Apache-2.0"
  echo "    from ${ZOO_MEDIA}/${SEG_DIR}/${SEG_NAME}"
  echo "  ${DET_NAME}  ${DET_BYTES} bytes  sha256 ${DET_SHA}  Apache-2.0"
  echo "    from ${ZOO_MEDIA}/${DET_DIR}/${DET_NAME}"
  echo
} > "${LICENSES}.part"
fetch_license "$YUNET_DIR" "YuNet face detector (${YUNET_NAME}) — MIT License"
fetch_license "$SEG_DIR"   "PP-HumanSeg human segmentation (${SEG_NAME}) — Apache License 2.0"
fetch_license "$DET_DIR"   "NanoDet-Plus object detector (${DET_NAME}) — Apache License 2.0"
mv "${LICENSES}.part" "$LICENSES"
log "wrote $LICENSES ($(size_of "$LICENSES") bytes)"

log "vendor/models total: $(cat "${DEST_DIR}/${YUNET_NAME}" "${DEST_DIR}/${SEG_NAME}" "${DEST_DIR}/${DET_NAME}" | wc -c | tr -d ' ') bytes of models"
log "done"
