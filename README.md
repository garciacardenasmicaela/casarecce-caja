# Casarecce Caja

**🇪🇸 Español** · [🇬🇧 English](#-english)

Sistema de caja, stock, recetas y producción para **Casarecce Dulces & Pastas** (Tucumán).
Pensado para personas mayores: letra grande, pocos pasos y avisos claros.

**Angular 20** (componentes standalone, signals, Reactive Forms) + **Supabase** (PostgreSQL con RLS y funciones en el servidor).
Comparte la base con la web de la tienda: los productos, precios y stock son los mismos.

> Proyecto real para un negocio familiar. Diseñado y desarrollado por [Micaela García Cárdenas](https://github.com/garciacardenasmicaela).

| Inicio                                                                            | Cobrar                                                                         |
| --------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| ![Inicio: botones grandes, números del día y avisos](docs/capturas/inicio.jpg)    | ![Cobrar: productos, venta y medios de pago](docs/capturas/cobrar.jpg)         |
| **Arqueo**                                                                        | **Día de producción**                                                          |
| ![Arqueo: contar el efectivo y retirar plata del cajón](docs/capturas/arqueo.jpg) | ![Producción: para cuánto alcanza la mercadería](docs/capturas/produccion.jpg) |

**Tecnologías:** Angular 20 · TypeScript · Supabase (PostgreSQL, RLS, pg_cron, pg_net) · IndexedDB · node:test · Playwright · ESLint · Prettier · GitHub Actions

## Qué hace

- **Cobrar sin confirmaciones**: después de cobrar aparece un botón grande **Deshacer** por unos segundos (la venta vuelve a quedar armada para corregirla).
- **Caja**: cobrar en efectivo (con vuelto), transferencia, QR o tarjeta (+10 %), con dos medios, con seña; descuentos con clave del dueño; tickets por WhatsApp.
- **Sin internet**: si se corta la conexión, la venta se guarda en la computadora (IndexedDB) y se manda sola cuando vuelve. Nunca se duplica.
- **Stock, recetas y producción**: costo por unidad, margen, precio sugerido y lista de compras. En el día de producción dice para cuánto alcanza la mercadería y cuánto cuesta.
- **Preparaciones propias**: masas y salsas con su receta; quedan como mercadería y, si no alcanzan al producir, se preparan en el momento. Su costo sale de su receta.
- **Retiros de efectivo**: se anota la plata que se saca del cajón (por ejemplo, al cambiar de turno); el arqueo y el cierre la descuentan.
- **Productos sin precio**: no se venden en la caja ni aparecen en la web hasta que se les pone precio.
- **Historial**: día, semana, mes o año, pedido al servidor por período, con una frase que compara ("Vas vendiendo 12 % más que a esta altura del mes pasado").
- **Vencimientos**: cuántos días dura cada producto; avisa lo vencido y lo que vence pronto (se supone que se vende primero lo más viejo).
- **Primeros pasos**: guía para cargar los datos reales y borrar los de ejemplo; cada paso se marca solo.
- **Resumen por WhatsApp**: todas las noches a las 21:00 le llega al dueño lo vendido, la ganancia, lo que falta comprar y lo que vence (CallMeBot).
- **Cierres automáticos**: la base cierra el día a las 00:01 (pg_cron), aunque no haya ninguna computadora prendida.
- **Seguridad**: claves de 4 números cifradas y verificadas en la base; el cajero no puede ver costos ni tocar precios (lo controlan las reglas de la base, no la pantalla).
- **Copias de seguridad**: todas las noches dentro de Supabase (7 días) y cifradas en GitHub Actions (30 días).

## Puesta en marcha

```bash
npm install
cp src/environments/environment.example.ts src/environments/environment.ts   # y completar URL y publishable key
npm start                                                                      # http://localhost:4200
```

La base se arma con los scripts de `supabase/migrations/` en orden (SQL Editor de Supabase).

## Recetario real

El recetario real del local (25 recetas, 7 de ellas preparaciones propias) se cargó directo en la base con un script que **no** está en el repositorio, porque son datos del negocio. El script queda en `supabase/datos/`, que Git ignora.

## Comandos

| Comando          | Qué hace                                                       |
| ---------------- | -------------------------------------------------------------- |
| `npm start`      | Levanta la caja en modo desarrollo                             |
| `npm run build`  | Compila para publicar                                          |
| `npm test`       | Pruebas unitarias (cuentas, store, cierres con fecha simulada) |
| `npm run e2e`    | Pruebas de punta a punta con Playwright (ver `e2e/README.md`)  |
| `npm run lint`   | Reglas de código y accesibilidad (ESLint + angular-eslint)     |
| `npm run format` | Da formato al código (Prettier)                                |

GitHub Actions corre formato, lint, pruebas y compilación en cada cambio (`.github/workflows/ci.yml`).

## Estructura

```
src/app/
  core/
    models.ts          Tipos (Evento separado por tipo: venta, cobro, prod, compra…)
    calculos.ts        Las cuentas, como funciones puras (venta, vuelto, seña, márgenes, totales)
    utils/             Dinero en pesos enteros, fechas, formatos, validadores
    guards/            Permisos por rol
  services/
    datos.service.ts   Store con signals: productos, mercadería, recetas, movimientos, cierres…
    historial.service  Pide al servidor el período que se mira
    cola.service.ts    Ventas sin internet (IndexedDB)
    caja.service.ts    La venta que se está armando y el cobro
  components/          Piezas reutilizables y ventanas (formularios)
  pages/               Una carpeta por pantalla
  layout/              Marco, conexión y elección de usuario
src/styles/            Estilos globales por tema (cada componente tiene además los suyos, encapsulados)
supabase/
  migrations/          Tablas, seguridad, funciones, cierres, ventas sin internet, copia diaria
  tests/               Pruebas de la base con PostgreSQL local
test/                  Pruebas unitarias (node:test, sin dependencias extra)
e2e/                   Pruebas de punta a punta (Playwright)
```

## Decisiones

- **La plata en pesos enteros**: los precios de Argentina no usan centavos. Todas las cuentas usan enteros y porcentajes enteros, con la misma fórmula en la pantalla y en la base (`core/utils/dinero.ts` y `con_recargo()` en SQL). En la base, `numeric` es exacto y hay restricciones que rechazan decimales.
- **La base decide**: precios, stock, recargo, descuento y permisos se vuelven a calcular en las funciones de PostgreSQL. La pantalla solo muestra.
- **Accesibilidad**: foco atrapado en las ventanas y devuelto al cerrar, errores junto a cada campo y anunciados, contraste AA en textos y bordes de campos.

---

## 🇬🇧 English

[🇪🇸 Español](#readme) · **🇬🇧 English**

Point of sale, stock, recipes and production system for **Casarecce Dulces & Pastas** (Tucumán).
Designed for older users: large text, few steps and clear messages.

**Angular 20** (standalone components, signals, Reactive Forms) + **Supabase** (PostgreSQL with RLS and server-side functions).
It shares the database with the store's website: products, prices and stock are the same.

> Real project for a family business. Designed and developed by [Micaela García Cárdenas](https://github.com/garciacardenasmicaela).

**Tech stack:** Angular 20 · TypeScript · Supabase (PostgreSQL, RLS, pg_cron, pg_net) · IndexedDB · node:test · Playwright · ESLint · Prettier · GitHub Actions

### Features

- **Checkout without confirmations**: after a sale, a large **Undo** button shows up for a few seconds (the sale is rebuilt so it can be fixed).
- **POS**: cash (with change), bank transfer, QR or card (+10%), split payments, deposits; discounts with the owner's PIN; receipts via WhatsApp.
- **Offline**: if the connection drops, the sale is saved on the computer (IndexedDB) and sent automatically when it comes back. It is never duplicated.
- **Stock, recipes and production**: unit cost, margin, suggested price and shopping list. On production day it shows how much can be made with the ingredients on hand and what it costs.
- **In-house preparations**: doughs and sauces with their own recipes; they are kept as ingredients and, if there isn't enough when producing, they are prepared on the spot. Their cost comes from their recipe.
- **Cash withdrawals**: money taken out of the drawer (for example, at shift change) is recorded; the cash count and the daily closing take it into account.
- **Products without a price**: they can't be sold at the POS and don't show up on the website until they get a price.
- **History**: day, week, month or year, requested from the server by period, with a comparison sentence ("You're selling 12% more than at this point last month").
- **Expiration dates**: shelf life per product; warns about expired items and items expiring soon (assuming older stock sells first).
- **First steps**: a guide to load real data and delete the sample data; each step is checked off automatically.
- **WhatsApp summary**: every night at 9:00 PM the owner gets sales, profit, what needs to be bought and what is about to expire (CallMeBot).
- **Automatic closings**: the database closes the day at 00:01 (pg_cron), even if no computer is on.
- **Security**: 4-digit PINs hashed and verified in the database; cashiers can't see costs or change prices (enforced by database rules, not the UI).
- **Backups**: every night inside Supabase (7 days) and encrypted in GitHub Actions (30 days).

### Getting started

```bash
npm install
cp src/environments/environment.example.ts src/environments/environment.ts   # then fill in the URL and publishable key
npm start                                                                      # http://localhost:4200
```

The database is built by running the scripts in `supabase/migrations/` in order (Supabase SQL Editor).

### Real recipe book

The shop's real recipe book (25 recipes, 7 of them in-house preparations) was loaded straight into the database with a script that is **not** in the repository, because it is business data. The script lives in `supabase/datos/`, which Git ignores.

### Commands

| Command          | What it does                                                    |
| ---------------- | --------------------------------------------------------------- |
| `npm start`      | Runs the POS in development mode                                |
| `npm run build`  | Builds for production                                           |
| `npm test`       | Unit tests (calculations, store, closings with a simulated date) |
| `npm run e2e`    | End-to-end tests with Playwright (see `e2e/README.md`)          |
| `npm run lint`   | Code and accessibility rules (ESLint + angular-eslint)          |
| `npm run format` | Formats the code (Prettier)                                     |

GitHub Actions runs formatting, lint, tests and the build on every change (`.github/workflows/ci.yml`).

### Project structure

```
src/app/
  core/
    models.ts          Types (events split by type: sale, payment, production, purchase…)
    calculos.ts        Calculations as pure functions (sale, change, deposit, margins, totals)
    utils/             Money in whole pesos, dates, formats, validators
    guards/            Role-based permissions
  services/
    datos.service.ts   Signals-based store: products, ingredients, recipes, transactions, closings…
    historial.service  Requests the period being viewed from the server
    cola.service.ts    Offline sales (IndexedDB)
    caja.service.ts    The sale being built and the payment
  components/          Reusable pieces and dialogs (forms)
  pages/               One folder per screen
  layout/              Shell, connection status and user selection
src/styles/            Global styles by topic (each component also has its own encapsulated styles)
supabase/
  migrations/          Tables, security, functions, closings, offline sales, daily backup
  tests/               Database tests with a local PostgreSQL
test/                  Unit tests (node:test, no extra dependencies)
e2e/                   End-to-end tests (Playwright)
```

### Design decisions

- **Money in whole pesos**: Argentine prices don't use cents. All calculations use integers and whole percentages, with the same formula in the UI and in the database (`core/utils/dinero.ts` and `con_recargo()` in SQL). In the database, `numeric` is exact and constraints reject decimals.
- **The database decides**: prices, stock, surcharge, discount and permissions are recalculated in PostgreSQL functions. The UI only displays them.
- **Accessibility**: focus is trapped in dialogs and returned on close, errors are shown next to each field and announced, and text and field borders meet AA contrast.
