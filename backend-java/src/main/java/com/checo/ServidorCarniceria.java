package com.checo;

import com.google.gson.Gson;
import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;

import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.sql.*;
import java.time.LocalDate;
import java.time.LocalTime;
import java.time.ZoneId;
import java.math.BigDecimal;
import java.net.URLDecoder;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.concurrent.Executors;
import java.util.*;
import java.util.concurrent.ConcurrentHashMap;

public class ServidorCarniceria {

    private static final Gson gson = new Gson();
    static final ZoneId ZONA = ZoneId.of("America/Mexico_City");
    private static final CarniceriaService service = new CarniceriaService();
    private static final Map<String, CarniceriaService.Fila> sesionesActivas = new ConcurrentHashMap<>();

    public static void main(String[] args) throws IOException {
        HttpServer server = HttpServer.create(new InetSocketAddress(8080), 0);

        server.createContext("/api/publico/resumen", ex -> manejar(ex, () -> {
            String fecha = obtenerParametroQuery(ex, "fecha", LocalDate.now(ZONA).toString());
            return service.obtenerResumenPublico(fecha);
        }));

        server.createContext("/api/publico/horario", ex -> manejar(ex, () -> {
            String fecha = obtenerParametroQuery(ex, "fecha", LocalDate.now(ZONA).toString());
            try (Connection conn = ConexionDB.obtenerConexion()) {
                return service.consultarHorarioPorFecha(conn, fecha);
            }
        }));

        server.createContext("/api/auth/login", ex -> manejar(ex, () -> {
            CarniceriaService.Fila body = leerJson(ex);
            CarniceriaService.Fila sesion = service.autenticar(
                Objects.toString(body.get("usuario"), ""),
                Objects.toString(body.get("password"), "")
            );
            if ("ADMIN".equals(body.get("area")) && !"ADMIN".equals(sesion.get("rol"))) {
                throw new SecurityException("El vendedor solo puede acceder al mostrador.");
            }
            String token = UUID.randomUUID().toString();
            sesionesActivas.put(token, sesion);
            CarniceriaService.Fila resp = new CarniceriaService.Fila();
            resp.putAll(sesion);
            resp.put("token", token);
            return resp;
        }));

        server.createContext("/api/auth/logout", ex -> manejar(ex, () -> {
            exigirSesion(ex, false);
            sesionesActivas.remove(ex.getRequestHeaders().getFirst("Authorization").substring(7).trim());
            return Map.of("ok", true);
        }));

        server.createContext("/api/pos/cliente", ex -> manejar(ex, () -> {
            exigirSesion(ex, false);
            String telefono = obtenerParametroQuery(ex, "telefono", "").strip();
            if (telefono.isEmpty()) return null;
            try (Connection conn = ConexionDB.obtenerConexion()) {
                var clientes = consultarListaSQL(conn,
                    "SELECT nombre, telefono, direccion FROM CLIENTE WHERE telefono = ? ORDER BY id DESC LIMIT 1", telefono);
                return clientes.isEmpty() ? null : clientes.get(0);
            }
        }));

        server.createContext("/api/pos/catalogo", ex -> manejar(ex, () -> {
            exigirSesion(ex, false);
            return service.obtenerCatalogoPOS();
        }));

        server.createContext("/api/ventas", ex -> manejar(ex, () -> {
            CarniceriaService.Fila sesion = exigirSesion(ex, false);
            CarniceriaService.Fila body = leerJson(ex);
            return service.registrarVenta(
                ((Number) sesion.get("id")).intValue(),
                Objects.toString(sesion.get("nombre"), ""),
                body
            );
        }));

        server.createContext("/api/mermas", ex -> manejar(ex, () -> {
            CarniceriaService.Fila sesion = exigirSesion(ex, false);
            CarniceriaService.Fila body = leerJson(ex);
            service.registrarMerma(id(sesion, "id"), body);
            return Map.of("ok", true);
        }));

        server.createContext("/api/admin/resumen", ex -> manejar(ex, () -> {
            exigirSesion(ex, true);
            try (Connection conn = ConexionDB.obtenerConexion()) {
                CarniceriaService.Fila out = new CarniceriaService.Fila();
                out.put("negocio", Map.of("id", 1, "nombre", "Carnicería Checo", "telefono", "2291234567"));
                out.put("productos", service.listarProductos(conn, false));
                out.put("sustitutos", consultarListaSQL(conn, "SELECT producto_id, sustituto_id FROM PRODUCTO_SUSTITUTO"));
                out.put("proveedores", consultarListaSQL(conn, "SELECT * FROM PROVEEDOR ORDER BY id"));
                out.put("entradas", consultarEntradas(conn));
                out.put("ventas", consultarVentasConDetalle(conn, null, null));
                out.put("mermas", consultarListaSQL(conn,
                    "SELECT m.id, DATE_FORMAT(m.fecha,'%Y-%m-%d') AS fecha, p.nombre AS producto_nombre, m.cantidad, m.motivo, u.nombre AS usuario_nombre " +
                    "FROM MERMA m JOIN PRODUCTO p ON m.producto_id = p.id JOIN USUARIO u ON m.usuario_id = u.id ORDER BY m.id DESC"));
                out.put("horarioSemanal", consultarListaSQL(conn,
                    "SELECT id, dia_semana, cerrado, TIME_FORMAT(hora_apertura,'%H:%i') AS hora_apertura, TIME_FORMAT(hora_cierre,'%H:%i') AS hora_cierre FROM HORARIO_SEMANAL WHERE negocio_id = 1 ORDER BY dia_semana"));
                out.put("excepciones", consultarListaSQL(conn,
                    "SELECT id, DATE_FORMAT(fecha,'%Y-%m-%d') AS fecha, cerrado, TIME_FORMAT(hora_apertura,'%H:%i') AS hora_apertura, TIME_FORMAT(hora_cierre,'%H:%i') AS hora_cierre, motivo FROM EXCEPCION_HORARIO WHERE negocio_id = 1 ORDER BY fecha"));
                out.put("avisos", consultarListaSQL(conn,
                    "SELECT id, titulo, contenido, DATE_FORMAT(fecha_publicacion,'%Y-%m-%d') AS fecha_publicacion, activo FROM AVISO WHERE negocio_id = 1 ORDER BY id DESC"));
                return out;
            }
        }));

        server.createContext("/api/admin/productos", ex -> manejar(ex, () -> {
            exigirSesion(ex, true);
            CarniceriaService.Fila b = leerJson(ex);
            service.guardarProducto(b);
            return Map.of("ok", true);
        }));

        server.createContext("/api/admin/productos/estado", ex -> manejar(ex, () -> {
            exigirSesion(ex, true);
            ejecutarSQL("UPDATE PRODUCTO SET activo = NOT activo WHERE id = ?", id(leerJson(ex), "id"));
            return Map.of("ok", true);
        }));

        server.createContext("/api/admin/sustitutos", ex -> manejar(ex, () -> {
            exigirSesion(ex, true);
            var datos = leerJson(ex);
            int producto = id(datos, "producto_id");
            int sustituto = id(datos, "sustituto_id");
            if (producto == sustituto) throw new IllegalArgumentException("Selecciona productos distintos.");
            String sql = ex.getRequestMethod().equals("DELETE")
                ? "DELETE FROM PRODUCTO_SUSTITUTO WHERE producto_id = ? AND sustituto_id = ?"
                : "INSERT INTO PRODUCTO_SUSTITUTO (producto_id, sustituto_id) VALUES (?, ?) ON DUPLICATE KEY UPDATE sustituto_id = VALUES(sustituto_id)";
            ejecutarSQL(sql, producto, sustituto);
            return Map.of("ok", true);
        }));

        server.createContext("/api/admin/proveedores", ex -> manejar(ex, () -> {
            exigirSesion(ex, true);
            var b = leerJson(ex);
            String nombre = texto(b, "nombre_comercial", 120, true);
            String contacto = texto(b, "contacto", 100, false);
            String telefono = texto(b, "telefono", 20, false);
            String notas = texto(b, "notas", 255, false);
            if (b.get("id") == null) {
                ejecutarSQL("INSERT INTO PROVEEDOR (nombre_comercial, contacto, telefono, notas) VALUES (?, ?, ?, ?)",
                    nombre, contacto, telefono, notas);
            } else {
                ejecutarSQL("UPDATE PROVEEDOR SET nombre_comercial=?, contacto=?, telefono=?, notas=? WHERE id=?",
                    nombre, contacto, telefono, notas, id(b, "id"));
            }
            return Map.of("ok", true);
        }));

        server.createContext("/api/admin/ventas", ex -> manejar(ex, () -> {
            exigirSesion(ex, true);
            String inicio = obtenerParametroQuery(ex, "inicio", "");
            String fin = obtenerParametroQuery(ex, "fin", "");
            try (Connection conn = ConexionDB.obtenerConexion()) {
                var ventas = consultarVentasConDetalle(conn, inicio, fin);
                BigDecimal total = ventas.stream().map(v -> (BigDecimal) v.get("total"))
                    .reduce(BigDecimal.ZERO, BigDecimal::add);
                return Map.of("negocio", service.obtenerNegocio(conn), "ventas", ventas, "totalAcumulado", total);
            }
        }));

        server.createContext("/api/admin/horarios/semanal", ex -> manejar(ex, () -> {
            exigirSesion(ex, true);
            if (!(leerJson(ex).get("dias") instanceof List<?> dias) || dias.size() != 7) {
                throw new IllegalArgumentException("Configura los siete días de la semana.");
            }
            String sql = "INSERT INTO HORARIO_SEMANAL (negocio_id, dia_semana, cerrado, hora_apertura, hora_cierre) VALUES (1, ?, ?, ?, ?) " +
                "ON DUPLICATE KEY UPDATE cerrado=VALUES(cerrado), hora_apertura=VALUES(hora_apertura), hora_cierre=VALUES(hora_cierre)";
            try (Connection conn = ConexionDB.obtenerConexion(); PreparedStatement ps = conn.prepareStatement(sql)) {
                conn.setAutoCommit(false);
                try {
                    Set<Integer> registrados = new HashSet<>();
                    for (Object elemento : dias) {
                        if (!(elemento instanceof Map<?, ?> dia)) throw new IllegalArgumentException("Día inválido.");
                        int numero = id(dia, "dia_semana");
                        if (numero > 7 || !registrados.add(numero)) throw new IllegalArgumentException("Día inválido o duplicado.");
                        boolean cerrado = Boolean.TRUE.equals(dia.get("cerrado"));
                        String[] horas = horario(dia, cerrado);
                        parametros(ps, numero, cerrado, horas[0], horas[1]);
                        ps.addBatch();
                    }
                    ps.executeBatch();
                    conn.commit();
                } catch (Exception e) {
                    conn.rollback();
                    throw e;
                }
            }
            return Map.of("ok", true);
        }));

        server.createContext("/api/admin/entradas", ex -> manejar(ex, () -> {
            CarniceriaService.Fila sesion = exigirSesion(ex, true);
            CarniceriaService.Fila body = leerJson(ex);
            service.registrarEntradaInventario(((Number) sesion.get("id")).intValue(), body);
            return Map.of("ok", true);
        }));

        server.createContext("/api/admin/horarios/excepciones", ex -> manejar(ex, () -> {
            exigirSesion(ex, true);
            try (Connection conn = ConexionDB.obtenerConexion()) {
                if ("DELETE".equalsIgnoreCase(ex.getRequestMethod())) {
                    int id = Integer.parseInt(obtenerParametroQuery(ex, "id", "0"));
                    try (PreparedStatement ps = conn.prepareStatement("DELETE FROM EXCEPCION_HORARIO WHERE id = ?")) {
                        ps.setInt(1, id);
                        ps.executeUpdate();
                    }
                } else {
                    CarniceriaService.Fila b = leerJson(ex);
                    boolean cerrado = Boolean.TRUE.equals(b.get("cerrado"));
                    String[] horas = horario(b, cerrado);
                    String sql = "INSERT INTO EXCEPCION_HORARIO (negocio_id, fecha, cerrado, hora_apertura, hora_cierre, motivo) VALUES (1, ?, ?, ?, ?, ?) " +
                                 "ON DUPLICATE KEY UPDATE cerrado=VALUES(cerrado), hora_apertura=VALUES(hora_apertura), hora_cierre=VALUES(hora_cierre), motivo=VALUES(motivo)";
                    try (PreparedStatement ps = conn.prepareStatement(sql)) {
                        ps.setDate(1, java.sql.Date.valueOf(b.get("fecha").toString()));
                        ps.setBoolean(2, cerrado);
                        ps.setString(3, horas[0]);
                        ps.setString(4, horas[1]);
                        ps.setString(5, texto(b, "motivo", 200, false));
                        ps.executeUpdate();
                    }
                }
            }
            return Map.of("ok", true);
        }));

        server.createContext("/api/admin/avisos", ex -> manejar(ex, () -> {
            exigirSesion(ex, true);
            try (Connection conn = ConexionDB.obtenerConexion()) {
                if ("DELETE".equalsIgnoreCase(ex.getRequestMethod())) {
                    int id = Integer.parseInt(obtenerParametroQuery(ex, "id", "0"));
                    try (PreparedStatement ps = conn.prepareStatement("DELETE FROM AVISO WHERE id = ?")) {
                        ps.setInt(1, id);
                        ps.executeUpdate();
                    }
                } else {
                    CarniceriaService.Fila b = leerJson(ex);
                    try (PreparedStatement ps = conn.prepareStatement("INSERT INTO AVISO (negocio_id, titulo, contenido, fecha_publicacion, activo) VALUES (1, ?, ?, ?, TRUE)")) {
                        ps.setString(1, texto(b, "titulo", 120, true));
                        ps.setString(2, texto(b, "contenido", 4000, true));
                        ps.setObject(3, LocalDate.now(ZONA));
                        ps.executeUpdate();
                    }
                }
            }
            return Map.of("ok", true);
        }));

        server.createContext("/api/admin/avisos/estado", ex -> manejar(ex, () -> {
            exigirSesion(ex, true);
            ejecutarSQL("UPDATE AVISO SET activo = NOT activo WHERE id = ?", id(leerJson(ex), "id"));
            return Map.of("ok", true);
        }));

        server.createContext("/", ServidorCarniceria::servirFrontend);
        server.setExecutor(Executors.newFixedThreadPool(8));
        server.start();
        System.out.println("Servidor Java de Carnicería Checo activo en http://localhost:8080");
    }

