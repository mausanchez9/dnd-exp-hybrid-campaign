# Review · Fases 1, 2 y 3 (30 nov 2026)

Todo corre en el sitio: https://mausanchez9.github.io/dnd-exp-hybrid-campaign/ (modo local: código `NOX`, contraseña de DM `dm`). Para jugar con varios a la vez sin Firebase: abre varias pestañas del mismo navegador, una como DM y otras como reclusos.

## Cómo probarlo en 5 minutos
1. Pestaña 1: entra como DM (marca DM ACCESS). Pestaña 2: entra con otro nombre como recluso.
2. El recluso aparece **dentro de su celda**. Desde la pestaña del DM, haz clic en la reja de esa celda para abrirla (las celdas solo las abre el DM, o el recluso hackeando DC 15).
3. Con el recluso: sal al pasillo, haz clic en la **caja de suministros**, TAKE ALL, ábrelo con **I** y arrastra cosas.
4. Haz clic en un **guardia** para empezar el combate. El DM controla a los enemigos desde la lista **UNITS**: selecciona con clic izquierdo o TAB, y con **clic derecho** mueve o ataca. También puede prender la IA.
5. Cruza la puerta oeste a la **sala de guardias** y de ahí al **hangar** (necesita la tarjeta del sargento Brann o hackear DC 15).

## Qué hay

### Fase 1 · Tablero
- **3 mapas** renderizados con el método Fallout: Bloque C (5 celdas, pasillo), Sala de guardias con armería enjaulada, Hangar con la MLR-7. Se conectan por puertas.
- **Los personajes quedan detrás de rejas, cajas y paredes** (cada objeto es una capa recortada del render y se ordena por profundidad).
- **Niebla de guerra y línea de visión** por jugador: visible / explorado (gris) / desconocido (negro). Las paredes y puertas cerradas tapan la vista; las rejas no. El DM ve todo (puede activar la vista del jugador).
- **Puertas**: clic abre; con la puerta abierta, clic camina a través; Shift+clic la cierra. Puertas con llave: tarjeta en el inventario o hackeo.
- **Cámara** que sigue a tu personaje; flechas/WASD para mirar; C para recentrar.
- **Ficha**: al entrar se puede pegar el texto del Inmate Registry (botón Copiar) y el juego lee atributos, habilidades, Vida, Defensa, Iniciativa, Carga y rasgos. También desde CHAR → IMPORT.

### Fase 2 · Inventario
- Rejillas tipo Tarkov: **bolsillos 4×2** (todos), **mochila** según la que equipes (bolsa de guardia 6×4, Hauler 8×6), contenedores 8×6.
- Arrastrar, **rotar con R o clic derecho** mientras arrastras, apilar munición, doble clic para usar/equipar.
- **Ranuras**: principal, secundaria, cuerpo a cuerpo, armadura, espalda, 4 accesos rápidos (teclas 1–4).
- **Contenedores compartidos**: lo que saca un jugador desaparece para los demás. Cuerpos de enemigos se pueden saquear.
- **Stats en vivo**: arma, % de impacto contra Defensa 12, daño, AP, carga. Al pasar el mouse sobre un arma ves cómo cambiaría tu %.
- Peso: sobrecargado camina lento y gasta doble AP; al doble del máximo no se mueve.
- 17 objetos de la sesión 0 (pistola, revólver, rifle de Brann, porra eléctrica, munición, botiquín, estimulante, jeringa, granada, 2 tarjetas, chaleco, traje de vacío, 2 mochilas).

### Fase 3 · Combate
- **Iniciativa** (d20 + Iniciativa) al empezar; la barra enciende el anillo de COMBAT y los focos de AP.
- **AP**: moverse 1 por hex (2 con pierna inutilizada o sobrecarga), disparar 3–4, apuntado +1, recargar 2, usar objeto 2 (rápido) o 4, abrir puerta 2. Los AP sobrantes dan Defensa extra (1 por cada 2).
- **Disparo estilo Fallout**: ventana con el % por zona (cabeza, torso, brazos, piernas) o disparo normal a zona al azar.
- **Cobertura** automática (+2) si hay un obstáculo pegado al objetivo en la línea de tiro. Línea de visión obligatoria.
- **Daño por zona**, crítico con 20 (doble), pifia con 1 (pierdes los AP), cabeza ×1.5, armadura resta por zona.
- **Sangrado**, **aturdimiento** (porra y dron con 18+), **muerte** (una vida).
- **Dado d20 animado** en pantalla para todos + registro en la bitácora. El DM puede tirar en **secreto**.
- **Enemigos**: 3 guardias (2 con pistola, 1 con porra), el dron y el **sargento Brann, que entra por la puerta oeste en la ronda 4**. Los controla el DM a mano (clic) o la IA.
- Granadas (2d6 al hex y alrededor), recargar (R o clic en la ventana del arma), fin de turno (ESPACIO o el botón rojo).

### Consola del DM (botón MENU)
Iniciar/terminar combate, IA enemiga, tiradas secretas, niebla, siguiente turno, vida de cada enemigo (+/−), ver la vida de los reclusos, invocar a Brann, reiniciar el mundo.

## Decisiones que tomé por mi cuenta (para revisar)
1. **Vida por zona**: en vez de repartir la Vida en zonas (la cabeza quedaba en ~2 de vida), hay **una sola Vida**; cada zona acumula el daño que recibe y **se inutiliza al llegar a la mitad de la Vida máxima** (brazos: −4 al ataque; piernas: doble AP para moverse). La cabeza recibe ×1.5.
2. **Puntería de las armas**: pistola +1, rifle +2, porra +1, revólver 0, puños −1, para que equiparse cambie el %.
3. **Prisioneros arrancan sin mochila**: solo bolsillos 4×2. Las mochilas están en los casilleros y la armería.
4. **Celdas**: solo las abre el DM (o hackeo DC 15).
5. **Sin DM conectado** la IA enemiga se activa sola, para poder probar.

## Lo que falta o está flojo
- **Personajes**: todos son el mismo maniquí (esperando las referencias de los jugadores). Guardias y Brann solo cambian de color.
- **Sonido**: nada todavía.
- **Diálogos** y el panel completo del DM son la Fase 4.
- **Firebase**: el juego en línea entre casas aún no está conectado (10 min cuando quieras).
- Supervivencia (hambre, sed, O2…), XP y perks: fases posteriores.
- El dron es una esfera; las ventanas del hangar se ven claras.

## Preguntas para el review
1. ¿Se siente bien el ritmo del combate (AP, % de impacto, daño)? ¿Muy letal?
2. ¿La regla de vida por zona (punto 1) te convence o prefieres otra?
3. ¿El inventario se maneja cómodo con el mouse?
4. ¿Qué es lo siguiente: diálogos y panel del DM (Fase 4), personajes, sonido, o conectar Firebase y probar con los amigos?

## Cambios tras la primera prueba (30 nov)
- **Muerte:** la animación de muerte ya no la reemplaza la de golpe.
- **Colisiones:** ya no se camina dentro de paredes, muebles ni de una celda a otra; nadie termina encima de otro; las cajas se pueden clicar en todo su volumen.
- **Dificultad:** enemigos de nivel novato para la introducción. Simulado: con 5 reclusos ganan casi siempre y muere alguien ~2% de las veces (antes ~79%).
- **DM:** lista UNITS, claves G1/G2/D1, clic derecho para mover y atacar.
- **Auditoría:** 23 hallazgos corregidos; el más grave restaba los AP dos veces (los reclusos caminaban la mitad). Detalle en la carpeta de la campaña: `08-juego-web/06-auditoria-y-ajustes.md`.
