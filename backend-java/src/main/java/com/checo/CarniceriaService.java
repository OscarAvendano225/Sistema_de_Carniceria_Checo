package com.checo;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.sql.*;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.LocalDateTime;
import static com.checo.ServidorCarniceria.*;
import java.time.LocalDate;
import java.time.format.DateTimeFormatter;
import java.util.*;

public class CarniceriaService {

    public static class Fila extends LinkedHashMap<String, Object> {
        public Fila() {}

        public Fila con(String clave, Object valor) {
            this.put(clave, valor);
            return this;
        }
    }

    public static String hashSHA256(String texto) {
        try {
            MessageDigest md = MessageDigest.getInstance("SHA-256");
            byte[] hash = md.digest(texto.getBytes(StandardCharsets.UTF_8));
            StringBuilder hex = new StringBuilder();
            for (byte b : hash) {
                hex.append(String.format("%02x", b));
            }
            return hex.toString();
        } catch (Exception e) {
            throw new RuntimeException("Error al cifrar contraseña", e);
        }
    }

    // =========================================================================
    // 1. CONSULTA PÚBLICA Y PRECEDENCIA DE HORARIOS (RF-14 / RN-04)
    // =========================================================================
    public Fila consultarHorarioPorFecha(Connection conn, String fechaStr) throws SQLException {
        Fila res = new Fila();
        res.put("fecha", fechaStr);

        String sqlExc = "SELECT cerrado, TIME_FORMAT(hora_apertura, '%H:%i') AS ap, TIME_FORMAT(hora_cierre, '%H:%i') AS ci, motivo " +
                        "FROM EXCEPCION_HORARIO WHERE negocio_id = 1 AND fecha = ?";
        try (PreparedStatement ps = conn.prepareStatement(sqlExc)) {
            ps.setDate(1, java.sql.Date.valueOf(fechaStr));
            try (ResultSet rs = ps.executeQuery()) {
                if (rs.next()) {
                    boolean cerrado = rs.getBoolean("cerrado");
                    String ap = rs.getString("ap");
                    String ci = rs.getString("ci");
                    res.put("origen", "EXCEPCION");
                    res.put("cerrado", cerrado);
                    res.put("hora_apertura", ap);
                    res.put("hora_cierre", ci);
                    res.put("motivo", rs.getString("motivo") != null ? rs.getString("motivo") : "Horario especial comunicado");
                    res.put("estado", cerrado ? "Cerrado (Excepción)" : ap + " - " + ci);
                    return res;
                }
            }
        }

        LocalDate fecha = LocalDate.parse(fechaStr);
        int diaSemana = fecha.getDayOfWeek().getValue();

        String sqlSem = "SELECT cerrado, TIME_FORMAT(hora_apertura, '%H:%i') AS ap, TIME_FORMAT(hora_cierre, '%H:%i') AS ci " +
                        "FROM HORARIO_SEMANAL WHERE negocio_id = 1 AND dia_semana = ?";
        try (PreparedStatement ps = conn.prepareStatement(sqlSem)) {
            ps.setInt(1, diaSemana);
            try (ResultSet rs = ps.executeQuery()) {
                if (rs.next()) {
                    boolean cerrado = rs.getBoolean("cerrado");
                    String ap = rs.getString("ap");
                    String ci = rs.getString("ci");
                    res.put("origen", "HABITUAL");
                    res.put("cerrado", cerrado);
                    res.put("hora_apertura", ap);
                    res.put("hora_cierre", ci);
                    res.put("motivo", null);
                    res.put("estado", cerrado ? "Cerrado habitualmente" : ap + " - " + ci);
                    return res;
                }
            }
        }

        res.put("origen", "SIN_REGISTRO");
        res.put("cerrado", null);
        res.put("hora_apertura", null);
        res.put("hora_cierre", null);
        res.put("motivo", "Aún no se ha configurado horario para este día.");
        res.put("estado", "Por confirmar");
        return res;
    }

