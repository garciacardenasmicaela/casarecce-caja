export type Categoria = 'pastas' | 'freezados' | 'dulces';
export type MedioId = 'efectivo' | 'transferencia' | 'qr' | 'tarjeta';
export type Rol = 'dueno' | 'cajero';
export type Unidad = 'kg' | 'g' | 'l' | 'u';

/** Producto listo para vender (sorrentinos, tartas…). */
export interface Producto {
  id: string;
  nombre: string;
  categoria: Categoria;
  precio: number;
  stock: number;
  unidad: string; // caja, pote, torta…
  foto?: string;
  /** Cuántos días dura desde que se fabrica (vacío = no se controla el vencimiento). */
  diasVence?: number;
  /** false = no aparece en la web (por ejemplo, mientras no tiene precio). */
  enWeb: boolean;
  /** Cuántas planchas o unidades sueltas lleva una caja (para armar cajas con el remanente). */
  porCaja?: number;
  /** Cómo se cuenta lo que sobra suelto. */
  suelto: 'unidad' | 'plancha';
  /** Lo que sobró suelto de las producciones (planchas o unidades). */
  remanente: number;
}

/** Un pedido de la web que todavía no se retiró (su stock está reservado). */
export interface PedidoWeb {
  id: string;
  numero: string;
  nombre: string;
  total: number;
  t: number;
  reservado: boolean;
  items: { nombre: string; cantidad: number }[];
  reserva: { producto_id: string; cantidad: number }[];
}

/** Un día de producción: se inicia, se fabrica y se termina. */
export interface Jornada {
  id: string;
  dia: string; // AAAA-MM-DD
  inicio: number;
  fin?: number;
  notas: string;
}

/** Mercadería para cocinar (harina, huevos…). */
export interface Insumo {
  id: string;
  nombre: string;
  unidad: Unidad;
  stock: number;
  costo: number; // lo que cuesta 1 kg, 1 litro o 1 unidad
  min: number; // avisar cuando quede menos de esto
}

/**
 * Una receta: qué lleva una tanda y cuánto rinde.
 * Hace un producto para vender (prod) o una preparación propia que se guarda como mercadería
 * (ins: masa, salsa fileto…), que después se usa en otras recetas.
 */
export interface Receta {
  id: string;
  prod?: string; // id del producto
  ins?: string; // id de la mercadería que fabrica (preparación propia)
  rinde: number; // unidades del producto, o kg / l / u de la preparación
  ing: [insumoId: string, cantidad: number][];
}

/** Un pago de una venta. base = lo que vale sin recargo; monto = lo que pagó. */
export interface Pago {
  medio: MedioId;
  base: number;
  monto: number;
}

export interface ItemVenta {
  pid: string;
  nombre?: string; // se guarda por si después se borra el producto
  cant: number;
  precio: number;
  costoU: number; // costo de fabricar 1 al momento de vender
}

export type TipoEvento = 'venta' | 'cobro' | 'prod' | 'compra' | 'imprevisto' | 'merma';

/** Lo que tienen todos los movimientos: cuándo pasó y quién lo hizo. */
interface EventoBase {
  t: number;
  user?: Rol | 'sistema';
}

/** Una venta (puede ser una seña, con saldo a cobrar). */
export interface EventoVenta extends EventoBase {
  tipo: 'venta';
  id: string;
  items: ItemVenta[];
  medio: MedioId; // medio del primer pago
  desc: number; // descuento (%)
  sub: number; // productos, sin descuento ni recargo
  total: number;
  pagos: Pago[];
  origen: 'local' | 'web';
  saldo?: number;
  cliente?: string;
  saldada?: number;
  anulada?: { t: number; user: Rol | null; motivo: string };
  /** Venta hecha sin internet que todavía no llegó a la base. */
  pendiente?: boolean;
}

/** El cobro del saldo de una seña. */
export interface EventoCobro extends EventoBase {
  tipo: 'cobro';
  id: string;
  ref: string; // id de la venta
  cliente: string;
  pagos: Pago[];
  extra: number; // recargo cobrado
}

/** Una producción con receta. */
export interface EventoProd extends EventoBase {
  tipo: 'prod';
  rec: string;
  prod: string;
  /** Si fue una preparación propia (masa, salsa…), la mercadería que se fabricó. */
  ins?: string;
  /** Nombre guardado del producto (por si después se borra). */
  nombre: string;
  /** Lo que salió de verdad (lo que dio la máquina). */
  unidades: number;
  /** Lo que se puso a hacer (si es distinto de lo que salió). */
  esperado?: number;
  /** Planchas o unidades sueltas que sobraron. */
  remanente?: number;
  costo: number;
}

/** Compra de mercadería. */
export interface EventoCompra extends EventoBase {
  tipo: 'compra';
  ins: string;
  nombre: string;
  unidad: string;
  cant: number;
  monto: number;
}

/** Mercadería que se perdió (se rompió, se venció…). */
export interface EventoImprevisto extends EventoBase {
  tipo: 'imprevisto';
  ins: string;
  nombre: string;
  unidad: string;
  cant: number;
  costo: number;
  motivo: string;
}

/** Productos terminados que se dieron de baja. */
export interface EventoMerma extends EventoBase {
  tipo: 'merma';
  prod: string;
  nombre: string;
  cant: number;
  costo: number;
  motivo: string;
}

