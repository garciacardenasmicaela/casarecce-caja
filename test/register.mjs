// Prepara Node para ejecutar el código Angular compilado con tsc (sin navegador ni bundler).
import { register } from 'node:module';
import '@angular/compiler'; // necesario para compilar en el momento (JIT) los @Injectable
register('./loader.mjs', import.meta.url);