    public Fila obtenerResumenPublico(String fechaStr) throws SQLException {
        try (Connection conn = ConexionDB.obtenerConexion()) {
            Fila salida = new Fila();

            try (Statement st = conn.createStatement();
                 ResultSet rs = st.executeQuery("SELECT id, nombre, telefono, zona_horaria FROM NEGOCIO WHERE id = 1")) {
                if (rs.next()) {
                    Fila neg = new Fila();
                    neg.put("id", rs.getInt("id"));
                    neg.put("nombre", rs.getString("nombre"));
                    neg.put("telefono", rs.getString("telefono"));
                    neg.put("zona_horaria", rs.getString("zona_horaria"));
                    salida.put("negocio", neg);
                }
            }

            salida.put("horarioFecha", consultarHorarioPorFecha(conn, fechaStr));

            List<Fila> semana = new ArrayList<>();
            String sqlSem = "SELECT id, dia_semana, cerrado, TIME_FORMAT(hora_apertura, '%H:%i') AS ap, TIME_FORMAT(hora_cierre, '%H:%i') AS ci " +
                            "FROM HORARIO_SEMANAL WHERE negocio_id = 1 ORDER BY dia_semana";
            try (Statement st = conn.createStatement(); ResultSet rs = st.executeQuery(sqlSem)) {
                while (rs.next()) {
                    Fila d = new Fila();
                    d.put("id", rs.getInt("id"));
                    d.put("dia_semana", rs.getInt("dia_semana"));
                    d.put("cerrado", rs.getBoolean("cerrado"));
                    d.put("hora_apertura", rs.getString("ap"));
                    d.put("hora_cierre", rs.getString("ci"));
                    semana.add(d);
                }
            }
            salida.put("horarioSemanal", semana);

            List<Fila> avisos = new ArrayList<>();
            String sqlAv = "SELECT id, titulo, contenido, DATE_FORMAT(fecha_publicacion, '%Y-%m-%d') AS fp, activo " +
                           "FROM AVISO WHERE negocio_id = 1 AND activo = TRUE ORDER BY fecha_publicacion DESC, id DESC";
            try (Statement st = conn.createStatement(); ResultSet rs = st.executeQuery(sqlAv)) {
                while (rs.next()) {
                    Fila a = new Fila();
                    a.put("id", rs.getInt("id"));
                    a.put("titulo", rs.getString("titulo"));
                    a.put("contenido", rs.getString("contenido"));
                    a.put("fecha_publicacion", rs.getString("fp"));
                    a.put("activo", rs.getBoolean("activo"));
                    avisos.add(a);
                }
            }
            salida.put("avisosActivos", avisos);

            salida.put("productosActivos", listarProductos(conn, true));
            return salida;
        }
    }

    // =========================================================================
    // 2. AUTENTICACIÓN (CU-03 / RNF-06)
    // =========================================================================
    public Fila autenticar(String usuario, String password) throws Exception {
        String hash = hashSHA256(password);
        String sql = "SELECT id, negocio_id, nombre, usuario, rol, activo FROM USUARIO WHERE usuario = ? AND password_hash = ?";
        try (Connection conn = ConexionDB.obtenerConexion();
             PreparedStatement ps = conn.prepareStatement(sql)) {
            ps.setString(1, usuario.trim());
            ps.setString(2, hash);
            try (ResultSet rs = ps.executeQuery()) {
                if (!rs.next() || !rs.getBoolean("activo")) {
                    throw new IllegalArgumentException("Credenciales inválidas o cuenta sin acceso activo.");
                }
                Fila sesion = new Fila();
                sesion.put("id", rs.getInt("id"));
                sesion.put("negocio_id", rs.getInt("negocio_id"));
                sesion.put("nombre", rs.getString("nombre"));
                sesion.put("usuario", rs.getString("usuario"));
                sesion.put("rol", rs.getString("rol"));
                return sesion;
            }
        }
    }