    private static void servirFrontend(HttpExchange ex) throws IOException {
        String ruta = ex.getRequestURI().getPath();
        if (ruta.equals("/")) ruta = "/index.html";
        if (!"GET".equals(ex.getRequestMethod()) || !ruta.matches(
            "/(?:index|login|admin|pos)[.]html|/(?:css|js)/[a-z-]+[.](?:js|css)" +
            "|/vendor/bootstrap(?:-icons|[.]bundle)?[.]min[.](?:js|css)|/vendor/fonts/bootstrap-icons[.]woff2?")) {
            enviarJson(ex, 404, Map.of("error", "Recurso no encontrado."));
            return;
        }
        Path archivo = Path.of("frontend-web", ruta.substring(1));
        if (!Files.isRegularFile(archivo)) {
            enviarJson(ex, 404, Map.of("error", "Ejecuta el servidor desde la raíz del proyecto."));
            return;
        }
        String extension = ruta.substring(ruta.lastIndexOf('.') + 1);
        String tipo = switch (extension) {
            case "js" -> "text/javascript; charset=UTF-8";
            case "css" -> "text/css; charset=UTF-8";
            case "woff", "woff2" -> "font/" + extension;
            default -> "text/html; charset=UTF-8";
        };
        ex.getResponseHeaders().set("Content-Type", tipo);
        ex.sendResponseHeaders(200, Files.size(archivo));
        try (OutputStream salida = ex.getResponseBody()) {
            Files.copy(archivo, salida);
        }
    }

