// Draws the app icon and splash artwork (mobile/assets/*.png) from the Bodybuilder mark in public/icon.svg:
// a dark dumbbell on the brand gold. Run `npm run assets` to redraw them and regenerate every Android and iOS size.
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import sharp from 'sharp';

const out = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'assets');
mkdirSync(out, { recursive: true });

const GOLD = '#e9b949';
const DARK = '#0a0b0d';
// The dumbbell from public/icon.svg, on its 512-unit grid (it spans x 96–416, y 144–368).
const dumbbell = `<g fill="${DARK}">
  <rect x="96" y="176" width="44" height="160" rx="14"/><rect x="150" y="144" width="48" height="224" rx="14"/>
  <rect x="198" y="234" width="116" height="44"/><rect x="314" y="144" width="48" height="224" rx="14"/>
  <rect x="372" y="176" width="44" height="160" rx="14"/></g>`;
/** The mark scaled about the centre of a 512 grid. */
const mark = (scale) => `<g transform="translate(256 256) scale(${scale}) translate(-256 -256)">${dumbbell}</g>`;
const svg = (size, body) => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 512 512">${body}</svg>`);
const save = (name, size, body) => sharp(svg(size, body)).png().toFile(path.join(out, name));

await Promise.all([
  // iOS and legacy Android icon: full square, no transparency (the stores round the corners themselves).
  save('icon-only.png', 1024, `<rect width="512" height="512" fill="${GOLD}"/>${mark(1.05)}`),
  // Android adaptive icon: the mark sits inside the middle two-thirds, which every launcher shape keeps.
  save('icon-foreground.png', 1024, mark(0.62)),
  save('icon-background.png', 1024, `<rect width="512" height="512" fill="${GOLD}"/>`),
  // Splash: the gold tile on the app's dark background, small enough to survive any crop.
  ...['splash.png', 'splash-dark.png'].map((name) => save(name, 2732,
    `<rect width="512" height="512" fill="${DARK}"/><g transform="translate(256 256) scale(0.2) translate(-256 -256)"><rect x="24" y="24" width="464" height="464" rx="92" fill="${GOLD}"/>${dumbbell}</g>`)),
]);
console.log('Artwork written to', out);
