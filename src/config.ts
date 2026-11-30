// Configuración de Firebase.
// Pega aquí los datos de "Configuración del SDK" de tu proyecto (Firebase console → ⚙ → Configuración del proyecto → Tus apps → Web).
// Estas claves NO son secretas en una web pública; la seguridad la dan las reglas (database.rules.json).
// Mientras apiKey esté vacío, el juego corre en MODO LOCAL (pestañas del mismo navegador se ven entre sí).
export const firebaseConfig = {
  apiKey: '',
  authDomain: '',
  databaseURL: '',
  projectId: '',
  appId: '',
};

export const LOCAL_MODE = !firebaseConfig.apiKey;
// En modo local, estos son el código de campaña y la contraseña del DM de prueba.
export const LOCAL_CAMPAIGN_CODE = 'NOX';
export const LOCAL_DM_PASSWORD = 'dm';
