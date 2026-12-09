import { Injectable, inject, signal } from '@angular/core';
import { Session } from '@supabase/supabase-js';
import { SupabaseService } from './supabase.service';

/**
 * La cuenta de Supabase con la que está conectada ESTA computadora del local.
 * Se conecta una sola vez (email y contraseña) y queda guardada.
 */
@Injectable({ providedIn: 'root' })
export class CuentaService {
  private readonly sb = inject(SupabaseService).client;

  /** undefined = revisando · null = sin conectar · Session = conectada */
  readonly sesion = signal<Session | null | undefined>(undefined);

  constructor() {
    this.sb.auth.getSession().then(({ data }) => this.sesion.set(data.session));
    this.sb.auth.onAuthStateChange((_evento, s) => this.sesion.set(s));
  }

  /** Devuelve un mensaje de error, o null si salió bien. */
  async conectar(email: string, clave: string): Promise<string | null> {
    const { error } = await this.sb.auth.signInWithPassword({ email: email.trim(), password: clave });
    if (!error) return null;
    if (/invalid login credentials/i.test(error.message)) return 'El email o la contraseña no son correctos';
    if (/email not confirmed/i.test(error.message)) return 'Falta confirmar el email de esta cuenta';
    return 'No se pudo conectar. Revisá internet e intentá de nuevo';
  }

  async desconectar(): Promise<void> {
    await this.sb.auth.signOut();
  }
}
