#!/bin/sh
# scripts/fetch-facemesh.sh — vendor MediaPipe Face Mesh (Wave M) and Hands (Wave N) at Netlify build time
# (owner: netlify-static-deploy-expert). Also usable locally: `sh scripts/fetch-facemesh.sh`.
#
# Downloads the pinned npm package @mediapipe/face_mesh (Apache-2.0, by Google) from the npm
# registry, checks the tarball against its published SHA-512 integrity, and copies the runtime
# files into vendor/mediapipe-face-mesh-${FM_VERSION}/. The page loads them from its own origin
# only when someone turns on Face mesh tracking. Nothing is uploaded: the model runs on the device.
set -eu

log() { echo "[fetch-mediapipe] $*"; }
die() { echo "[fetch-mediapipe] ERROR: $*" >&2; exit 1; }
command -v openssl >/dev/null 2>&1 || die "openssl is needed to check the SHA-512 integrity"
ROOT="$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)"

# fetch <npm name> <version> <sha512 integrity> <dest folder name> <files...>
fetch() {
  name="$1"; ver="$2"; integ="$3"; dir="$4"; shift 4
  dest="${ROOT}/vendor/${dir}"
  if [ -f "${dest}/.verified" ]; then log "already present: ${dest}, skipping download"; return 0; fi
  short="${name#@mediapipe/}"
  url="https://registry.npmjs.org/${name}/-/${short}-${ver}.tgz"
  tmp="$(mktemp -d)"
  log "downloading ${url}"
  curl --fail --location --silent --show-error --retry 3 --retry-delay 2 --connect-timeout 20 --max-time 300 \
    -o "${tmp}/p.tgz" "$url" || { rm -rf "$tmp"; die "download failed"; }
  got="$(openssl dgst -sha512 -binary "${tmp}/p.tgz" | openssl base64 -A)"
  [ "$got" = "$integ" ] || { rm -rf "$tmp"; die "${name} SHA-512 mismatch: expected ${integ}, got ${got}"; }
  tar -xzf "${tmp}/p.tgz" -C "$tmp"
  mkdir -p "$dest"
  for f in "$@"; do cp "${tmp}/package/${f}" "${dest}/${f}" || { rm -rf "$tmp"; die "missing ${f} in ${name}"; }; done
  rm -rf "$tmp"
  cat > "${dest}/LICENSE.txt" <<TXT
MediaPipe ${short} (npm ${name} ${ver}), Copyright Google LLC.
Licensed under the Apache License, Version 2.0: https://www.apache.org/licenses/LICENSE-2.0
Used unmodified by LensLab Studio; it runs on the user's device and sends nothing anywhere.
TXT
  touch "${dest}/.verified"
  log "done: $(du -sk "$dest" | cut -f1) KiB in ${dest}"
}

fetch @mediapipe/face_mesh 0.4.1633559619 \
  "Vc8cdjxS5+O2gnjWH9KncYpUCVXT0h714KlWAsyqJvJbIgUJBqpppbIx8yWcAzBDxm/5cYSuBI5p5ySIPxzcEg==" \
  mediapipe-face-mesh-0.4.1633559619 \
  face_mesh.js face_mesh.binarypb face_mesh_solution_packed_assets.data face_mesh_solution_packed_assets_loader.js \
  face_mesh_solution_simd_wasm_bin.js face_mesh_solution_simd_wasm_bin.wasm face_mesh_solution_simd_wasm_bin.data \
  face_mesh_solution_wasm_bin.js face_mesh_solution_wasm_bin.wasm

fetch @mediapipe/hands 0.4.1675469240 \
  "GxoZvL1mmhJxFxjuyj7vnC++JIuInGznHBin5c7ZSq/RbcnGyfEcJrkM/bMu5K1Mz/2Ko+vEX6/+wewmEHPrHg==" \
  mediapipe-hands-0.4.1675469240 \
  hands.js hands.binarypb hands_solution_packed_assets.data hands_solution_packed_assets_loader.js \
  hands_solution_simd_wasm_bin.js hands_solution_simd_wasm_bin.wasm hands_solution_simd_wasm_bin.data \
  hands_solution_wasm_bin.js hands_solution_wasm_bin.wasm hand_landmark_lite.tflite hand_landmark_full.tflite
