import { Page, expect } from '@playwright/test';

export const CUENTA = {
  email: process.env['E2E_EMAIL'] ?? '',
  clave: process.env['E2E_PASSWORD'] ?? '',
  pinDueno: process.env['E2E_PIN_DUENO'] ?? '',
  pinCajero: process.env['E2E_PIN_CAJERO'] ?? '',
};
/** Las pruebas que guardan ventas de verdad solo corren si se pide (E2E_ESCRIBIR=1). */
export const ESCRIBIR = process.env['E2E_ESCRIBIR'] === '1';
export const faltaCuenta = !CUENTA.email || !CUENTA.clave || !CUENTA.pinDueno;

/** Conecta la computadora (si hace falta) y entra con el PIN del rol. */
export async function entrar(page: Page, rol: 'dueno' | 'cajero' = 'dueno'): Promise<void> {
  await page.goto('/inicio');
  const conectar = page.getByRole('heading', { name: 'Conectar esta computadora' });
  const quien = page.getByText('¿Quién va a usar el sistema?');
  await expect(conectar.or(quien).or(page.locator('#nav'))).toBeVisible();
  if (await page.locator('#nav').isVisible()) return;
  if (await conectar.isVisible()) {
    await page.getByLabel('Email').fill(CUENTA.email);
    await page.getByLabel('Contraseña').fill(CUENTA.clave);
    await page.getByRole('button', { name: 'Conectar' }).click();
  }
  await page.getByRole('button', { name: rol === 'dueno' ? 'Soy el dueño' : 'Soy cajero/a' }).click();
  await tocarPin(page, rol === 'dueno' ? CUENTA.pinDueno : CUENTA.pinCajero);
  await expect(page.locator('#nav')).toBeVisible();
  // El aviso del cierre automático puede aparecer al entrar
  const entendido = page.getByRole('button', { name: 'Entendido' });
  if (await entendido.isVisible().catch(() => false)) await entendido.click();
}

export async function tocarPin(page: Page, pin: string): Promise<void> {
  for (const d of pin) await page.getByRole('button', { name: d, exact: true }).click();
}

/** Sale del rol (vuelve a "¿Quién va a usar el sistema?"). */
export async function salir(page: Page): Promise<void> {
  await page.getByRole('button', { name: /Cambiar usuario/ }).click();
}

/** Agrega al ticket el primer producto que tenga stock y devuelve su precio. */
export async function agregarProductoConStock(page: Page): Promise<number> {
  const tarjeta = page.locator('button[app-tarjeta-producto]:not([disabled])').first();
  const precio = Number((await tarjeta.locator('.pre').innerText()).replace(/\D/g, ''));
  await tarjeta.locator('.pm-b').last().click();
  return precio;
}

export const pesos = (n: number) => '$ ' + n.toLocaleString('es-AR');
