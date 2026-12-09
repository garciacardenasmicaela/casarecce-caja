import { Injectable, effect, signal } from '@angular/core';

const CLAVE = 'casarecce-caja-preferencias';
export const LETRAS: [tamano: string, nombre: string][] = [
  ['16px', 'Letra normal'],
  ['18.5px', 'Letra grande'],
  ['21px', 'Letra muy grande'],
];

interface Guardado {
  letra: number;
  menuChico: boolean;
  tutorialCerrado: boolean;
}

/** Ajustes de pantalla que elige cada persona: tamaño de letra, menú chico, tutorial abierto. */
@Injectable({ providedIn: 'root' })
export class PreferenciasService {
  private readonly inicial = this.leer();

  readonly letra = signal(this.inicial.letra);
  readonly menuChico = signal(this.inicial.menuChico);
  readonly tutorialCerrado = signal(this.inicial.tutorialCerrado);
  readonly pantallaCompleta = signal(false);

  constructor() {
    effect(() => {
      document.documentElement.style.fontSize = LETRAS[this.letra()]?.[0] ?? '16px';
      this.guardar({ letra: this.letra(), menuChico: this.menuChico(), tutorialCerrado: this.tutorialCerrado() });
    });
    effect(() => document.body.classList.toggle('modo-caja', this.pantallaCompleta()));
    document.addEventListener('fullscreenchange', () => {
      if (!document.fullscreenElement) this.pantallaCompleta.set(false);
    });
  }

  nombreLetra(): string {
    return LETRAS[this.letra()][1];
  }

  cambiarLetra(): void {
    this.letra.update((l) => (l + 1) % LETRAS.length);
  }

  alternarPantallaCompleta(): void {
    if (this.pantallaCompleta()) {
      document.exitFullscreen?.().catch(() => undefined);
      this.pantallaCompleta.set(false);
    } else {
      document.documentElement.requestFullscreen?.().catch(() => undefined);
      this.pantallaCompleta.set(true);
    }
  }

  private leer(): Guardado {
    try {
      return { letra: 0, menuChico: false, tutorialCerrado: false, ...JSON.parse(localStorage.getItem(CLAVE) ?? '{}') };
    } catch {
      return { letra: 0, menuChico: false, tutorialCerrado: false };
    }
  }

  private guardar(g: Guardado): void {
    try {
      localStorage.setItem(CLAVE, JSON.stringify(g));
    } catch {
      /* sin lugar para guardar */
    }
  }
}
