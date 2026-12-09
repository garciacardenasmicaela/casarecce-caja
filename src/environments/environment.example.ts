// Conexión con Supabase (el mismo proyecto que la web).
// La URL y la "publishable key" son públicas: van en el navegador y están protegidas por las reglas (RLS) de la base.
// NUNCA poner acá la service_role key ni la contraseña de la base.
export const environment = {
  supabaseUrl: 'https://TU-PROYECTO.supabase.co',
  supabaseKey: 'TU_PUBLISHABLE_KEY',
};