    // =========================================================================
    // 3. PUNTO DE VENTA CON TRANSACCIÓN ACID (RF-07 / RF-10 / RN-03 / RNF-07)
    // =========================================================================
    public List<Fila> obtenerCatalogoPOS() throws SQLException {
        try (Connection conn = ConexionDB.obtenerConexion()) {
            List<Fila> productos = listarProductos(conn, true);
            String sqlSust = "SELECT p.id, p.nombre, p.unidad_medida, p.precio_actual, p.stock_actual " +
                             "FROM PRODUCTO_SUSTITUTO ps JOIN PRODUCTO p ON ps.sustituto_id = p.id " +
                             "WHERE ps.producto_id = ? AND p.activo = TRUE AND p.stock_actual > 0";

            try (PreparedStatement ps = conn.prepareStatement(sqlSust)) {
                for (Fila prod : productos) {
                    ps.setInt(1, ((Number) prod.get("id")).intValue());
                    List<Fila> subs = new ArrayList<>();
                    try (ResultSet rs = ps.executeQuery()) {
                        while (rs.next()) {
                            Fila s = new Fila();
                            s.put("id", rs.getInt("id"));
                            s.put("nombre", rs.getString("nombre"));
                            s.put("unidad_medida", rs.getString("unidad_medida"));
                            s.put("precio_actual", rs.getDouble("precio_actual"));
                            s.put("stock_actual", rs.getDouble("stock_actual"));
                            subs.add(s);
                        }
                    }
                    prod.put("sustitutos", subs);
                }
            }
            return productos;
        }
    }

