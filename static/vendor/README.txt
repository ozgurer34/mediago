video.js 8.23.4 (Apache-2.0), viewerjs 1.15.2 (MIT) — npm paketlerinin dist dosyaları, değiştirilmeden.
number-flow 0.6.2 (MIT) — esbuild ile tek ESM dosyaya paketlendi (esm-env dahil), kodu değiştirilmeden.
Güncellemek için: npm pack <paket>@<sürüm>; number-flow için: esbuild package/dist/index.mjs --bundle --format=esm --minify --outfile=vendor/number-flow/number-flow.js
