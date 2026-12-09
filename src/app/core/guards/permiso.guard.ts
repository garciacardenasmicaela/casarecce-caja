import { inject } from '@angular/core';
import { toObservable } from '@angular/core/rxjs-interop';
import { CanActivateFn, Router } from '@angular/router';
import { filter, firstValueFrom } from 'rxjs';
import { SesionService } from '../../services/sesion.service';

/**
 * El cajero solo puede entrar a Inicio y Caja; el resto lo manda a Inicio.
 * Si la página se recargó, primero espera a saber quién estaba adentro
 * (antes mandaba a Inicio a todos al recargar, por ejemplo, Stock).
 */
export const permisoGuard: CanActivateFn = async (ruta) => {
  const sesion = inject(SesionService);
  const router = inject(Router);
  const revisando = toObservable(sesion.revisando);
  if (sesion.revisando()) await firstValueFrom(revisando.pipe(filter((r) => !r)));
  const pantalla = ruta.routeConfig?.path ?? 'inicio';
  return sesion.puede(pantalla) || router.parseUrl('/inicio');
};
