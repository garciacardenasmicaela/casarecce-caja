// Antes de compilar en el servidor (Vercel): arma src/environments/environment.ts con las
// variables SUPABASE_URL y SUPABASE_KEY. En la compu de desarrollo el archivo ya existe y no se toca.
// La URL y la publishable key son públicas (van en el navegador); la base se protege con RLS.
import { existsSync, writeFileSync } from 'node:fs';

const destino = 'src/environments/environment.ts';
const url = process.env.SUPABASE_URL;
const key = process.env.SUPABASE_KEY;

if (url && key) {
  writeFileSync(
    destino,
    `export const environment = {\n  supabaseUrl: ${JSON.stringify(url)},\n  supabaseKey: ${JSON.stringify(key)},\n};\n`,
  );
  console.log('environment.ts creado con las variables del servidor');
} else if (!existsSync(destino)) {
  console.error('Falta src/environments/environment.ts o las variables SUPABASE_URL y SUPABASE_KEY');
  process.exit(1);
}
