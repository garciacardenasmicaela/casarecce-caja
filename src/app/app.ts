import { Component } from '@angular/core';
import { Shell } from './layout/shell/shell';

/** Componente raíz: solo carga el marco de la aplicación. */
@Component({
  selector: 'app-root',
  imports: [Shell],
  template: '<app-shell />',
})
export class App {}