    private static void verificarMetodo(HttpExchange ex) throws IOException {
        String ruta = ex.getRequestURI().getPath();
        if (!ruta.equals(ex.getHttpContext().getPath())) throw new IllegalArgumentException("Ruta inválida.");
        String permitido = switch (ruta) {
            case "/api/admin/horarios/semanal" -> "PUT";
            case "/api/admin/horarios/excepciones", "/api/admin/avisos", "/api/admin/sustitutos" -> "POST, DELETE";
            case "/api/publico/resumen", "/api/publico/horario", "/api/pos/catalogo",
                 "/api/pos/cliente", "/api/admin/resumen", "/api/admin/ventas" -> "GET";
            default -> "POST";
        };
        if (!Arrays.asList(permitido.split(", ")).contains(ex.getRequestMethod())) {
            ex.getResponseHeaders().set("Allow", permitido);
            throw new MetodoInvalido();
        }
    }

    private static class MetodoInvalido extends IOException {}

    static int id(Map<?, ?> datos, String campo) {
        try {
            int valor = new BigDecimal(Objects.toString(datos.get(campo), "")).intValueExact();
            return valor > 0 ? valor : idInvalido(campo);
        } catch (ArithmeticException | NumberFormatException e) {
            return idInvalido(campo);
        }
    }

