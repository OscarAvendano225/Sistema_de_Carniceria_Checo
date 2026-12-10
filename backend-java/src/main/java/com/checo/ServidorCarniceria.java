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
import java.util.*;
import java.util.concurrent.ConcurrentHashMap;

public class ServidorCarniceria {

    private static final Gson gson = new Gson();
    private static final CarniceriaService service = new CarniceriaService();
    private static final Map<String, CarniceriaService.Fila> sesionesActivas = new ConcurrentHashMap<>();

    public static void main(String[] args) throws IOException {
        HttpServer server = HttpServer.create(new InetSocketAddress(8080), 0);

        server.createContext("/api/publico/resumen", ex -> manejar(ex, () -> {
            String fecha = obtenerParametroQuery(ex, "fecha", LocalDate.now().toString());
            return service.obtenerResumenPublico(fecha);
        }));

        server.createContext("/api/publico/horario", ex -> manejar(ex, () -> {
            String fecha = obtenerParametroQuery(ex, "fecha", LocalDate.now().toString());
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
            String token = UUID.randomUUID().toString();
            sesionesActivas.put(token, sesion);
            CarniceriaService.Fila resp = new CarniceriaService.Fila();
            resp.putAll(sesion);
            resp.put("token", token);
            return resp;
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
            int prodId = Integer.parseInt(body.get("producto_id").toString());
            double cant = ((Number) body.get("cantidad")).doubleValue();
            String motivo = Objects.toString(body.get("motivo"), "Ajuste");

            try (Connection conn = ConexionDB.obtenerConexion()) {
                conn.setAutoCommit(false);
                try (PreparedStatement psUpd = conn.prepareStatement("UPDATE PRODUCTO SET stock_actual = stock_actual - ? WHERE id = ? AND stock_actual >= ?");
                     PreparedStatement psIns = conn.prepareStatement("INSERT INTO MERMA (producto_id, usuario_id, cantidad, motivo, fecha) VALUES (?, ?, ?, ?, CURDATE())")) {
                    psUpd.setDouble(1, cant);
                    psUpd.setInt(2, prodId);
                    psUpd.setDouble(3, cant);
                    if (psUpd.executeUpdate() == 0) {
                        conn.rollback();
                        throw new IllegalArgumentException("Stock insuficiente para registrar merma.");
                    }
                    psIns.setInt(1, prodId);
                    psIns.setInt(2, ((Number) sesion.get("id")).intValue());
                    psIns.setDouble(3, cant);
                    psIns.setString(4, motivo);
                    psIns.executeUpdate();
                    conn.commit();
                }
            }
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
                out.put("entradas", new ArrayList<>());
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
            try (Connection conn = ConexionDB.obtenerConexion()) {
                if (b.get("id") != null && !b.get("id").toString().isEmpty()) {
                    String sql = "UPDATE PRODUCTO SET nombre=?, categoria=?, unidad_medida=?, precio_actual=?, stock_actual=?, stock_minimo=?, activo=? WHERE id=?";
                    try (PreparedStatement ps = conn.prepareStatement(sql)) {
                        ps.setString(1, b.get("nombre").toString());
                        ps.setString(2, b.get("categoria").toString());
                        ps.setString(3, b.get("unidad_medida").toString());
                        ps.setDouble(4, ((Number) b.get("precio_actual")).doubleValue());
                        ps.setDouble(5, ((Number) b.get("stock_actual")).doubleValue());
                        ps.setDouble(6, ((Number) b.get("stock_minimo")).doubleValue());
                        ps.setBoolean(7, (Boolean) b.get("activo"));
                        ps.setInt(8, Integer.parseInt(b.get("id").toString()));
                        ps.executeUpdate();
                    }
                } else {
                    String sql = "INSERT INTO PRODUCTO (negocio_id, nombre, categoria, unidad_medida, precio_actual, stock_actual, stock_minimo, activo) VALUES (1, ?, ?, ?, ?, ?, ?, ?)";
                    try (PreparedStatement ps = conn.prepareStatement(sql)) {
                        ps.setString(1, b.get("nombre").toString());
                        ps.setString(2, b.get("categoria").toString());
                        ps.setString(3, b.get("unidad_medida").toString());
                        ps.setDouble(4, ((Number) b.get("precio_actual")).doubleValue());
                        ps.setDouble(5, ((Number) b.get("stock_actual")).doubleValue());
                        ps.setDouble(6, ((Number) b.get("stock_minimo")).doubleValue());
                        ps.setBoolean(7, (Boolean) b.get("activo"));
                        ps.executeUpdate();
                    }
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
                    boolean cerrado = (Boolean) b.get("cerrado");
                    String sql = "INSERT INTO EXCEPCION_HORARIO (negocio_id, fecha, cerrado, hora_apertura, hora_cierre, motivo) VALUES (1, ?, ?, ?, ?, ?) " +
                                 "ON DUPLICATE KEY UPDATE cerrado=VALUES(cerrado), hora_apertura=VALUES(hora_apertura), hora_cierre=VALUES(hora_cierre), motivo=VALUES(motivo)";
                    try (PreparedStatement ps = conn.prepareStatement(sql)) {
                        ps.setDate(1, java.sql.Date.valueOf(b.get("fecha").toString()));
                        ps.setBoolean(2, cerrado);
                        ps.setString(3, cerrado ? null : b.get("hora_apertura").toString());
                        ps.setString(4, cerrado ? null : b.get("hora_cierre").toString());
                        ps.setString(5, Objects.toString(b.get("motivo"), ""));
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
                    try (PreparedStatement ps = conn.prepareStatement("INSERT INTO AVISO (negocio_id, titulo, contenido, fecha_publicacion, activo) VALUES (1, ?, ?, CURDATE(), TRUE)")) {
                        ps.setString(1, b.get("titulo").toString());
                        ps.setString(2, b.get("contenido").toString());
                        ps.executeUpdate();
                    }
                }
            }
            return Map.of("ok", true);
        }));

        server.setExecutor(null);
        server.start();
        System.out.println("Servidor Java de Carnicería Checo activo en http://localhost:8080");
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
            Object resultado = accion.ejecutar();
            enviarJson(ex, 200, resultado);
        } catch (SecurityException se) {
            enviarJson(ex, 403, Map.of("error", se.getMessage()));
        } catch (IllegalArgumentException iae) {
            enviarJson(ex, 400, Map.of("error", iae.getMessage()));
        } catch (Exception e) {
            e.printStackTrace();
            enviarJson(ex, 500, Map.of("error", "Error interno del servidor: " + e.getMessage()));
        }
    }

