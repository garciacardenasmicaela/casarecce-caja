import { expect, test } from '@playwright/test';
import { ESCRIBIR, agregarProductoConStock, entrar, faltaCuenta, pesos, salir } from './ayuda';

test.skip(faltaCuenta, 'Faltan E2E_EMAIL, E2E_PASSWORD y E2E_PIN_DUENO (ver e2e/README.md)');

test.describe('Cobrar', () => {
  test.beforeEach(async ({ page }) => {
    await entrar(page, 'dueno');
    await page.locator('#nav').getByRole('button', { name: 'Caja' }).click();
  });

  test('con tarjeta suma el 10 % de recargo', async ({ page }) => {
    const precio = await agregarProductoConStock(page);
    await page.getByRole('button', { name: /^Tarjeta/ }).click();
    await expect(page.getByText('Recargo por tarjeta')).toBeVisible();
    await expect(
      page.getByRole('button', { name: new RegExp('COBRAR ' + pesos(Math.round((precio * 110) / 100)).replace('$', '\\$')) }),
    ).toBeVisible();
    await page.getByRole('button', { name: 'Empezar de nuevo' }).click();
  });

  test('en efectivo muestra el vuelto', async ({ page }) => {
    const precio = await agregarProductoConStock(page);
    const paga = Math.ceil(precio / 1000) * 1000 + 1000;
    await page.getByLabel(/Con cuánto paga/i).fill(String(paga));
    await expect(page.getByText(pesos(paga - precio)).first()).toBeVisible();
    await page.getByRole('button', { name: 'Empezar de nuevo' }).click();
  });

  test('vender y anular (solo con E2E_ESCRIBIR=1)', async ({ page }) => {
    test.skip(!ESCRIBIR, 'Guarda una venta de verdad: activar con E2E_ESCRIBIR=1');
    await agregarProductoConStock(page);
    await page.getByRole('button', { name: /^COBRAR/ }).click();
    await expect(page.getByText(/Venta cobrada/)).toBeVisible();
    await page
      .getByRole('tab', { name: /Ventas de hoy/ })
      .or(page.getByRole('button', { name: /Ventas de hoy/ }))
      .first()
      .click();
    await page.getByRole('button', { name: 'Anular' }).first().click();
    await page.getByRole('button', { name: 'Sí, anular' }).click();
    await expect(page.getByText(/Venta anulada/)).toBeVisible();
  });

  test('cobrar sin confirmación y Deshacer al momento (solo con E2E_ESCRIBIR=1)', async ({ page }) => {
    test.skip(!ESCRIBIR, 'Guarda una venta de verdad: activar con E2E_ESCRIBIR=1');
    await agregarProductoConStock(page);
    await page.getByRole('button', { name: /^COBRAR/ }).click();
    await page.getByRole('button', { name: 'Deshacer' }).click();
    await expect(page.getByText(/Venta deshecha/)).toBeVisible();
    await expect(page.getByRole('button', { name: /^COBRAR/ })).toBeVisible(); // la venta volvió a quedar armada
    await page.getByRole('button', { name: 'Empezar de nuevo' }).click();
  });

  test('sin internet la venta queda guardada y se manda sola al volver (solo con E2E_ESCRIBIR=1)', async ({ page, context }) => {
    test.skip(!ESCRIBIR, 'Guarda una venta de verdad: activar con E2E_ESCRIBIR=1');
    await agregarProductoConStock(page);
    await context.setOffline(true);
    await page.getByRole('button', { name: /^COBRAR/ }).click();
    await expect(page.getByText(/Sin internet: la venta/)).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText(/Hay 1 venta sin enviar/)).toBeVisible();
    await context.setOffline(false);
    await expect(page.getByText(/sin enviar/)).toBeHidden({ timeout: 45_000 });
  });
});

test.describe('Permisos', () => {
  test('el cajero no ve Stock, Recetas ni Historial', async ({ page }) => {
    test.skip(!process.env['E2E_PIN_CAJERO'], 'Falta E2E_PIN_CAJERO');
    await entrar(page, 'cajero');
    const menu = page.locator('#nav');
    await expect(menu.getByRole('button', { name: 'Caja' })).toBeVisible();
    for (const p of ['Stock', 'Recetas', 'Historial']) await expect(menu.getByRole('button', { name: p })).toHaveCount(0);
    await page.goto('/stock');
    await expect(page).toHaveURL(/\/inicio/);
    await salir(page);
  });

  test('al recargar la página se queda en la misma pantalla', async ({ page }) => {
    await entrar(page, 'dueno');
    await page.goto('/stock');
    await expect(page).toHaveURL(/\/stock/);
  });
});

test.describe('Formularios y accesibilidad', () => {
  test.beforeEach(async ({ page }) => {
    await entrar(page, 'dueno');
    await page.locator('#nav').getByRole('button', { name: 'Stock' }).click();
    await page.getByRole('button', { name: /Agregar mercadería/ }).click();
  });

  test('los errores aparecen junto a cada campo y el cursor va al primero', async ({ page }) => {
    const ventana = page.getByRole('dialog');
    await ventana.getByRole('button', { name: 'Guardar' }).click();
    await expect(ventana.getByText('Poné el nombre')).toBeVisible();
    await expect(ventana.getByText(/Poné cuánto tenés/)).toBeVisible();
    await expect(ventana.getByLabel('Nombre')).toBeFocused();
    await ventana.getByLabel('Cantidad que tenés').fill('abc');
    await expect(ventana.getByText(/Escribí solo números/)).toBeVisible();
  });

  test('Tab no se escapa de la ventana y al cerrar vuelve el foco al botón', async ({ page }) => {
    const ventana = page.getByRole('dialog');
    await expect(ventana).toHaveAccessibleName(/Agregar mercadería/);
    for (let i = 0; i < 15; i++) {
      await page.keyboard.press('Tab');
      expect(await ventana.evaluate((v) => v.contains(document.activeElement))).toBe(true);
    }
    await page.keyboard.press('Shift+Tab');
    expect(await ventana.evaluate((v) => v.contains(document.activeElement))).toBe(true);
    await page.keyboard.press('Escape');
    await expect(ventana).toBeHidden();
    await expect(page.getByRole('button', { name: /Agregar mercadería/ })).toBeFocused();
  });
});

test.describe('Historial', () => {
  test('cambia de período y pide los movimientos al servidor', async ({ page }) => {
    await entrar(page, 'dueno');
    await page.locator('#nav').getByRole('button', { name: 'Historial' }).click();
    const pedidos: string[] = [];
    page.on('request', (r) => r.url().includes('/rest/v1/ventas') && pedidos.push(r.url()));
    await page.getByRole('button', { name: 'Mes' }).click();
    await expect.poll(() => pedidos.some((u) => /creada=gte\./.test(u) && /creada=lt\./.test(u))).toBe(true);
  });
});