    private static int idInvalido(String campo) {
        throw new IllegalArgumentException("Identificador inválido: " + campo);
    }

    static String texto(Map<?, ?> datos, String campo, int maximo, boolean obligatorio) {
        String valor = Objects.toString(datos.get(campo), "").strip();
        if (valor.length() > maximo || (obligatorio && valor.isEmpty())) {
            throw new IllegalArgumentException("Valor inválido para " + campo + ".");
        }
        return valor;
    }

    private static String[] horario(Map<?, ?> datos, boolean cerrado) {
        if (cerrado) return new String[]{null, null};
        LocalTime apertura = LocalTime.parse(Objects.toString(datos.get("hora_apertura"), ""));
        LocalTime cierre = LocalTime.parse(Objects.toString(datos.get("hora_cierre"), ""));
        if (!apertura.isBefore(cierre)) throw new IllegalArgumentException("La apertura debe ser anterior al cierre.");
        return new String[]{apertura.toString(), cierre.toString()};
    }

    static void parametros(PreparedStatement ps, Object... argumentos) throws SQLException {
        for (int i = 0; i < argumentos.length; i++) ps.setObject(i + 1, argumentos[i]);
    }

    private static void ejecutarSQL(String sql, Object... argumentos) throws SQLException {
        try (Connection conn = ConexionDB.obtenerConexion(); PreparedStatement ps = conn.prepareStatement(sql)) {
            parametros(ps, argumentos);
            ps.executeUpdate();
        }
    }