    public Fila registrarVenta(int usuarioId, String vendedorNombre, Map<String, Object> payload) throws Exception {
        String tipoVenta = opcion(payload, "tipo_venta", "MOSTRADOR", "DOMICILIO");
        String metodoPago = opcion(payload, "metodo_pago", "EFECTIVO", "TRANSFERENCIA", "TARJETA");
        List<Map<?, ?>> items = lineas(payload);
        Map<?, ?> clienteDatos = (Map<?, ?>) payload.get("cliente_datos");

        if (items == null || items.isEmpty()) {
            throw new IllegalArgumentException("No hay productos en la venta.");
        }

        Connection conn = null;
        try {
            conn = ConexionDB.obtenerConexion();
            conn.setAutoCommit(false);

            consultarListaSQL(conn, "SELECT id FROM NEGOCIO WHERE id = 1 FOR UPDATE");
            Integer clienteId = null;
            Fila clienteResumen = null;
            if (clienteDatos != null) {
                String nombreCli = Objects.toString(clienteDatos.get("nombre"), "").trim();
                String telCli = Objects.toString(clienteDatos.get("telefono"), "").trim();
                String dirCli = Objects.toString(clienteDatos.get("direccion"), "").trim();

                if (!nombreCli.isEmpty() || !telCli.isEmpty() || !dirCli.isEmpty()) {
                    String sqlCli = "INSERT INTO CLIENTE (nombre, telefono, direccion) VALUES (?, ?, ?)";
                    try (PreparedStatement psCli = conn.prepareStatement(sqlCli, Statement.RETURN_GENERATED_KEYS)) {
                        psCli.setString(1, nombreCli.isEmpty() ? "Cliente" : nombreCli);
                        psCli.setString(2, telCli);
                        psCli.setString(3, dirCli);
                        psCli.executeUpdate();
                        try (ResultSet gk = psCli.getGeneratedKeys()) {
                            if (gk.next()) clienteId = gk.getInt(1);
                        }
                    }
                    clienteResumen = new Fila()
                        .con("id", clienteId)
                        .con("nombre", nombreCli.isEmpty() ? "Cliente" : nombreCli)
                        .con("telefono", telCli)
                        .con("direccion", dirCli);
                }
            }

            BigDecimal totalVenta = BigDecimal.ZERO;
            List<Fila> detalleCalculado = new ArrayList<>();

            String sqlCheck = "SELECT nombre, unidad_medida, precio_actual, stock_actual FROM PRODUCTO WHERE id = ? AND activo = TRUE FOR UPDATE";
            String sqlDescStock = "UPDATE PRODUCTO SET stock_actual = stock_actual - ? WHERE id = ?";

            for (Map<?, ?> item : items) {
                int prodId = id(item, "producto_id");

                try (PreparedStatement psCheck = conn.prepareStatement(sqlCheck)) {
                    psCheck.setInt(1, prodId);
                    try (ResultSet rs = psCheck.executeQuery()) {
                        if (!rs.next()) {
                            throw new IllegalArgumentException("Producto no disponible.");
                        }
                        String nombreProd = rs.getString("nombre");
                        String unidad = rs.getString("unidad_medida");
                        BigDecimal precio = rs.getBigDecimal("precio_actual");
                        BigDecimal stock = rs.getBigDecimal("stock_actual");
                        BigDecimal cantidad = cantidad(item, unidad);

                        if (cantidad.compareTo(stock) > 0) {
                            throw new IllegalArgumentException("Stock insuficiente para " + nombreProd + " (Disponible: " + stock + ")");
                        }

                        BigDecimal subtotal = cantidad.multiply(precio).setScale(2, RoundingMode.HALF_UP);
                        totalVenta = totalVenta.add(subtotal);

                        try (PreparedStatement psUpd = conn.prepareStatement(sqlDescStock)) {
                            psUpd.setBigDecimal(1, cantidad);
                            psUpd.setInt(2, prodId);
                            psUpd.executeUpdate();
                        }

                        Fila det = new Fila();
                        det.put("producto_id", prodId);
                        det.put("nombre", nombreProd);
                        det.put("unidad_medida", unidad);
                        det.put("cantidad", cantidad);
                        det.put("precio_unitario_aplicado", precio);
                        det.put("subtotal", subtotal);
                        detalleCalculado.add(det);
                    }
                }
            }

            int siguienteId = 1;
            try (Statement st = conn.createStatement(); ResultSet rs = st.executeQuery("SELECT COALESCE(MAX(CAST(SUBSTRING(folio, 5) AS UNSIGNED)), 0) + 1 FROM VENTA WHERE folio LIKE 'CHK-%'")) {
                if (rs.next()) siguienteId = rs.getInt(1);
            }
            String folio = String.format(Locale.ROOT, "CHK-%04d", siguienteId);

            LocalDateTime ahora = LocalDateTime.now(ZONA).withNano(0);
            String sqlVenta = "INSERT INTO VENTA (folio, usuario_id, cliente_id, tipo_venta, metodo_pago, total, fecha_hora) VALUES (?, ?, ?, ?, ?, ?, ?)";
            int ventaIdGenerado = 0;
            try (PreparedStatement psV = conn.prepareStatement(sqlVenta, Statement.RETURN_GENERATED_KEYS)) {
                psV.setString(1, folio);
                psV.setInt(2, usuarioId);
                if (clienteId != null) psV.setInt(3, clienteId);
                else psV.setNull(3, Types.INTEGER);
                psV.setString(4, tipoVenta);
                psV.setString(5, metodoPago);
                psV.setBigDecimal(6, totalVenta);
                psV.setObject(7, ahora);
                psV.executeUpdate();
                try (ResultSet gk = psV.getGeneratedKeys()) {
                    if (gk.next()) ventaIdGenerado = gk.getInt(1);
                }
            }

            String sqlDet = "INSERT INTO DETALLE_VENTA (venta_id, producto_id, cantidad, precio_unitario_aplicado, subtotal) VALUES (?, ?, ?, ?, ?)";
            try (PreparedStatement psDet = conn.prepareStatement(sqlDet)) {
                for (Fila d : detalleCalculado) {
                    psDet.setInt(1, ventaIdGenerado);
                    psDet.setInt(2, ((Number) d.get("producto_id")).intValue());
                    psDet.setBigDecimal(3, (BigDecimal) d.get("cantidad"));
                    psDet.setBigDecimal(4, (BigDecimal) d.get("precio_unitario_aplicado"));
                    psDet.setBigDecimal(5, (BigDecimal) d.get("subtotal"));
                    psDet.addBatch();
                }
                psDet.executeBatch();
            }

            Fila negocio = obtenerNegocio(conn);
            conn.commit();

            Fila ventaResp = new Fila();
            ventaResp.put("venta_id", ventaIdGenerado);
            ventaResp.put("folio", folio);
            ventaResp.put("vendedor_nombre", vendedorNombre);
            ventaResp.put("cliente", clienteResumen);
            ventaResp.put("fecha_hora", ahora.format(DateTimeFormatter.ofPattern("dd/MM/yyyy HH:mm:ss")));
            ventaResp.put("tipo_venta", tipoVenta);
            ventaResp.put("metodo_pago", metodoPago);
            ventaResp.put("total", totalVenta);
            ventaResp.put("detalle", detalleCalculado);

            return new Fila()
                .con("negocio", negocio)
                .con("venta", ventaResp);

        } catch (Exception e) {
            if (conn != null) conn.rollback();
            throw e;
        } finally {
            if (conn != null) {
                conn.setAutoCommit(true);
                conn.close();
            }
        }
    }

