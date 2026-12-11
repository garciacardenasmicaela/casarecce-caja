import { Injectable, computed, inject } from '@angular/core';
import { DatosService } from './datos.service';
import { SesionService } from './sesion.service';

/** Nombres de la mercadería de ejemplo (supabase/ejemplo/datos_de_ejemplo.sql). */
export const NOMBRES_EJEMPLO = [
  'Harina 0000',
  'Sémola',
  'Huevos',
  'Ricota',
  'Espinaca',
  'Nueces',
  'Carne de ternera',
  'Muzzarella',
  'Albahaca fresca',
  'Tomate triturado',
  'Aceite de oliva',
  'Azúcar',
  'Manteca',
  'Dulce de leche repostero',
  'Chocolate semiamargo',
  'Frutos rojos',
  'Crema de leche',
  'Jamón cocido',
  'Limón',
];

export type IdPaso = 'ejemplo' | 'mercaderia' | 'recetas' | 'productos' | 'vencimientos' | 'claves';

export interface Paso {
  id: IdPaso;
  titulo: string;
  /** Qué falta o qué hay, en una frase. */
  detalle: string;
  hecho: boolean;
}

/**
 * La carga inicial guiada: qué pasos están hechos se calcula con los datos que hay,
 * así no hace falta acordarse de marcar nada.
 */
@Injectable({ providedIn: 'root' })
export class PrimerosPasosService {
  private readonly datos = inject(DatosService);
  private readonly sesion = inject(SesionService);

  readonly pasos = computed<Paso[]>(() => {
    const d = this.datos;
    const insumos = d.insumos();
    const productos = d.productos();
    const recetas = d.recetas();
    // Sin la "Harina 0000" de ejemplo, o con el recetario real cargado, no hay datos de ejemplo
    // (Ricota, Manteca… también son nombres de mercadería real).
    const conEjemplo = insumos.some((i) => i.nombre === 'Harina 0000');
    const deEjemplo = conEjemplo ? insumos.filter((i) => NOMBRES_EJEMPLO.includes(i.nombre)) : [];
    const yaBorro = d
      .log()
      .some((l) => ['Borró los datos de ejemplo', 'Cargó el recetario real', 'Importó datos del sistema anterior'].includes(l.accion));
    const sinFoto = productos.filter((p) => !p.foto);
    const sinVence = productos.filter((p) => !p.diasVence);
    const conReceta = productos.filter((p) => recetas.some((r) => r.prod === p.id)).length;
    const n = (k: number, uno: string, varios: string) => `${k} ${k === 1 ? uno : varios}`;
    return [
      {
        id: 'ejemplo',
        titulo: 'Borrar los datos de ejemplo',
        detalle:
          yaBorro || !deEjemplo.length
            ? 'Listo: ya no quedan datos de prueba'
            : `Hay ${n(deEjemplo.length, 'mercadería', 'mercaderías')} de ejemplo y sus recetas`,
        hecho: yaBorro || !deEjemplo.length,
      },
      {
        id: 'mercaderia',
        titulo: 'Cargar tu mercadería',
        detalle: insumos.length
          ? `Cargaste ${n(insumos.length, 'mercadería', 'mercaderías')}. Agregá todo lo que usás para cocinar`
          : 'Harina, huevos, rellenos… con cuánto tenés y cuánto te costó',
        hecho: insumos.length > deEjemplo.length || (yaBorro && insumos.length > 0),
      },
      {
        id: 'recetas',
        titulo: 'Cargar tus recetas',
        detalle: `${conReceta} de ${productos.length} productos tienen receta (así se calcula cuánto cuesta fabricarlos)`,
        hecho: recetas.length > 0 && conReceta > 0,
      },
      {
        id: 'productos',
        titulo: 'Revisar productos, precios y fotos',
        detalle: sinFoto.length
          ? `Sin foto: ${sinFoto
              .slice(0, 3)
              .map((p) => p.nombre)
              .join(', ')}${sinFoto.length > 3 ? ` y ${sinFoto.length - 3} más` : ''}. Las fotos se cargan desde el panel de la web`
          : 'Todos tienen foto. Revisá que los precios estén bien',
        hecho: productos.length > 0 && !sinFoto.length,
      },
      {
        id: 'vencimientos',
        titulo: 'Cuántos días dura cada producto',
        detalle: sinVence.length
          ? `Falta en ${n(sinVence.length, 'producto', 'productos')}. Así te avisa lo que está por vencer`
          : 'Listo: se avisan los vencimientos',
        hecho: productos.length > 0 && !sinVence.length,
      },
      {
        id: 'claves',
        titulo: 'Cambiar las claves de prueba',
        detalle: this.sesion.clavesDeFabrica()
          ? 'Todavía son 1234 y 0000: cambialas para que nadie más pueda entrar'
          : 'Listo: las claves ya no son las de prueba',
        hecho: !this.sesion.clavesDeFabrica(),
      },
    ];
  });

  readonly hechos = computed(() => this.pasos().filter((p) => p.hecho).length);
  /** "3 de 6 pasos" */
  readonly progreso = computed(() => `${this.hechos()} de ${this.pasos().length} pasos`);
}