    @FunctionalInterface
    interface AccionEndpoint {
        Object ejecutar() throws Exception;
    }

    private static void manejar(HttpExchange ex, AccionEndpoint accion) throws IOException {
        ex.getResponseHeaders().add("Access-Control-Allow-Origin", "*");
        ex.getResponseHeaders().add("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS");
        ex.getResponseHeaders().add("Access-Control-Allow-Headers", "Content-Type, Authorization");

        if ("OPTIONS".equalsIgnoreCase(ex.getRequestMethod())) {
            ex.sendResponseHeaders(204, -1);
            return;
        }

        try {
            verificarMetodo(ex);
            Object resultado = accion.ejecutar();
            enviarJson(ex, 200, resultado);
        } catch (MetodoInvalido e) {
            enviarJson(ex, 405, Map.of("error", "Método HTTP no permitido."));
        } catch (SesionInvalida e) {
            enviarJson(ex, 401, Map.of("error", "Inicia sesión nuevamente."));
        } catch (SecurityException se) {
            enviarJson(ex, 403, Map.of("error", se.getMessage()));
        } catch (IllegalArgumentException | java.time.DateTimeException | com.google.gson.JsonParseException iae) {
            enviarJson(ex, 400, Map.of("error", Objects.toString(iae.getMessage(), "Datos inválidos.")));
        } catch (SQLIntegrityConstraintViolationException | SQLDataException e) {
            enviarJson(ex, 400, Map.of("error", "Los datos no cumplen las restricciones del registro."));
        } catch (Exception e) {
            e.printStackTrace();
            enviarJson(ex, 500, Map.of("error", "Error interno del servidor."));
        }
    }