/**
 * Todo lo que pasa queda guardado como un "evento" con fecha y hora.
 * Según `tipo`, TypeScript sabe qué campos tiene cada uno.
 */
export type Evento = EventoVenta | EventoCobro | EventoProd | EventoCompra | EventoImprevisto | EventoMerma;

/** Un evento de un tipo en particular. Ej: EventoDe<'venta'> */
export type EventoDe<T extends TipoEvento> = Extract<Evento, { tipo: T }>;

/** Para filtrar con tipos: eventos.filter(esTipo('venta')) devuelve EventoVenta[]. */
export const esTipo =
  <T extends TipoEvento>(tipo: T) =>
  (e: Evento): e is EventoDe<T> =>
    e.tipo === tipo;

export interface PorMedio {
  n: number; // cantidad de ventas
  m: number; // monto
}

/** Totales de un período (día, semana, mes, año). */
export interface Resumen {
  ventas: number;
  nVentas: number;
  web: number;
  produccion: number;
  imprevistos: number;
  compras: number;
  costoVendido: number;
  pendiente: number;
  ganancia: number;
  porProd: Record<string, { fab: number; costoFab: number; vend: number; ventas: number; costoVend: number }>;
}

export interface CierreDia extends Omit<Resumen, 'porProd'> {
  fecha: string;
  cerradoEn: number;
  ejecutadoEn: number;
  auto: boolean;
  porMedio: Record<MedioId, PorMedio>;
  unidadesProd: number;
  nMov: number;
  /** Efectivo retirado del cajón ese día (los cierres viejos no lo tienen). */
  retiros?: number;
}

/** Plata en efectivo que se sacó del cajón (por ejemplo, al terminar el turno de la mañana). */
export interface Retiro {
  id: string;
  t: number;
  monto: number;
  motivo: string;
  user: Rol;
}

export interface FotoStock {
  mercaderiaValor: number;
  mercaderiaItems: number;
  productosUnidades: number;
  productosValor: number;
}

export interface CierreAnio extends Omit<CierreDia, 'fecha'> {
  anio: number;
  porMes: { ventas: number; compras: number; ganancia: number }[];
  stock: FotoStock | null;
}

export interface Arqueo {
  contado: number;
  esperado: number;
  fondo: number;
  t: number;
  user: Rol | null;
}

export interface Configuracion {
  fondos: Record<string, number>; // 'aaaa-mm-dd' → fondo inicial
  arqueos: Record<string, Arqueo>;
  margen: number; // ganancia mínima que se quiere en las recetas (%)
  /** El dueño ya terminó la carga inicial guiada (Primeros pasos). */
  cargaLista: boolean;
}

export type CategoriaLog = 'venta' | 'anula' | 'precio' | 'stock' | 'acceso' | 'otro';

/** Registro de acciones: quién hizo qué y cuándo. */
export interface Accion {
  t: number;
  user: Rol | 'sistema';
  accion: string;
  detalle: string;
  cat: CategoriaLog;
}

export interface Medio {
  id: MedioId;
  nombre: string;
  icono: string;
  recargoPct: number; // recargo en % entero (10 = 10 %)
}

/** Productos vencidos o por vencer (lo calcula la base: se vende primero lo más viejo). */
export interface PorVencer {
  pid: string;
  nombre: string;
  unidades: number;
  fabricado: string; // 'aaaa-mm-dd'
  vence: string;
  dias: number; // negativo = ya venció
}

/** Aviso que se muestra en Inicio. */
export interface Aviso {
  tipo: '' | 'rojo' | 'ok';
  icono: string;
  html: string;
  boton?: { texto: string; ruta?: string; params?: Record<string, string>; accion?: () => void };
}

/** Un paso del tutorial de abajo de cada pantalla. */
export type PasoTutorial = [titulo: string, texto: string];

export const MEDIOS: Medio[] = [
  { id: 'efectivo', nombre: 'Efectivo', icono: 'efectivo', recargoPct: 0 },
  { id: 'transferencia', nombre: 'Transferencia', icono: 'transf', recargoPct: 0 },
  { id: 'qr', nombre: 'Mercado Pago / QR', icono: 'qr', recargoPct: 0 },
  { id: 'tarjeta', nombre: 'Tarjeta', icono: 'tarjeta', recargoPct: 10 },
];
export const medio = (id: MedioId) => MEDIOS.find((m) => m.id === id)!;

export const CATEGORIAS: Record<Categoria, string> = {
  pastas: 'Pastas frescas',
  freezados: 'Freezados',
  dulces: 'Dulces y tortas',
};

export const ROLES: Record<Rol, string> = { dueno: 'Dueño', cajero: 'Cajero/a' };

/** Pantallas que puede ver cada rol. */
export const PERMISOS: Record<Rol, string[]> = {
  dueno: ['inicio', 'caja', 'stock', 'recetas', 'produccion', 'historial', 'metricas', 'mas', 'primeros-pasos'],
  cajero: ['inicio', 'caja'],
};

/** Billetes para tocar en "¿Con cuánto paga?". */
export const BILLETES = [1000, 2000, 5000, 10000, 20000, 50000];
/** Billetes para el arqueo. */
export const DENOMINACIONES = [20000, 10000, 2000, 1000, 500, 200, 100, 50, 20, 10];