    private static CarniceriaService.Fila exigirSesion(HttpExchange ex, boolean requiereAdmin) {
        String auth = ex.getRequestHeaders().getFirst("Authorization");
        if (auth == null || !auth.startsWith("Bearer ")) {
            throw new SecurityException("Sesión no iniciada o token ausente.");
        }
        String token = auth.substring(7).trim();
        CarniceriaService.Fila sesion = sesionesActivas.get(token);
        if (sesion == null) {
            throw new SecurityException("Sesión expirada o inválida.");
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
        String q = ex.getRequestURI().getQuery();
        if (q == null) return defecto;
        for (String par : q.split("&")) {
            String[] kv = par.split("=");
            if (kv.length == 2 && kv[0].equals(clave)) return kv[1];
        }
        return defecto;
    }

    private static List<CarniceriaService.Fila> consultarListaSQL(Connection conn, String sql) throws SQLException {
        List<CarniceriaService.Fila> lista = new ArrayList<>();
        try (Statement st = conn.createStatement(); ResultSet rs = st.executeQuery(sql)) {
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
        return lista;
    }

    private static List<CarniceriaService.Fila> consultarVentasConDetalle(Connection conn, String inicio, String fin) throws SQLException {
        String sql = "SELECT v.venta_id, v.folio, DATE_FORMAT(v.fecha_hora, '%d/%m/%Y %H:%i:%s') AS fecha_hora, " +
                     "DATE_FORMAT(v.fecha_hora, '%Y-%m-%d') AS fecha_iso, u.nombre AS vendedor_nombre, " +
                     "v.tipo_venta, v.metodo_pago, v.total FROM VENTA v JOIN USUARIO u ON v.usuario_id = u.id ORDER BY v.venta_id DESC";
        List<CarniceriaService.Fila> ventas = consultarListaSQL(conn, sql);
        String sqlDet = "SELECT dv.producto_id, p.nombre, p.unidad_medida, dv.cantidad, dv.precio_unitario_aplicado, dv.subtotal " +
                        "FROM DETALLE_VENTA dv JOIN PRODUCTO p ON dv.producto_id = p.id WHERE dv.venta_id = ?";
        try (PreparedStatement ps = conn.prepareStatement(sqlDet)) {
            for (CarniceriaService.Fila v : ventas) {
                ps.setInt(1, ((Number) v.get("venta_id")).intValue());
                List<CarniceriaService.Fila> det = new ArrayList<>();
                try (ResultSet rs = ps.executeQuery()) {
                    while (rs.next()) {
                        CarniceriaService.Fila item = new CarniceriaService.Fila();
                        item.put("producto_id", rs.getInt("producto_id"));
                        item.put("nombre", rs.getString("nombre"));
                        item.put("unidad_medida", rs.getString("unidad_medida"));
                        item.put("cantidad", rs.getDouble("cantidad"));
                        item.put("precio_unitario_aplicado", rs.getDouble("precio_unitario_aplicado"));
                        item.put("subtotal", rs.getDouble("subtotal"));
                        det.add(item);
                    }
                }
                v.put("detalle", det);
            }
        }
        return ventas;
    }
}