    private static class SesionInvalida extends SecurityException {}

    private static CarniceriaService.Fila exigirSesion(HttpExchange ex, boolean requiereAdmin) {
        String auth = ex.getRequestHeaders().getFirst("Authorization");
        if (auth == null || !auth.startsWith("Bearer ")) {
            throw new SesionInvalida();
        }
        String token = auth.substring(7).trim();
        CarniceriaService.Fila sesion = sesionesActivas.get(token);
        if (sesion == null) {
            throw new SesionInvalida();
        }
        if (requiereAdmin && !"ADMIN".equals(sesion.get("rol"))) {
            throw new SecurityException("Permisos insuficientes: se requiere rol ADMIN.");
        }
        return sesion;
    }

    private static CarniceriaService.Fila leerJson(HttpExchange ex) throws IOException {
        try (InputStream is = ex.getRequestBody()) {
            String cuerpo = new String(is.readAllBytes(), StandardCharsets.UTF_8);
            if (cuerpo.isBlank()) return new CarniceriaService.Fila();
            CarniceriaService.Fila datos = gson.fromJson(cuerpo, CarniceriaService.Fila.class);
            return datos != null ? datos : new CarniceriaService.Fila();
        }
    }

    private static void enviarJson(HttpExchange ex, int status, Object data) throws IOException {
        byte[] bytes = gson.toJson(data).getBytes(StandardCharsets.UTF_8);
        ex.getResponseHeaders().set("Content-Type", "application/json; charset=UTF-8");
        ex.sendResponseHeaders(status, bytes.length);
        try (OutputStream os = ex.getResponseBody()) {
            os.write(bytes);
        }
    }

    private static String obtenerParametroQuery(HttpExchange ex, String clave, String defecto) {
        String q = ex.getRequestURI().getRawQuery();
        if (q == null) return defecto;
        for (String par : q.split("&")) {
            String[] kv = par.split("=", 2);
            if (kv.length == 2 && kv[0].equals(clave)) return URLDecoder.decode(kv[1], StandardCharsets.UTF_8);
        }
        return defecto;
    }

    static List<CarniceriaService.Fila> consultarListaSQL(Connection conn, String sql, Object... argumentos) throws SQLException {
        List<CarniceriaService.Fila> lista = new ArrayList<>();
        try (PreparedStatement ps = conn.prepareStatement(sql)) {
            parametros(ps, argumentos);
            try (ResultSet rs = ps.executeQuery()) {
                ResultSetMetaData meta = rs.getMetaData();
                int cols = meta.getColumnCount();
                while (rs.next()) {
                    CarniceriaService.Fila fila = new CarniceriaService.Fila();
                    for (int i = 1; i <= cols; i++) {
                        fila.put(meta.getColumnLabel(i), rs.getObject(i));
                    }
                    lista.add(fila);
                }
            }
        }
        return lista;
    }