    // =========================================================================
    // 4. MÉTODOS AUXILIARES Y ENTRADA DE INVENTARIO (RF-06)
    // =========================================================================
    public List<Fila> listarProductos(Connection conn, boolean soloActivos) throws SQLException {
        String sql = "SELECT id, negocio_id, nombre, categoria, unidad_medida, precio_actual, stock_actual, stock_minimo, activo FROM PRODUCTO" +
                     (soloActivos ? " WHERE activo = TRUE" : "") + " ORDER BY id";
        List<Fila> lista = new ArrayList<>();
        try (Statement st = conn.createStatement(); ResultSet rs = st.executeQuery(sql)) {
            while (rs.next()) {
                Fila p = new Fila();
                p.put("id", rs.getInt("id"));
                p.put("negocio_id", rs.getInt("negocio_id"));
                p.put("nombre", rs.getString("nombre"));
                p.put("categoria", rs.getString("categoria"));
                p.put("unidad_medida", rs.getString("unidad_medida"));
                p.put("precio_actual", rs.getDouble("precio_actual"));
                p.put("stock_actual", rs.getDouble("stock_actual"));
                p.put("stock_minimo", rs.getDouble("stock_minimo"));
                p.put("activo", rs.getBoolean("activo"));
                lista.add(p);
            }
        }
        return lista;
    }

