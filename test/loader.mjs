// Hook de resolución: imports relativos sin extensión → .js, y environment.ts → versión de prueba.
import { existsSync, statSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, resolve as rutaResolve } from 'node:path';

const ENTORNO_TEST = new URL('./entorno-test.mjs', import.meta.url).href;

export async function resolve(specifier, context, next) {
  if (/environments\/environment$/.test(specifier)) return { url: ENTORNO_TEST, shortCircuit: true };
  if ((specifier.startsWith('./') || specifier.startsWith('../')) && context.parentURL?.startsWith('file:')) {
    const base = rutaResolve(dirname(fileURLToPath(context.parentURL)), specifier);
    for (const candidato of [base + '.js', rutaResolve(base, 'index.js')]) {
      if (existsSync(candidato) && statSync(candidato).isFile()) {
        return { url: pathToFileURL(candidato).href, shortCircuit: true };
      }
    }
  }
  return next(specifier, context);
}
