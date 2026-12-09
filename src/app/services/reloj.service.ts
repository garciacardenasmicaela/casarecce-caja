import { Injectable, signal } from '@angular/core';

/** La hora actual, para el reloj de arriba y los saludos. Se actualiza cada 15 segundos. */
@Injectable({ providedIn: 'root' })
export class RelojService {
  readonly ahora = signal(new Date());

  constructor() {
    setInterval(() => this.ahora.set(new Date()), 15_000);
  }
}
