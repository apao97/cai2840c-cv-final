#!/bin/sh
# scripts/fetch-opencv.sh — vendor the pinned OpenCV.js at Netlify build time
# (owner: netlify-static-deploy-expert). Also usable locally: `sh scripts/fetch-opencv.sh`.
#
# Downloads https://docs.opencv.org/${OPENCV_VERSION}/opencv.js into
# vendor/opencv-${OPENCV_VERSION}/opencv.js, logs its size, and FAILS the build if the
# file is missing, smaller than 1 MB, or looks like an HTML error page.
set -eu

OPENCV_VERSION="${OPENCV_VERSION:-4.13.0}"
URL="https://docs.opencv.org/${OPENCV_VERSION}/opencv.js"
ROOT="$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)"
DEST_DIR="${ROOT}/vendor/opencv-${OPENCV_VERSION}"
DEST="${DEST_DIR}/opencv.js"
MIN_BYTES=1048576            # 1 MB: anything smaller is a truncated or wrong file
NETLIFY_WARN_BYTES=10485760  # Netlify notes files > 10 MB may fail to upload

size_of() { wc -c < "$1" | tr -d ' '; }

mkdir -p "$DEST_DIR"

if [ -f "$DEST" ] && [ "$(size_of "$DEST")" -ge "$MIN_BYTES" ]; then
  echo "[fetch-opencv] already present: $DEST ($(size_of "$DEST") bytes), skipping download"
else
  echo "[fetch-opencv] downloading $URL"
  TMP="${DEST}.part"
  rm -f "$TMP"
  if command -v curl >/dev/null 2>&1; then
    curl --fail --location --silent --show-error --retry 3 --retry-delay 2 \
         --connect-timeout 20 --max-time 300 -o "$TMP" "$URL"
  elif command -v wget >/dev/null 2>&1; then
    wget -q -O "$TMP" "$URL"
  else
    echo "[fetch-opencv] ERROR: neither curl nor wget is available" >&2
    exit 1
  fi
  mv "$TMP" "$DEST"
fi

if [ ! -f "$DEST" ]; then
  echo "[fetch-opencv] ERROR: $DEST is missing" >&2
  exit 1
fi

BYTES="$(size_of "$DEST")"
echo "[fetch-opencv] opencv.js ${OPENCV_VERSION}: ${BYTES} bytes ($((BYTES / 1024)) KiB)"

if [ "$BYTES" -lt "$MIN_BYTES" ]; then
  echo "[fetch-opencv] ERROR: opencv.js is under 1 MB (${BYTES} bytes); refusing to deploy" >&2
  rm -f "$DEST"
  exit 1
fi

FIRST="$(head -c 64 "$DEST" | tr -d '\n\r\t ' | cut -c1-15)"
case "$FIRST" in
  "<"*) echo "[fetch-opencv] ERROR: download looks like HTML, not JavaScript" >&2; rm -f "$DEST"; exit 1 ;;
esac

if [ "$BYTES" -gt "$NETLIFY_WARN_BYTES" ]; then
  echo "[fetch-opencv] WARNING: file is over 10 MB; Netlify notes such files may fail to upload."
  echo "[fetch-opencv]          If the deploy fails, use the slim split build (see .claude/skills/asset-delivery)."
fi

if command -v gzip >/dev/null 2>&1; then
  echo "[fetch-opencv] gzip -9 size (estimate of transfer size): $(gzip -9 -c "$DEST" | wc -c | tr -d ' ') bytes"
fi
echo "[fetch-opencv] done"
