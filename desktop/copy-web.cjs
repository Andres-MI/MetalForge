/** Copia el juego compilado (../dist, de `npm run build` en la raíz) a desktop/web, que es lo que empaqueta Electron. */
const fs = require('node:fs');
const path = require('node:path');

const src = path.join(__dirname, '..', 'dist');
const dst = path.join(__dirname, 'web');
if (!fs.existsSync(path.join(src, 'index.html'))) {
  console.error('Falta ../dist: ejecuta antes `npm run build` en la raíz del proyecto.');
  process.exit(1);
}
fs.rmSync(dst, { recursive: true, force: true });
fs.cpSync(src, dst, { recursive: true });
console.log(`Copiado ${src} -> ${dst}`);
