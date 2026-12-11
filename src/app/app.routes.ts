import { Routes } from '@angular/router';
import { permisoGuard } from './core/guards/permiso.guard';

/** Cada pantalla se carga recién cuando se abre. El cajero solo puede entrar a Inicio y Caja. */
export const routes: Routes = [
  { path: '', pathMatch: 'full', redirectTo: 'inicio' },
  { path: 'inicio', title: 'Inicio · Casarecce', loadComponent: () => import('./pages/inicio/inicio').then((m) => m.Inicio) },
  { path: 'caja', title: 'Caja · Casarecce', loadComponent: () => import('./pages/caja/caja').then((m) => m.Caja) },
  {
    path: 'stock',
    title: 'Stock · Casarecce',
    canActivate: [permisoGuard],
    loadComponent: () => import('./pages/stock/stock').then((m) => m.Stock),
  },
  {
    path: 'recetas',
    title: 'Recetas · Casarecce',
    canActivate: [permisoGuard],
    loadComponent: () => import('./pages/recetas/recetas').then((m) => m.Recetas),
  },
  {
    path: 'produccion',
    title: 'Producir · Casarecce',
    canActivate: [permisoGuard],
    loadComponent: () => import('./pages/produccion/produccion').then((m) => m.Produccion),
  },
  {
    path: 'historial',
    title: 'Historial · Casarecce',
    canActivate: [permisoGuard],
    data: { modo: 'historial' },
    loadComponent: () => import('./pages/historial/historial').then((m) => m.Historial),
  },
  {
    path: 'metricas',
    title: 'Métricas · Casarecce',
    canActivate: [permisoGuard],
    data: { modo: 'metricas' },
    loadComponent: () => import('./pages/historial/historial').then((m) => m.Historial),
  },
  {
    path: 'primeros-pasos',
    title: 'Primeros pasos · Casarecce',
    canActivate: [permisoGuard],
    loadComponent: () => import('./pages/primeros-pasos/primeros-pasos').then((m) => m.PrimerosPasos),
  },
  { path: 'mas', title: 'Más · Casarecce', canActivate: [permisoGuard], loadComponent: () => import('./pages/mas/mas').then((m) => m.Mas) },
  { path: '**', redirectTo: 'inicio' },
];
