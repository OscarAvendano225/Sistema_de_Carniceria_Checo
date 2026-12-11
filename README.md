# Carnicería Checo

Aplicación web para consultar productos, horarios y avisos de la carnicería, armar una lista para WhatsApp y llevar el control de ventas e inventario. El proyecto tiene tres capas. El navegador presenta la interfaz, Java atiende las solicitudes y MySQL o MariaDB guarda los datos.

- [Instalación y arranque en Windows](#instalación-y-arranque-en-windows)
- [Guía de uso](#guía-de-uso)
- [Guía para desarrolladores](#guía-para-desarrolladores)
- [Diagnóstico y respaldo](#diagnóstico-y-respaldo)

## Instalación y arranque en Windows

| Necesitas | Para qué sirve |
| --- | --- |
| **JDK 17 o posterior** | Compila y ejecuta el servidor. Comprueba que funcionan `java -version` y `javac -version`. |
| **Apache Maven 3.9.x** | Compila el proyecto y descarga las bibliotecas que declara el `pom.xml`. Comprueba que funciona `mvn -v`. La primera compilación puede requerir internet. |
| **MySQL 8 o MariaDB de XAMPP** | Guarda productos, usuarios, horarios, ventas y los demás registros. El flujo local se ha probado con MariaDB de XAMPP. |
| **Un navegador moderno** | Abre el portal y las pantallas de trabajo. Chrome sirve para reproducir las comprobaciones de esta guía. |

Git se usa para clonar y versionar el repositorio. VS Code es un editor opcional. El navegador ejecuta JavaScript directamente y Bootstrap ya está incluido en `frontend-web/vendor/`. El arranque habitual requiere Java y el motor de base de datos.

### 1. Configura Java y Maven

Si instalaste Maven desde un ZIP, agrega al `Path` la carpeta `bin` donde está `mvn.cmd`. Por ejemplo, si el ejecutable se encuentra en `C:\apache-maven-3.9.16\bin\mvn.cmd`, agrega `C:\apache-maven-3.9.16\bin`. Basta configurarlo una vez en el `Path` del usuario o del sistema. Si necesitas ajustar `JAVA_HOME`, apunta a la carpeta raíz del **JDK**.

Después de cambiar las variables, abre una terminal nueva. Si usas la terminal integrada y VS Code ya estaba abierto, cierra todas sus ventanas y vuelve a abrirlo.

```powershell
java -version
javac -version
mvn -v
Get-Command mvn | Select-Object Source
```

### 2. Inicia y prepara la base de datos

1. En XAMPP, pulsa **Start** en el módulo **MySQL**. Esa instalación usa MariaDB. Activa **Apache** si vas a usar phpMyAdmin. Si tienes MySQL independiente, inicia ese servicio.
2. Para una instalación nueva, importa [`database/carniceria_checo.sql`](database/carniceria_checo.sql) con phpMyAdmin, Workbench o el cliente de la base. El script crea `carniceria_checo`, sus 14 tablas y datos de prueba. Si ya tienes la base, reutilízala.
3. Desde la raíz del repositorio, crea el archivo local de configuración si todavía falta.

   ```powershell
   if (!(Test-Path backend-java/db.properties)) {
       Copy-Item backend-java/db.properties.example backend-java/db.properties
   }
   ```

4. Abre `backend-java/db.properties` y escribe los valores de tu instalación. Este ejemplo corresponde a XAMPP local cuando el usuario `root` tiene contraseña vacía.

   ```properties
   db.host=localhost
   db.port=3306
   db.name=carniceria_checo
   db.user=root
   db.password=
   ```

   La contraseña de la base permite que **Java se conecte al motor**. Las credenciales del formulario de acceso identifican al personal de la carnicería. El archivo `db.properties` es local y Git lo ignora mediante `.gitignore`.

### 3. Compila e inicia la aplicación

Abre PowerShell en la raíz del repositorio, donde están las carpetas `backend-java`, `database` y `frontend-web`.

```powershell
mvn -f backend-java/pom.xml compile dependency:copy-dependencies
```

Cuando aparezca `BUILD SUCCESS`, ejecuta:

```powershell
java -cp "backend-java/target/classes;backend-java/target/dependency/*" com.checo.ServidorCarniceria
```

`-f` indica a Maven dónde está el `pom.xml`. `-cp` indica a Java dónde están las clases compiladas y las bibliotecas. Deja abierta la terminal y entra a [http://localhost:8080/](http://localhost:8080/). Usa **Ctrl+C** en esa terminal para detener Java.

## Guía de uso

### Cliente

1. Abre el portal público. Selecciona una fecha para consultar el horario aplicable. Una excepción para ese día tiene prioridad sobre el horario semanal. Cuando faltan ambos, aparece **Por confirmar**.
2. Revisa los avisos vigentes y filtra los productos por categoría o nombre. Cada tarjeta muestra el precio por unidad y la existencia consultada.
3. Agrega productos disponibles en incrementos de medio kilo o por pieza entera. Abre **Mi Lista** para consultar el total estimado, quitar artículos, copiar el resumen o abrir WhatsApp con el mensaje preparado. El envío se confirma en WhatsApp. Armar la lista deja la existencia disponible hasta que el personal registre una venta.

### Personal de mostrador

Desde **Personal**, entra al área **Mostrador**. Si acabas de cargar el script de prueba, el usuario es `vendedor` y su contraseña es `123`.

1. Busca los productos y agrega las cantidades. Si un artículo se agota, revisa sus sustitutos disponibles.
2. Selecciona **Mostrador** o **Domicilio**, el método de pago y, si corresponde, captura los datos del cliente.
3. Confirma la venta. El sistema valida las existencias, registra la operación y muestra un ticket con folio como `CHK-0001`. Usa el botón de impresión si necesitas una copia.
4. Para registrar una merma, indica el producto, cantidad y motivo. La operación descuenta del inventario la cantidad aceptada.

### Administración

Con la carga inicial, el usuario `admin` también usa la contraseña de prueba `123`. Puede entrar a **Administración** y a **Mostrador**. El panel permite:

- Crear y editar productos, desactivarlos, asociar sustitutos y revisar las alertas de stock mínimo.
- Gestionar proveedores y registrar entradas de mercancía con cantidades y costos. Una entrada confirmada incrementa las existencias.
- Filtrar ventas por fechas, consultar o reimprimir tickets y revisar la bitácora de mermas.
- Configurar el horario semanal y sus excepciones, y publicar, ocultar o eliminar avisos.

Las cuentas, el catálogo y el teléfono incluidos en el script son datos de ejemplo.

### Modo local de demostración

El interruptor **Usar respaldo local de demostración** del portal y del acceso cambia la fuente de datos al almacenamiento del navegador. Los registros quedan en el navegador y en la dirección donde abriste la página. El modo se puede desactivar con el mismo interruptor.

Para usar este modo con Java apagado, necesitas **Python 3**. Desde la raíz ejecuta:

```powershell
python -m http.server 5500 --bind 127.0.0.1 --directory frontend-web
```

Abre [http://localhost:5500/](http://localhost:5500/) y activa el interruptor. Los movimientos de demostración son independientes de MySQL/MariaDB y carecen de sincronización automática con la base.

## Guía para desarrolladores

### Dónde está cada parte

| Archivo o carpeta | Responsabilidad |
| --- | --- |
| [`frontend-web/`](frontend-web/) | Plantillas HTML, estilos CSS, scripts de interfaz y Bootstrap. Sus páginas son `index.html`, `login.html`, `pos.html` y `admin.html`. |
| [`frontend-web/js/publico.js`](frontend-web/js/publico.js), [`pos.js`](frontend-web/js/pos.js), [`admin.js`](frontend-web/js/admin.js) | Responden a eventos, piden datos y actualizan las pantallas. |
| [`frontend-web/js/api.js`](frontend-web/js/api.js) y [`config.js`](frontend-web/js/config.js) | La dirección de la API se define en `config.js`. `api.js` expone `CarniceriaAPI`, envía solicitudes HTTP y selecciona la implementación según el modo. |
| [`frontend-web/js/api-demo.js`](frontend-web/js/api-demo.js) y [`mockdata.js`](frontend-web/js/mockdata.js) | Implementación de demostración y datos iniciales. Persisten los cambios de ese modo en `localStorage`. |
| [`ServidorCarniceria.java`](backend-java/src/main/java/com/checo/ServidorCarniceria.java) | Sirve páginas y archivos estáticos, registra rutas HTTP, valida sesiones y convierte las respuestas a JSON con Gson. |
| [`CarniceriaService.java`](backend-java/src/main/java/com/checo/CarniceriaService.java) | Contiene reglas y consultas de negocio, por ejemplo horarios, ventas, entradas y mermas. |
| [`ConexionDB.java`](backend-java/src/main/java/com/checo/ConexionDB.java) | Carga la configuración local y abre conexiones al motor mediante JDBC. |
| [`database/carniceria_checo.sql`](database/carniceria_checo.sql) | Define tablas, claves y datos de prueba. `VENTA` guarda la cabecera de una compra y `DETALLE_VENTA` guarda sus productos, cantidades y precios aplicados. |

### Cómo lee el navegador el HTML

En [`index.html`](frontend-web/index.html) el navegador empieza por leer las etiquetas y va construyendo el **DOM**, un árbol de elementos que JavaScript puede consultar y modificar. El navegador aplica CSS, calcula dónde ubicar cada elemento y pinta la página. Puede mostrar partes antes de que lleguen los datos y actualizar el contenido después.

- `<head>` reúne configuración y recursos. `<meta charset="UTF-8">` define la codificación, la etiqueta meta `viewport` configura el ancho inicial en móviles y `<title>` pone nombre a la pestaña.
- `<link href="css/styles.css" rel="stylesheet">` carga una hoja de estilos. `href` indica la dirección y `rel` indica su relación con el documento. En `<a href="login.html">Personal</a>`, la etiqueta `a` crea el enlace que el usuario puede pulsar.
- `<body>` contiene la interfaz. `<nav>` indica navegación, `<main>` el contenido principal y `<div>` agrupa elementos. `class` permite compartir estilos y `id` identifica un elemento concreto. JavaScript encuentra, por ejemplo, `gridProductos` con `document.getElementById("gridProductos")`.
- `<label for="inputFechaConsulta">` asocia el texto al control cuyo `id` es `inputFechaConsulta`. El atributo `type="date"` indica al navegador que presente un selector de fecha.
- Los atributos `data-bs-toggle` y `data-bs-target` describen comportamientos que interpreta Bootstrap. En **Mi Lista**, el selector `#panelListaPedido` apunta al panel lateral.

**Declarativo** significa expresar qué estructura, estilo o resultado buscas. HTML declara elementos, CSS declara reglas de estilo y una consulta SQL declara qué datos pide. El navegador y el motor de base deciden cómo aplicar esas indicaciones. El JavaScript de la interfaz especifica pasos, como escuchar un clic, pedir datos y actualizar el DOM. El orden de lectura del HTML y la forma de expresar una instrucción son conceptos distintos.

### Por qué los scripts se ven entre sí

Al final de `index.html`, el navegador ejecuta los scripts clásicos en el orden de sus etiquetas. Primero carga Bootstrap, después `mockdata.js`, `api-demo.js`, `config.js`, `api.js` y finalmente `publico.js`. Comparten el ámbito global de esa página, así que `publico.js` puede usar la constante `CarniceriaAPI` que declaró `api.js`. Una variable declarada dentro de una función conserva su ámbito local.

`src` indica qué **archivo de código** cargar. Cuando ese código llama a `fetch()`, se genera otra solicitud para obtener o enviar **datos**. En una organización con `type="module"`, los archivos tienen ámbito propio y comparten nombres por medio de `export` e `import`.

### Sigue una consulta del portal

```text
index.html → publico.js → CarniceriaAPI → HTTP → ServidorCarniceria
                                                       ↓
                                          CarniceriaService → JDBC → base
                                                       ↓
tarjetas y horarios en el DOM ← publico.js ← respuesta JSON
```

1. Cuando el HTML está listo, `publico.js` atiende `DOMContentLoaded`, establece una fecha inicial y llama a `cargarDatosPortal(fechaStr)`. El selector permite repetir la consulta con otra fecha.
2. `cargarDatosPortal` llama a `CarniceriaAPI.obtenerResumenPublico(fechaStr)`. En modo servidor, `api.js` usa `fetch()` para pedir `GET /api/publico/resumen?fecha=AAAA-MM-DD`. `await` espera a que llegue la respuesta dentro de la función.
3. Java recibe la petición en `ServidorCarniceria`. El servicio consulta negocio, horario, avisos y catálogo. JDBC es la interfaz que usa Java para conectarse y ejecutar SQL en el motor.
4. Java responde con **JSON**, un formato de texto para intercambiar datos estructurados. `api.js` convierte la respuesta en un objeto con `respuesta.json()`.
5. `publico.js` usa ese objeto para actualizar el horario, generar filas en `tablaSemanaHabitual), llenar `contenedorAvisos` y construir tarjetas en `gridProductos`. Los filtros por nombre y categoría operan sobre el catálogo ya cargado.

### Sigue una sesión y una venta

1. En `login.html`, el formulario manda usuario, contraseña y área solicitada a `POST /api/auth/login`. Java valida las credenciales y el permiso para el área. Devuelve el rol y un token, un identificador de sesión que Java conserva en memoria.
2. En modo servidor, el navegador conserva esa sesión en `sessionStorage`. Para llamar las rutas privadas, `api.js` incluye la cabecera `Authorization: Bearer <token>`. Java verifica el token y, en rutas administrativas, requiere el rol `ADMIN`. Cerrar sesión invalida el token. Reiniciar Java descarta las sesiones en memoria.
3. `pos.js` envía los productos y cantidades de una venta a `POST /api/ventas`. Java consulta los precios vigentes y bloquea las filas del inventario mientras verifica existencias. Guarda la venta y sus detalles y descuenta el stock dentro de una **transacción**, un grupo de cambios que se confirma completo o se revierte ante un error.
4. La respuesta trae el folio, los importes y el desglose que se usa para mostrar el ticket. Administración puede recuperar ese registro después. Las entradas incrementan stock y las mermas lo reducen mediante sus propias transacciones.

| Solicitud HTTP | Ejemplo de uso |
| --- | --- |
| `GET /api/publico/resumen` | Consulta pública de horario, avisos y catálogo. |
| `POST /api/auth/login` | Inicio de sesión de personal. |
| `GET /api/pos/catalogo` y `POST /api/ventas` | Consulta del mostrador y confirmación de venta. |
| `POST /api/mermas` | Registro de pérdida de inventario. |
| `GET /api/admin/resumen` y `GET /api/admin/ventas` | Panel e historial filtrable, exclusivos de administración. |

## Diagnóstico y respaldo

Con Java y la base iniciados, puedes probar una consulta pública desde PowerShell:

```powershell
Invoke-RestMethod http://localhost:8080/api/publico/resumen
```

En el navegador, abre **F12 → Red**, recarga el portal y busca la solicitud `resumen`. Ahí puedes ver la dirección solicitada, el estado HTTP y el JSON recibido. El código `200` indica éxito, `400` indica datos inválidos, `401` indica que falta una sesión válida, `403` indica falta de permiso y `500` indica un fallo en el servidor.

| Síntoma | Qué revisar |
| --- | --- |
| PowerShell dice que `mvn` no se reconoce. | Revisa que `Path` incluya `bin` y vuelve a abrir la terminal o VS Code. |
| El portal no abre. | Comprueba que Java esté ejecutándose y abre `http://localhost:8080/`. Si aparece un error de puerto ocupado, quizá ya hay un servidor iniciado en otra terminal. |
| El portal abre, pero omite productos o muestra un error. | Revisa la respuesta de `/api/publico/resumen` y la terminal de Java. Comprueba que el motor esté iniciado y que coincidan puerto, nombre de base, usuario y contraseña. Reinicia Java después de editar `db.properties`. |
| Los cambios aparecen solo en un navegador. | Comprueba si activaste el modo de demostración. Cada dirección y navegador conserva sus propios datos locales. |

Para respaldar la base, desde una terminal con `mysqldump` disponible ejecuta el siguiente comando. Sustituye `tu_usuario` por el usuario de tu instalación. Con XAMPP puedes usar `C:\xampp\mysql\bin\mysqldump.exe` si el comando no está en el `Path`. Guarda el respaldo fuera del repositorio si contiene datos del negocio.

```powershell
mysqldump -u tu_usuario -p --single-transaction --default-character-set=utf8mb4 --databases carniceria_checo --result-file=respaldo-local.sql
```
