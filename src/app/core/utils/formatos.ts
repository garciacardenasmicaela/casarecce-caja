const nfmt = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 2 });
const pesosFmt = new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', maximumFractionDigits: 0 });

/** $ 9.200 */
export const pesos = (n: number) => pesosFmt.format(Math.round(n || 0));

/** 1,5 */
export const numero = (n: number) => nfmt.format(n);

/** Muestra una cantidad con la unidad más natural: 0,25 kg → "250 g". */
export function cantTxt(q: number, u: string): string {
  if (u === 'kg' && Math.abs(q) < 1 && q !== 0) return `${nfmt.format(Math.round(q * 1000))} g`;
  if (u === 'l' && Math.abs(q) < 1 && q !== 0) return `${nfmt.format(Math.round(q * 1000))} ml`;
  return `${nfmt.format(q)} ${u === 'u' ? 'unid.' : u}`;
}

/** Lee lo que escribe la persona: "1,5", "1.5", "30.000" (treinta mil) o "1.500,5". */
export function num(s: unknown): number {
  let t = String(s ?? '')
    .trim()
    .replace(/\s/g, '')
    .replace(/\$/g, '');
  if (t.includes(',')) t = t.replace(/\./g, '').replace(',', '.');
  else if (/^\d{1,3}(\.\d{3})+$/.test(t)) t = t.replace(/\./g, '');
  else if ((t.match(/\./g) || []).length > 1) t = t.replace(/\./g, '');
  if (t === '') return NaN;
  const n = Number(t);
  return Number.isFinite(n) ? n : NaN;
}

/** Evita que un texto escrito por alguien se interprete como HTML. */
export const esc = (s: string) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

/** "4 h 05 min" o "35 min" */
export function restan(ms: number): string {
  const m = Math.max(0, Math.ceil(ms / 60000));
  const h = Math.floor(m / 60);
  return h ? `${h} h ${String(m % 60).padStart(2, '0')} min` : `${m} min`;
}

/** Descarga un archivo generado en el navegador. */
export function descargar(nombre: string, contenido: string, tipo: string): void {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([contenido], { type: tipo }));
  a.download = nombre;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1500);
}

/** Imprime solo un pedazo de la pantalla (un ticket, la lista de compras). */
export function imprimirElemento(el: HTMLElement | null): void {
  if (!el) return;
  el.classList.add('print-target');
  document.body.classList.add('imprimiendo');
  const fin = () => {
    document.body.classList.remove('imprimiendo');
    el.classList.remove('print-target');
    window.removeEventListener('afterprint', fin);
  };
  window.addEventListener('afterprint', fin);
  window.print();
  setTimeout(fin, 1500);
}

/** Achica una foto a 360 px para guardarla liviana. */
export function redimensionar(file: File): Promise<string> {
  return new Promise((res, rej) => {
    const fr = new FileReader();
    fr.onerror = rej;
    fr.onload = () => {
      const im = new Image();
      im.onerror = rej;
      im.onload = () => {
        const k = Math.min(1, 360 / Math.max(im.width, im.height));
        const c = document.createElement('canvas');
        c.width = Math.round(im.width * k);
        c.height = Math.round(im.height * k);
        c.getContext('2d')!.drawImage(im, 0, 0, c.width, c.height);
        res(c.toDataURL('image/jpeg', 0.8));
      };
      im.src = fr.result as string;
    };
    fr.readAsDataURL(file);
  });
}

/** Número de WhatsApp argentino: "381 555 1234" → "5493815551234". */
export function telAR(t: string): string {
  let n = String(t).replace(/\D/g, '').replace(/^0+/, '');
  if (!n) return '';
  if (n.startsWith('54')) n = n.slice(2);
  if (n.startsWith('9')) n = n.slice(1);
  return '549' + n;
}

/** Plural de una unidad de venta: caja → cajas, unidad → unidades. */
export function plural(unidad: string, n = 2): string {
  if (n === 1 || !unidad) return unidad;
  return /[aeiouáéó]$/i.test(unidad) ? unidad + 's' : unidad + 'es';
}
