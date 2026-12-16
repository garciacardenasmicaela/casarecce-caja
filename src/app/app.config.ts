import { ApplicationConfig, LOCALE_ID, provideZoneChangeDetection } from '@angular/core';
import { provideRouter, withComponentInputBinding, withNavigationErrorHandler } from '@angular/router';
import { registerLocaleData } from '@angular/common';
import localeEsAr from '@angular/common/locales/es-AR';
import { routes } from './app.routes';

registerLocaleData(localeEsAr);

/**
 * Cuando se publica una versión nueva, una pestaña que quedó abierta todavía busca los archivos de la
 * versión vieja y no puede abrir una pantalla. En ese caso se recarga sola (una vez) con la versión nueva.
 */
function versionNueva(e: { error: unknown }): void {
  const msj = String((e.error as Error)?.message ?? e.error ?? '');
  if (!/dynamically imported module|Importing a module script failed|ChunkLoadError|Loading chunk/i.test(msj)) return;
  const clave = 'casarecce-recarga-version';
  if (sessionStorage.getItem(clave)) return;
  sessionStorage.setItem(clave, '1');
  location.reload();
}
// Si la recarga anduvo, se permite volver a recargar en la próxima versión
setTimeout(() => sessionStorage.removeItem('casarecce-recarga-version'), 10_000);

export const appConfig: ApplicationConfig = {
  providers: [
    provideZoneChangeDetection({ eventCoalescing: true }),
    provideRouter(routes, withComponentInputBinding(), withNavigationErrorHandler(versionNueva)),
    { provide: LOCALE_ID, useValue: 'es-AR' },
  ],
};
