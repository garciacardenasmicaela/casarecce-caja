export const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
export const MESES = [
  'enero',
  'febrero',
  'marzo',
  'abril',
  'mayo',
  'junio',
  'julio',
  'agosto',
  'septiembre',
  'octubre',
  'noviembre',
  'diciembre',
];

export const dosCifras = (n: number) => String(n).padStart(2, '0');

/** "lunes 30 de noviembre de 2026" */
export const fechaLarga = (d: Date) => `${DIAS[d.getDay()]} ${d.getDate()} de ${MESES[d.getMonth()]} de ${d.getFullYear()}`;

/** "19:41" */
export const horaMinutos = (t: number | Date) => {
  const d = new Date(t);
  return `${dosCifras(d.getHours())}:${dosCifras(d.getMinutes())}`;
};

/** "30/11" */
export const diaMes = (t: number | Date) => {
  const d = new Date(t);
  return `${dosCifras(d.getDate())}/${dosCifras(d.getMonth() + 1)}`;
};

export const inicioDia = (d: Date | number) => {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  return x;
};
export const sumaDias = (d: Date, n: number) => {
  const x = new Date(d);
  x.setDate(x.getDate() + n);
  return x;
};
export const mismoDia = (a: Date | number, b: Date | number) => inicioDia(a).getTime() === inicioDia(b).getTime();

/** 'aaaa-mm-dd' (sirve como clave de cada día) */
export const isoDia = (d: Date) => `${d.getFullYear()}-${dosCifras(d.getMonth() + 1)}-${dosCifras(d.getDate())}`;
export const deIso = (t: string) => {
  const [y, m, d] = t.split('-').map(Number);
  return new Date(y, m - 1, d);
};

export const conMayuscula = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