    public void registrarEntradaInventario(int usuarioId, Map<String, Object> payload) throws Exception {
        int proveedorId = id(payload, "proveedor_id");
        String obs = texto(payload, "observaciones", 255, false);
        List<Map<?, ?>> items = lineas(payload);

        if (items == null || items.isEmpty()) {
            throw new IllegalArgumentException("Agrega al menos un producto a la entrada.");
        }

        Connection conn = null;
        try {
            conn = ConexionDB.obtenerConexion();
            conn.setAutoCommit(false);

            int entradaId = 0;
            String sqlEnt = "INSERT INTO ENTRADA_INVENTARIO (proveedor_id, usuario_id, observaciones, fecha) VALUES (?, ?, ?, ?)";
            try (PreparedStatement ps = conn.prepareStatement(sqlEnt, Statement.RETURN_GENERATED_KEYS)) {
                ps.setInt(1, proveedorId);
                ps.setInt(2, usuarioId);
                ps.setString(3, obs);
                ps.setObject(4, LocalDateTime.now(ZONA));
                ps.executeUpdate();
                try (ResultSet gk = ps.getGeneratedKeys()) {
                    if (gk.next()) entradaId = gk.getInt(1);
                }
            }

            String sqlDet = "INSERT INTO DETALLE_ENTRADA (entrada_id, producto_id, cantidad, costo_unitario) VALUES (?, ?, ?, ?)";
            String sqlSumar = "UPDATE PRODUCTO SET stock_actual = stock_actual + ? WHERE id = ?";

            for (Map<?, ?> item : items) {
                int prodId = id(item, "producto_id");
                var producto = bloquearProducto(conn, prodId);
                BigDecimal cant = cantidad(item, (String) producto.get("unidad_medida"));
                BigDecimal costo = decimal(item, "costo_unitario", 2, false);

                try (PreparedStatement psD = conn.prepareStatement(sqlDet);
                     PreparedStatement psS = conn.prepareStatement(sqlSumar)) {
                    psD.setInt(1, entradaId);
                    psD.setInt(2, prodId);
                    psD.setBigDecimal(3, cant);
                    psD.setBigDecimal(4, costo);
                    psD.executeUpdate();

                    psS.setBigDecimal(1, cant);
                    psS.setInt(2, prodId);
                    psS.executeUpdate();
                }
            }

            conn.commit();
        } catch (Exception e) {
            if (conn != null) conn.rollback();
            throw e;
        } finally {
            if (conn != null) {
                conn.setAutoCommit(true);
                conn.close();
            }
        }
    }
    public Fila obtenerNegocio(Connection conn) throws SQLException {
        return consultarListaSQL(conn, "SELECT id, nombre, telefono, zona_horaria FROM NEGOCIO WHERE id = 1").get(0);
    }

    public void registrarMerma(int usuarioId, Map<String, Object> datos) throws SQLException {
        int productoId = id(datos, "producto_id");
        String motivo = texto(datos, "motivo", 200, true);
        try (Connection conn = ConexionDB.obtenerConexion()) {
            conn.setAutoCommit(false);
            try {
                Fila producto = bloquearProducto(conn, productoId);
                BigDecimal cantidad = cantidad(datos, (String) producto.get("unidad_medida"));
                if (cantidad.compareTo((BigDecimal) producto.get("stock_actual")) > 0) {
                    throw new IllegalArgumentException("Stock insuficiente para registrar merma.");
                }
                ejecutar(conn, "UPDATE PRODUCTO SET stock_actual = stock_actual - ? WHERE id = ?", cantidad, productoId);
                ejecutar(conn, "INSERT INTO MERMA (producto_id, usuario_id, cantidad, motivo, fecha) VALUES (?, ?, ?, ?, ?)",
                    productoId, usuarioId, cantidad, motivo, LocalDate.now(ZONA));
                conn.commit();
            } catch (SQLException | RuntimeException e) {
                conn.rollback();
                throw e;
            }
        }
    }

