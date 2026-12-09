// js/api.js
// Capa de acceso a datos (hoy lee/escribe en localStorage; en Fase 4 usará fetch a Java)

const SESSION_KEY = "carniceria_checo_sesion_v1";

const CarniceriaAPI = {
    // ==========================================
    // MÓDULO PÚBLICO (Fase 1)
    // ==========================================
    async consultarHorarioPorFecha(fechaStr) {
        const db = obtenerDB();

        const excepcion = db.excepcion_horario.find(e => e.fecha === fechaStr);
        if (excepcion) {
            return {
                fecha: fechaStr,
                origen: "EXCEPCION",
                cerrado: excepcion.cerrado,
                hora_apertura: excepcion.hora_apertura,
                hora_cierre: excepcion.hora_cierre,
                motivo: excepcion.motivo || "Horario especial comunicado",
                estado: excepcion.cerrado ? "Cerrado (Excepción)" : `${excepcion.hora_apertura} - ${excepcion.hora_cierre}`
            };
        }

        const [anio, mes, dia] = fechaStr.split("-").map(Number);
        const fechaLocal = new Date(anio, mes - 1, dia);
        const jsDay = fechaLocal.getDay();
        const diaSemana = jsDay === 0 ? 7 : jsDay;

        const habitual = db.horario_semanal.find(h => h.dia_semana === diaSemana);
        if (habitual) {
            return {
                fecha: fechaStr,
                origen: "HABITUAL",
                cerrado: habitual.cerrado,
                hora_apertura: habitual.hora_apertura,
                hora_cierre: habitual.hora_cierre,
                motivo: null,
                estado: habitual.cerrado ? "Cerrado habitualmente" : `${habitual.hora_apertura} - ${habitual.hora_cierre}`
            };
        }

        return {
            fecha: fechaStr,
            origen: "SIN_REGISTRO",
            cerrado: null,
            hora_apertura: null,
            hora_cierre: null,
            motivo: "Aún no se ha configurado horario para este día.",
            estado: "Por confirmar"
        };
    },

    async obtenerResumenPublico(fechaConsulta) {
        const db = obtenerDB();
        const horarioFecha = await this.consultarHorarioPorFecha(fechaConsulta);

        return {
            negocio: db.negocio,
            horarioFecha,
            horarioSemanal: [...db.horario_semanal].sort((a, b) => a.dia_semana - b.dia_semana),
            avisosActivos: db.avisos.filter(a => a.activo),
            productosActivos: db.productos.filter(p => p.activo)
        };
    },

    // ==========================================
    // AUTENTICACIÓN Y SESIÓN (CU-03 / RNF-05 / RNF-06)
    // ==========================================
    async iniciarSesion(usuarioInput, passwordInput) {
        const db = obtenerDB();
        const user = db.usuarios.find(
            u => u.usuario.toLowerCase() === usuarioInput.trim().toLowerCase() && u.password === passwordInput
        );

        // Mensaje genérico sin revelar si el usuario existe o está inactivo (RNF-06)
        if (!user || !user.activo) {
            throw new Error("Credenciales inválidas o cuenta sin acceso activo.");
        }

        const sesion = {
            id: user.id,
            negocio_id: user.negocio_id,
            nombre: user.nombre,
            usuario: user.usuario,
            rol: user.rol
        };

        sessionStorage.setItem(SESSION_KEY, JSON.stringify(sesion));
        return sesion;
    },

    obtenerSesionActual() {
        const raw = sessionStorage.getItem(SESSION_KEY);
        return raw ? JSON.parse(raw) : null;
    },

    cerrarSesion() {
        sessionStorage.removeItem(SESSION_KEY);
    },

    // ==========================================
    // PUNTO DE VENTA, SUSTITUTOS Y MERMAS (CU-06 / CU-07)
    // ==========================================
    async obtenerCatalogoPOS() {
        const db = obtenerDB();
        const productosActivos = db.productos.filter(p => p.activo);

        return productosActivos.map(prod => {
            const idsSustitutos = db.producto_sustituto
                .filter(rel => rel.producto_id === prod.id)
                .map(rel => rel.sustituto_id);

            const sustitutosDisponibles = productosActivos.filter(
                p => idsSustitutos.includes(p.id) && p.stock_actual > 0
            );

            return {
                ...prod,
                sustitutos: sustitutosDisponibles
            };
        });
    },

    async buscarClientePorTelefono(telefono) {
        const db = obtenerDB();
        return db.clientes.find(c => c.telefono === telefono.trim()) || null;
    },

    /**
     * Registra una venta completa de forma atómica (RF-07, RF-09, RF-10, RN-02, RN-03, RN-05)
     */
    async registrarVenta({ tipo_venta, metodo_pago, cliente_datos, items }) {
        const sesion = this.obtenerSesionActual();
        if (!sesion) {
            throw new Error("Sesión no válida. Inicia sesión nuevamente.");
        }
        if (!items || items.length === 0) {
            throw new Error("No hay productos en la venta.");
        }

        const db = obtenerDB();

        // 1. Validar existencias antes de modificar nada (RN-02 / RNF-07)
        for (const item of items) {
            const prodDB = db.productos.find(p => p.id === item.producto_id && p.activo);
            if (!prodDB) {
                throw new Error(`El producto "${item.nombre}" ya no está disponible.`);
            }
            if (item.cantidad <= 0 || item.cantidad > prodDB.stock_actual) {
                throw new Error(`Stock insuficiente para "${prodDB.nombre}". Disponible: ${prodDB.stock_actual}.`);
            }
        }

        // 2. Gestionar cliente opcional para entregas a domicilio / encargos (RF-09)
        let clienteId = null;
        let clienteResumen = null;

        if (cliente_datos && (cliente_datos.nombre || cliente_datos.telefono)) {
            let clienteExistente = cliente_datos.telefono
                ? db.clientes.find(c => c.telefono === cliente_datos.telefono.trim())
                : null;

            if (clienteExistente) {
                clienteExistente.nombre = cliente_datos.nombre.trim() || clienteExistente.nombre;
                clienteExistente.direccion = cliente_datos.direccion.trim() || clienteExistente.direccion;
                clienteId = clienteExistente.id;
                clienteResumen = { ...clienteExistente };
            } else {
                const nuevoIdCliente = db.clientes.length > 0 ? Math.max(...db.clientes.map(c => c.id)) + 1 : 1;
                const nuevoCliente = {
                    id: nuevoIdCliente,
                    nombre: cliente_datos.nombre.trim() || "Cliente Mostrador",
                    telefono: cliente_datos.telefono.trim(),
                    direccion: cliente_datos.direccion.trim()
                };
                db.clientes.push(nuevoCliente);
                clienteId = nuevoCliente.id;
                clienteResumen = nuevoCliente;
            }
        }

        // 3. Descontar inventario y construir detalle de venta (RN-01, RN-03)
        let totalVenta = 0;
        const detalleVenta = items.map(item => {
            const prodDB = db.productos.find(p => p.id === item.producto_id);
            prodDB.stock_actual = Number((prodDB.stock_actual - item.cantidad).toFixed(3));

            const subtotal = Number((item.cantidad * prodDB.precio_actual).toFixed(2));
            totalVenta = Number((totalVenta + subtotal).toFixed(2));

            return {
                producto_id: prodDB.id,
                nombre: prodDB.nombre,
                unidad_medida: prodDB.unidad_medida,
                cantidad: item.cantidad,
                precio_unitario_aplicado: prodDB.precio_actual,
                subtotal
            };
        });

        // 4. Generar folio único consecutivo e inalterable (RN-05)
        const siguienteNumero = db.ventas.length + 1;
        const folio = `CHK-${String(siguienteNumero).padStart(4, "0")}`;

        const ahora = new Date();
        const fechaHora = ahora.toLocaleString("es-MX", {
            year: "numeric",
            month: "2-digit",
            day: "2-digit",
            hour: "2-digit",
            minute: "2-digit",
            second: "2-digit"
        });

        const nuevaVenta = {
            venta_id: siguienteNumero,
            folio,
            usuario_id: sesion.id,
            vendedor_nombre: sesion.nombre,
            cliente_id: clienteId,
            cliente: clienteResumen,
            fecha_hora: fechaHora,
            fecha_iso: ahora.toISOString().slice(0, 10),
            tipo_venta,
            metodo_pago,
            total: totalVenta,
            detalle: detalleVenta
        };

        db.ventas.push(nuevaVenta);
        guardarDB(db);

        return {
            negocio: db.negocio,
            venta: nuevaVenta
        };
    },

    /**
     * Registra una merma o ajuste de salida descontando stock (RF-04 / RN-03)
     */
    async registrarMerma({ producto_id, cantidad, motivo }) {
        const sesion = this.obtenerSesionActual();
        if (!sesion) {
            throw new Error("Sesión no válida.");
        }

        const db = obtenerDB();
        const prodDB = db.productos.find(p => p.id === Number(producto_id));

        if (!prodDB) {
            throw new Error("Producto no encontrado.");
        }
        if (isNaN(cantidad) || cantidad <= 0) {
            throw new Error("La cantidad de merma debe ser mayor a cero.");
        }
        if (cantidad > prodDB.stock_actual) {
            throw new Error(`No puedes descontar ${cantidad} porque el stock actual es ${prodDB.stock_actual}.`);
        }

        prodDB.stock_actual = Number((prodDB.stock_actual - cantidad).toFixed(3));

        const nuevoIdMerma = db.mermas.length + 1;
        const registroMerma = {
            id: nuevoIdMerma,
            producto_id: prodDB.id,
            producto_nombre: prodDB.nombre,
            usuario_id: sesion.id,
            usuario_nombre: sesion.nombre,
            cantidad,
            motivo: motivo.trim(),
            fecha: new Date().toISOString().slice(0, 10)
        };

        db.mermas.push(registroMerma);
        guardarDB(db);

        return registroMerma;
    }
};