# Pruebas de punta a punta (Playwright)

Abren la caja en Chrome y la usan como una persona: entrar, cobrar, permisos, formularios, foco del teclado e historial.

## La primera vez

```bash
npm install --save-dev @playwright/test
npx playwright install chromium
```

## Correrlas

Hace falta una cuenta habilitada en `caja_cuentas` (mejor una de prueba, no la del local):

```bash
E2E_EMAIL=... E2E_PASSWORD=... E2E_PIN_DUENO=... E2E_PIN_CAJERO=... npm run e2e
```

- Sin `E2E_ESCRIBIR=1` **no se guarda nada** en la base: se arma la venta y se borra.
- Con `E2E_ESCRIBIR=1` también se prueba vender, anular y vender sin internet (quedan ventas anuladas en el registro).
- Si `npm start` ya está corriendo, lo usa; si no, lo levanta solo.