    public void guardarProducto(Map<String, Object> datos) throws SQLException {
        String nombre = texto(datos, "nombre", 120, true);
        String categoria = opcion(datos, "categoria", "CARNICERIA", "ABARROTES");
        String unidad = opcion(datos, "unidad_medida", "KG", "PIEZA");
        int escala = unidad.equals("KG") ? 3 : 0;
        BigDecimal precio = decimal(datos, "precio_actual", 2, false);
        BigDecimal stock = decimal(datos, "stock_actual", escala, false);
        BigDecimal minimo = decimal(datos, "stock_minimo", escala, false);
        if (!(datos.get("activo") instanceof Boolean activo)) throw new IllegalArgumentException("Estado inválido.");
        try (Connection conn = ConexionDB.obtenerConexion()) {
            if (datos.get("id") == null) {
                ejecutar(conn, """
                    INSERT INTO PRODUCTO (negocio_id, nombre, categoria, unidad_medida, precio_actual, stock_actual, stock_minimo, activo)
                    VALUES (1, ?, ?, ?, ?, ?, ?, ?)
                    """, nombre, categoria, unidad, precio, stock, minimo, activo);
                return;
            }
            int productoId = id(datos, "id");
            conn.setAutoCommit(false);
            try {
                var actuales = consultarListaSQL(conn, "SELECT stock_actual FROM PRODUCTO WHERE id = ? FOR UPDATE", productoId);
                if (actuales.isEmpty()) throw new IllegalArgumentException("Producto no encontrado.");
                if (datos.get("stock_original") != null) {
                    var original = decimal(datos, "stock_original", 3, false);
                    var actual = (BigDecimal) actuales.get(0).get("stock_actual");
                    if (actual.compareTo(original) != 0) {
                        throw new IllegalArgumentException("El inventario cambió. Recarga el producto y vuelve a editarlo.");
                    }
                }
                ejecutar(conn, """
                    UPDATE PRODUCTO SET nombre=?, categoria=?, unidad_medida=?, precio_actual=?, stock_actual=?, stock_minimo=?, activo=?
                    WHERE id=?
                    """, nombre, categoria, unidad, precio, stock, minimo, activo, productoId);
                conn.commit();
            } catch (SQLException | RuntimeException e) {
                conn.rollback();
                throw e;
            }
        }
    }

    private static List<Map<?, ?>> lineas(Map<String, Object> datos) {
        if (!(datos.get("items") instanceof List<?> items) || items.isEmpty()) {
            throw new IllegalArgumentException("Agrega al menos un producto.");
        }
        List<Map<?, ?>> lineas = new ArrayList<>();
        Set<Integer> productos = new HashSet<>();
        for (Object item : items) {
            if (!(item instanceof Map<?, ?> linea) || !productos.add(id(linea, "producto_id"))) {
                throw new IllegalArgumentException("Cada producto debe aparecer una sola vez.");
            }
            lineas.add(linea);
        }
        lineas.sort(Comparator.comparingInt(d -> id(d, "producto_id")));
        return lineas;
    }

    private static String opcion(Map<?, ?> datos, String campo, String... permitidos) {
        String valor = Objects.toString(datos.get(campo), "");
        if (!Arrays.asList(permitidos).contains(valor)) throw new IllegalArgumentException("Opción inválida para " + campo + ".");
        return valor;
    }

    private static BigDecimal decimal(Map<?, ?> datos, String campo, int escala, boolean positivo) {
        try {
            BigDecimal valor = new BigDecimal(Objects.toString(datos.get(campo), "")).setScale(escala, RoundingMode.UNNECESSARY);
            if (valor.signum() < 0 || (positivo && valor.signum() == 0)) throw new NumberFormatException();
            return valor;
        } catch (ArithmeticException | NumberFormatException e) {
            throw new IllegalArgumentException("Cantidad o importe inválido en " + campo + ".");
        }
    }

    private static Fila bloquearProducto(Connection conn, int id) throws SQLException {
        var productos = consultarListaSQL(conn, """
            SELECT id, nombre, unidad_medida, stock_actual FROM PRODUCTO WHERE id = ? AND activo = TRUE FOR UPDATE
            """, id);
        if (productos.isEmpty()) throw new IllegalArgumentException("Producto no disponible.");
        return productos.get(0);
    }

    private static BigDecimal cantidad(Map<?, ?> linea, String unidad) {
        return decimal(linea, "cantidad", "PIEZA".equals(unidad) ? 0 : 3, true);
    }

    private static void ejecutar(Connection conn, String sql, Object... argumentos) throws SQLException {
        try (PreparedStatement ps = conn.prepareStatement(sql)) {
            parametros(ps, argumentos);
            ps.executeUpdate();
        }
    }
}
