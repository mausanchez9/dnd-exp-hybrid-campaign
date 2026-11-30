# Guía de la Fase 0 · GitHub + Firebase

Estado al 29 nov 2026: **el código de la Fase 0 ya está hecho** y probado en modo local (dos jugadores en el mismo tablero, se ven y caminan sincronizados). Falta conectarlo a internet con tus cuentas.

## Qué hace la Fase 0
- Pantalla de acceso: nombre (CALLSIGN), código de campaña y, opcional, contraseña de DM.
- Tablero del bloque C con rejilla hexagonal: clic para caminar (busca ruta, esquiva cajas, barriles y casilleros).
- Todos los conectados se ven moverse en vivo, con su nombre encima (el DM en dorado).
- La bitácora de la barra muestra quién entra y quién está en línea.
- Los botones INV, MENU, SKILLS, MAP, CHAR y STN ya responden, pero aún dicen "not wired yet".

## Paso 1 · GitHub (5 min)
1. Crea una cuenta en github.com (gratis).
2. Crea un repositorio **público** (este es `dnd-exp-hybrid-campaign`; GitHub Pages gratis solo funciona con repos públicos).
3. Avísale a Claude: él conecta el repositorio a la sesión y sube el código.
4. En el repo: **Settings → Pages → Source: GitHub Actions**. Cada vez que se suba código, el sitio se publica solo en `https://mausanchez9.github.io/dnd-exp-hybrid-campaign/`.

> **Spoilers:** como el repo es público, cualquiera puede leer su contenido. Por eso **nada secreto va en el código**: mapas futuros, diálogos con giros, el arco y las notas del DM se guardan en Firebase, en la sección `dmOnly`, que solo el DM puede leer.

## Paso 2 · Firebase (10 min)
1. Entra a console.firebase.google.com con tu cuenta de Google → **Agregar proyecto** → nombre `nox-perpetua` (Google Analytics: no hace falta).
2. **Authentication → Comenzar → Método de acceso → Anónimo → Habilitar.**
3. **Realtime Database → Crear base de datos** → ubicación la que te ofrezca → empezar en **modo bloqueado**.
4. En **Realtime Database → Reglas**, borra todo y pega el contenido de `database.rules.json` (está en la carpeta del código). Publica.
5. En **Realtime Database → Datos**, crea a mano este nodo (botón `+`):
   ```
   secrets
     campaignCode: "EL-CODIGO-QUE-LES-DARAS"   (en MAYÚSCULAS)
     dmPassword:   "tu-contraseña-de-dm"
   ```
   Nadie puede leer `secrets` desde el sitio; las reglas solo lo usan para comprobar.
6. **⚙ Configuración del proyecto → Tus apps → icono Web `</>`** → registra la app (nombre `nox-web`, sin Hosting) → copia el bloque `firebaseConfig` y pásaselo a Claude. Esas claves no son secretas; la seguridad la dan las reglas.

## Paso 3 · Prueba con tus amigos
1. Claude pega la configuración, sube el código y GitHub publica el sitio.
2. Mándales el link y el código de campaña.
3. **Se termina la Fase 0 cuando los 6 entran al mismo sitio y se ven conectados.**

## Probar ahora mismo (sin cuentas)
Abre la versión de prueba (artefacto "NOX PERPETUA · Fase 0 (modo local)") en **dos pestañas del mismo navegador**: código `NOX`; para entrar como DM marca DM ACCESS y usa la contraseña `dm`. Las dos pestañas se ven entre sí.

## Lo que sigue (Fase 1)
- Que los personajes queden detrás de cajas y muros (ahora siempre se dibujan encima).
- Niebla de guerra y línea de visión por jugador.
- Importar la ficha del Inmate Registry al entrar.
- Más mapas de la prisión.
