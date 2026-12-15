/**
 * stamp-version.mjs — scrie în src/app/core/version.ts versiunea aplicației și momentul compilării.
 *
 * Rulează automat înainte de `npm run build` (scriptul „prebuild” din package.json).
 * Versiunea se schimbă de mână în package.json („version”); data și ora se pun singure,
 * deci după fiecare deploy vezi în meniul lateral exact ce versiune rulează.
 */
import { readFileSync, writeFileSync } from 'node:fs';

const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
// Ora României, ex. „14.12.2026 23:55”.
const built = new Date().toLocaleString('ro-RO', {
  timeZone: 'Europe/Bucharest', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit',
}).replace(',', '');
const file = `/**
 * version.ts — GENERAT AUTOMAT de scripts/stamp-version.mjs la fiecare build. Nu-l modificați de mână:
 * versiunea se schimbă din client/package.json („version”).
 */
export const APP_VERSION = '${pkg.version}';
export const BUILT_AT = '${built}';
`;
writeFileSync(new URL('../src/app/core/version.ts', import.meta.url), file);
console.log(`Pușculița v${pkg.version} · build ${built}`);
