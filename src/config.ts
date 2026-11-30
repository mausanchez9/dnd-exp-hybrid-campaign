// Configuración de Firebase.
// Pega aquí los datos de "Configuración del SDK" de tu proyecto (Firebase console → ⚙ → Configuración del proyecto → Tus apps → Web).
// Estas claves NO son secretas en una web pública; la seguridad la dan las reglas (database.rules.json).
// Mientras apiKey esté vacío, el juego corre en MODO LOCAL (pestañas del mismo navegador se ven entre sí).
export const firebaseConfig = {
  apiKey: 'AIzaSyAtro7ntIiett9Ob4am5PVX5V9PRmaU740',
  authDomain: 'nox-perpetua.firebaseapp.com',
  databaseURL: 'https://nox-perpetua-default-rtdb.firebaseio.com',
  projectId: 'nox-perpetua',
  storageBucket: 'nox-perpetua.firebasestorage.app',
  messagingSenderId: '286905685140',
  appId: '1:286905685140:web:33f05e0e166ce8ad1bd081',
};

// ?local en la dirección fuerza el modo local (pruebas sin servidor)
export const LOCAL_MODE = !firebaseConfig.apiKey || new URLSearchParams(location.search).has('local');
// En modo local, estos son el código de campaña y la contraseña del DM de prueba.
export const LOCAL_CAMPAIGN_CODE = 'NOX';
export const LOCAL_DM_PASSWORD = 'dm';