    private static List<CarniceriaService.Fila> consultarEntradas(Connection conn) throws SQLException {
        var entradas = consultarListaSQL(conn, """
            SELECT e.entrada_id, p.nombre_comercial AS proveedor_nombre, u.nombre AS usuario_nombre,
                DATE_FORMAT(e.fecha, '%d/%m/%Y %H:%i:%s') AS fecha, e.observaciones
            FROM ENTRADA_INVENTARIO e JOIN PROVEEDOR p ON p.id=e.proveedor_id
            JOIN USUARIO u ON u.id=e.usuario_id ORDER BY e.entrada_id DESC
            """);
        for (var entrada : entradas) {
            var detalle = consultarListaSQL(conn, """
                SELECT d.producto_id, p.nombre AS producto_nombre, p.unidad_medida, d.cantidad,
                    d.costo_unitario, ROUND(d.cantidad*d.costo_unitario, 2) AS subtotal
                FROM DETALLE_ENTRADA d JOIN PRODUCTO p ON p.id=d.producto_id
                WHERE d.entrada_id=? ORDER BY d.id
                """, entrada.get("entrada_id"));
            entrada.put("detalle", detalle);
            entrada.put("total_costo", detalle.stream().map(d -> (BigDecimal) d.get("subtotal"))
                .reduce(BigDecimal.ZERO, BigDecimal::add));
        }
        return entradas;
    }

    private static List<CarniceriaService.Fila> consultarVentasConDetalle(Connection conn, String inicio, String fin) throws SQLException {
        LocalDate desde = inicio == null || inicio.isBlank() ? null : LocalDate.parse(inicio);
        LocalDate hasta = fin == null || fin.isBlank() ? null : LocalDate.parse(fin);
        if (desde != null && hasta != null && desde.isAfter(hasta)) {
            throw new IllegalArgumentException("La fecha inicial debe ser anterior o igual a la final.");
        }
        String sql = """
            SELECT v.venta_id, v.folio, DATE_FORMAT(v.fecha_hora, '%d/%m/%Y %H:%i:%s') AS fecha_hora,
                DATE_FORMAT(v.fecha_hora, '%Y-%m-%d') AS fecha_iso, u.nombre AS vendedor_nombre,
                v.tipo_venta, v.metodo_pago, v.total, c.id AS cliente_id, c.nombre AS cliente_nombre,
                c.telefono AS cliente_telefono, c.direccion AS cliente_direccion
            FROM VENTA v JOIN USUARIO u ON v.usuario_id = u.id LEFT JOIN CLIENTE c ON c.id = v.cliente_id
            WHERE 1=1
            """;
        List<Object> parametros = new ArrayList<>();
        if (desde != null) {
            sql += " AND v.fecha_hora >= ?";
            parametros.add(desde.atStartOfDay());
        }
        if (hasta != null) {
            sql += " AND v.fecha_hora < ?";
            parametros.add(hasta.plusDays(1).atStartOfDay());
        }
        var ventas = consultarListaSQL(conn, sql + " ORDER BY v.venta_id DESC", parametros.toArray());
        String sqlDetalle = """
            SELECT dv.producto_id, p.nombre, p.unidad_medida, dv.cantidad, dv.precio_unitario_aplicado, dv.subtotal
            FROM DETALLE_VENTA dv JOIN PRODUCTO p ON dv.producto_id = p.id
            WHERE dv.venta_id = ? ORDER BY dv.id
            """;
        for (var venta : ventas) {
            Object clienteId = venta.remove("cliente_id");
            var cliente = new CarniceriaService.Fila().con("id", clienteId)
                .con("nombre", venta.remove("cliente_nombre")).con("telefono", venta.remove("cliente_telefono"))
                .con("direccion", venta.remove("cliente_direccion"));
            venta.put("cliente", clienteId == null ? null : cliente);
            venta.put("detalle", consultarListaSQL(conn, sqlDetalle, venta.get("venta_id")));
        }
        return ventas;
    }
}
