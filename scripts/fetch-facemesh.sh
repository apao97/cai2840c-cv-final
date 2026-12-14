#!/bin/sh
# scripts/fetch-facemesh.sh — vendor MediaPipe Face Mesh at Netlify build time (Wave M)
# (owner: netlify-static-deploy-expert). Also usable locally: `sh scripts/fetch-facemesh.sh`.
#
# Downloads the pinned npm package @mediapipe/face_mesh (Apache-2.0, by Google) from the npm
# registry, checks the tarball against its published SHA-512 integrity, and copies the runtime
# files into vendor/mediapipe-face-mesh-${FM_VERSION}/. The page loads them from its own origin
# only when someone turns on Face mesh tracking. Nothing is uploaded: the model runs on the device.
set -eu

FM_VERSION="0.4.1633559619"
FM_INTEGRITY="Vc8cdjxS5+O2gnjWH9KncYpUCVXT0h714KlWAsyqJvJbIgUJBqpppbIx8yWcAzBDxm/5cYSuBI5p5ySIPxzcEg=="
URL="https://registry.npmjs.org/@mediapipe/face_mesh/-/face_mesh-${FM_VERSION}.tgz"
ROOT="$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)"
DEST="${ROOT}/vendor/mediapipe-face-mesh-${FM_VERSION}"
FILES="face_mesh.js face_mesh.binarypb face_mesh_solution_packed_assets.data face_mesh_solution_packed_assets_loader.js face_mesh_solution_simd_wasm_bin.js face_mesh_solution_simd_wasm_bin.wasm face_mesh_solution_simd_wasm_bin.data face_mesh_solution_wasm_bin.js face_mesh_solution_wasm_bin.wasm"

log() { echo "[fetch-facemesh] $*"; }
die() { echo "[fetch-facemesh] ERROR: $*" >&2; exit 1; }

if [ -f "${DEST}/.verified" ]; then log "already present: ${DEST}, skipping download"; exit 0; fi
command -v openssl >/dev/null 2>&1 || die "openssl is needed to check the SHA-512 integrity"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
log "downloading ${URL}"
curl --fail --location --silent --show-error --retry 3 --retry-delay 2 --connect-timeout 20 --max-time 300 \
  -o "${TMP}/fm.tgz" "$URL" || die "download failed"
GOT="$(openssl dgst -sha512 -binary "${TMP}/fm.tgz" | openssl base64 -A)"
[ "$GOT" = "$FM_INTEGRITY" ] || die "SHA-512 mismatch: expected ${FM_INTEGRITY}, got ${GOT}"
tar -xzf "${TMP}/fm.tgz" -C "$TMP"
mkdir -p "$DEST"
for f in $FILES; do cp "${TMP}/package/${f}" "${DEST}/${f}" || die "missing ${f} in the package"; done
cat > "${DEST}/LICENSE.txt" <<'TXT'
MediaPipe Face Mesh (npm @mediapipe/face_mesh 0.4.1633559619), Copyright Google LLC.
Licensed under the Apache License, Version 2.0: https://www.apache.org/licenses/LICENSE-2.0
Used unmodified by LensLab Studio; it runs on the user's device and sends nothing anywhere.
TXT
touch "${DEST}/.verified"
log "done: $(du -sk "$DEST" | cut -f1) KiB in ${DEST}"
