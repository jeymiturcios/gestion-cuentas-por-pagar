// Jest escribe en coverage-summary.json la ruta absoluta de cada archivo
// (por ejemplo C:\Users\<usuario>\...). Este paso la vuelve relativa a la raíz
// del repo, para que el reporte versionado no revele carpetas del equipo
// y sea igual en cualquier máquina o en la CI.
const fs = require('fs');
const path = require('path');

const raiz = path.resolve(__dirname, '..', '..');
const archivo = path.join(raiz, 'coverage', 'coverage-summary.json');

const resumen = JSON.parse(fs.readFileSync(archivo, 'utf8'));
const relativo = {};

for (const [ruta, datos] of Object.entries(resumen)) {
  const clave = ruta === 'total' ? ruta : path.relative(raiz, ruta).split(path.sep).join('/');
  relativo[clave] = datos;
}

fs.writeFileSync(archivo, JSON.stringify(relativo, null, 2) + '\n');
console.log('coverage-summary.json con rutas relativas:', Object.keys(relativo).length - 1, 'archivos');
