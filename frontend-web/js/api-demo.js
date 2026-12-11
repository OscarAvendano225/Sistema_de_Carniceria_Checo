// js/api.js
// Capa de acceso a datos (hoy lee/escribe en localStorage; en Fase 4 usará fetch a Java)

const DEMO_SESSION_KEY = "carniceria_checo_demo_sesion";

const CarniceriaDemoAPI = {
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
            avisosActivos: db.avisos.filter(a => a.activo).sort((a, b) => b.fecha_publicacion.localeCompare(a.fecha_publicacion) || b.id - a.id),
            productosActivos: db.productos.filter(p => p.activo)
        };
    },

    // ==========================================
    // AUTENTICACIÓN Y SESIÓN (CU-03 / RNF-05 / RNF-06)
    // ==========================================
    async iniciarSesion(usuarioInput, passwordInput, area) {
        const db = obtenerDB();
        const user = db.usuarios.find(
            u => u.usuario.toLowerCase() === usuarioInput.trim().toLowerCase() && u.password === passwordInput
        );

        if (!user || !user.activo) {
            throw new Error("Credenciales inválidas o cuenta sin acceso activo.");
        }

        if (area === "ADMIN" && user.rol !== "ADMIN") {
            throw new Error("El vendedor solo puede acceder al mostrador.");
        }

        const sesion = {
            id: user.id,
            negocio_id: user.negocio_id,
            nombre: user.nombre,
            usuario: user.usuario,
            rol: user.rol
        };

        sessionStorage.setItem(DEMO_SESSION_KEY, JSON.stringify(sesion));
        return sesion;
    },

    obtenerSesionActual() {
        const raw = sessionStorage.getItem(DEMO_SESSION_KEY);
        return raw ? JSON.parse(raw) : null;
    },

    verificarPermisoAdmin() {
        const sesion = this.obtenerSesionActual();
        if (!sesion || sesion.rol !== "ADMIN") {
            throw new Error("Acceso denegado: se requieren privilegios de Administrador.");
        }
        return sesion;
    },

    cerrarSesion() {
        sessionStorage.removeItem(DEMO_SESSION_KEY);
    },

    // ==========================================
    // PUNTO DE VENTA, SUSTITUTOS Y MERMAS (Fase 2)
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

    async registrarVenta({ tipo_venta, metodo_pago, cliente_datos, items }) {
        const sesion = this.obtenerSesionActual();
        if (!sesion) {
            throw new Error("Sesión no válida. Inicia sesión nuevamente.");
        }
        if (!items || items.length === 0) {
            throw new Error("No hay productos en la venta.");
        }

        const db = obtenerDB();

        for (const item of items) {
            const prodDB = db.productos.find(p => p.id === item.producto_id && p.activo);
            if (!prodDB) {
                throw new Error(`El producto "${item.nombre}" ya no está disponible.`);
            }
            if (item.cantidad <= 0 || item.cantidad > prodDB.stock_actual) {
                throw new Error(`Stock insuficiente para "${prodDB.nombre}". Disponible: ${prodDB.stock_actual}.`);
            }
        }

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

        const siguienteNumero = db.ventas.length + 1;
        const folio = `CHK-${String(siguienteNumero).padStart(4, "0")}`;

        const ahora = new Date();
        const yyyy = ahora.getFullYear();
        const mm = String(ahora.getMonth() + 1).padStart(2, "0");
        const dd = String(ahora.getDate()).padStart(2, "0");
        const fechaIso = `${yyyy}-${mm}-${dd}`;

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
            fecha_iso: fechaIso,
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
            fecha: fechaNegocio()
        };

        db.mermas.push(registroMerma);
        guardarDB(db);

        return registroMerma;
    },

    // ==========================================
    // MÓDULO ADMINISTRATIVO (Fase 3 / ACT-03)
    // ==========================================
    async obtenerResumenAdmin() {
        this.verificarPermisoAdmin();
        const db = obtenerDB();
        db.entradas = db.entradas || [];

        return {
            negocio: db.negocio,
            productos: db.productos,
            sustitutos: db.producto_sustituto,
            proveedores: db.proveedores,
            entradas: [...db.entradas].reverse(),
            ventas: [...db.ventas].reverse(),
            mermas: [...db.mermas].reverse(),
            horarioSemanal: [...db.horario_semanal].sort((a, b) => a.dia_semana - b.dia_semana),
            excepciones: [...db.excepcion_horario].sort((a, b) => a.fecha.localeCompare(b.fecha)),
            avisos: [...db.avisos].reverse()
        };
    },

    // CU-04 / RF-01: Crear o editar producto
    async guardarProducto({ id, nombre, categoria, unidad_medida, precio_actual, stock_actual, stock_minimo, activo }) {
        this.verificarPermisoAdmin();
        const db = obtenerDB();

        if (!nombre || nombre.trim().length < 2) {
            throw new Error("El nombre del producto es obligatorio.");
        }
        if (isNaN(precio_actual) || precio_actual < 0 || isNaN(stock_actual) || stock_actual < 0 || isNaN(stock_minimo) || stock_minimo < 0) {
            throw new Error("Precio y existencias deben ser valores numéricos mayores o iguales a cero.");
        }

        if (id) {
            const prod = db.productos.find(p => p.id === Number(id));
            if (!prod) throw new Error("Producto no encontrado.");
            prod.nombre = nombre.trim();
            prod.categoria = categoria;
            prod.unidad_medida = unidad_medida;
            prod.precio_actual = Number(precio_actual.toFixed(2));
            prod.stock_actual = Number(stock_actual.toFixed(3));
            prod.stock_minimo = Number(stock_minimo.toFixed(3));
            prod.activo = Boolean(activo);
        } else {
            const nuevoId = db.productos.length > 0 ? Math.max(...db.productos.map(p => p.id)) + 1 : 1;
            db.productos.push({
                id: nuevoId,
                negocio_id: db.negocio.id,
                nombre: nombre.trim(),
                categoria,
                unidad_medida,
                precio_actual: Number(precio_actual.toFixed(2)),
                stock_actual: Number(stock_actual.toFixed(3)),
                stock_minimo: Number(stock_minimo.toFixed(3)),
                activo: Boolean(activo)
            });
        }

        guardarDB(db);
    },

    async toggleEstadoProducto(productoId) {
        this.verificarPermisoAdmin();
        const db = obtenerDB();
        const prod = db.productos.find(p => p.id === Number(productoId));
        if (!prod) throw new Error("Producto no encontrado.");
        prod.activo = !prod.activo;
        guardarDB(db);
    },

    // CU-04 / RF-02: Vincular y desvincular productos sustitutos
    async agregarSustituto(productoId, sustitutoId) {
        this.verificarPermisoAdmin();
        const pId = Number(productoId);
        const sId = Number(sustitutoId);

        if (pId === sId) {
            throw new Error("Un producto no puede ser sustituto de sí mismo.");
        }

        const db = obtenerDB();
        const yaExiste = db.producto_sustituto.some(r => r.producto_id === pId && r.sustituto_id === sId);
        if (yaExiste) {
            throw new Error("Esa relación de producto sustituto ya está registrada.");
        }

        db.producto_sustituto.push({ producto_id: pId, sustituto_id: sId });
        guardarDB(db);
    },

    async eliminarSustituto(productoId, sustitutoId) {
        this.verificarPermisoAdmin();
        const db = obtenerDB();
        db.producto_sustituto = db.producto_sustituto.filter(
            r => !(r.producto_id === Number(productoId) && r.sustituto_id === Number(sustitutoId))
        );
        guardarDB(db);
    },

    // CU-05 / RF-05: Directorio de proveedores
    async guardarProveedor({ id, nombre_comercial, contacto, telefono, notas }) {
        this.verificarPermisoAdmin();
        if (!nombre_comercial || nombre_comercial.trim().length < 2) {
            throw new Error("El nombre comercial del proveedor es obligatorio.");
        }

        const db = obtenerDB();
        if (id) {
            const prov = db.proveedores.find(p => p.id === Number(id));
            if (!prov) throw new Error("Proveedor no encontrado.");
            prov.nombre_comercial = nombre_comercial.trim();
            prov.contacto = contacto.trim();
            prov.telefono = telefono.trim();
            prov.notas = notas.trim();
        } else {
            const nuevoId = db.proveedores.length > 0 ? Math.max(...db.proveedores.map(p => p.id)) + 1 : 1;
            db.proveedores.push({
                id: nuevoId,
                nombre_comercial: nombre_comercial.trim(),
                contacto: contacto.trim(),
                telefono: telefono.trim(),
                notas: notas.trim()
            });
        }

        guardarDB(db);
    },

    // CU-05 / RF-06 / RN-03 / RNF-07: Nota de entrada de mercancía que suma al inventario
    async registrarEntradaInventario({ proveedor_id, observaciones, items }) {
        const sesion = this.verificarPermisoAdmin();
        if (!proveedor_id) throw new Error("Selecciona un proveedor válido.");
        if (!items || items.length === 0) throw new Error("Agrega al menos un producto a la nota de entrada.");

        const db = obtenerDB();
        db.entradas = db.entradas || [];

        const proveedor = db.proveedores.find(p => p.id === Number(proveedor_id));
        if (!proveedor) throw new Error("Proveedor no encontrado.");

        // Validar antes de modificar inventario (Integridad RNF-07)
        for (const item of items) {
            const prod = db.productos.find(p => p.id === Number(item.producto_id));
            if (!prod) throw new Error(`Producto ID ${item.producto_id} no encontrado.`);
            if (isNaN(item.cantidad) || item.cantidad <= 0) {
                throw new Error(`Cantidad inválida para "${prod.nombre}".`);
            }
        }

        let costoTotalNota = 0;
        const detalleEntrada = items.map(item => {
            const prod = db.productos.find(p => p.id === Number(item.producto_id));
            prod.stock_actual = Number((prod.stock_actual + item.cantidad).toFixed(3));
            const subtotalCosto = Number((item.cantidad * item.costo_unitario).toFixed(2));
            costoTotalNota = Number((costoTotalNota + subtotalCosto).toFixed(2));

            return {
                producto_id: prod.id,
                producto_nombre: prod.nombre,
                unidad_medida: prod.unidad_medida,
                cantidad: item.cantidad,
                costo_unitario: item.costo_unitario,
                subtotal: subtotalCosto
            };
        });

        const nuevaEntrada = {
            entrada_id: db.entradas.length + 1,
            proveedor_id: proveedor.id,
            proveedor_nombre: proveedor.nombre_comercial,
            usuario_id: sesion.id,
            usuario_nombre: sesion.nombre,
            fecha: new Date().toLocaleString("es-MX", {
                year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit"
            }),
            observaciones: observaciones.trim(),
            total_costo: costoTotalNota,
            detalle: detalleEntrada
        };

        db.entradas.push(nuevaEntrada);
        guardarDB(db);
        return nuevaEntrada;
    },

    // CU-07 / RF-11: Historial de ventas filtrado por fechas
    async consultarHistorialVentas({ fechaInicio, fechaFin }) {
        this.verificarPermisoAdmin();
        const db = obtenerDB();

        const filtradas = db.ventas.filter(v => {
            const fechaVenta = v.fecha_iso || "";
            if (fechaInicio && fechaVenta < fechaInicio) return false;
            if (fechaFin && fechaVenta > fechaFin) return false;
            return true;
        });

        const totalAcumulado = filtradas.reduce((acc, v) => acc + v.total, 0);

        return {
            negocio: db.negocio,
            ventas: [...filtradas].reverse(),
            totalAcumulado: Number(totalAcumulado.toFixed(2))
        };
    },

    // CU-08 / RF-12: Actualizar horario semanal habitual (Lunes a Domingo)
    async actualizarHorarioSemanal(diasConfigurados) {
        this.verificarPermisoAdmin();
        const db = obtenerDB();

        for (const d of diasConfigurados) {
            if (!d.cerrado) {
                if (!d.hora_apertura || !d.hora_cierre || d.hora_apertura >= d.hora_cierre) {
                    throw new Error(`El horario del día ${d.dia_semana} es inválido (la apertura debe ser anterior al cierre).`);
                }
            }
        }

        db.horario_semanal = diasConfigurados.map((d, idx) => ({
            id: idx + 1,
            negocio_id: db.negocio.id,
            dia_semana: d.dia_semana,
            cerrado: Boolean(d.cerrado),
            hora_apertura: d.cerrado ? null : d.hora_apertura,
            hora_cierre: d.cerrado ? null : d.hora_cierre
        }));

        guardarDB(db);
    },

    // CU-08 / RF-12: Registrar o actualizar excepción por fecha específica
    async guardarExcepcionHorario({ fecha, cerrado, hora_apertura, hora_cierre, motivo }) {
        this.verificarPermisoAdmin();
        if (!fecha) throw new Error("Debes seleccionar una fecha específica.");

        if (!cerrado) {
            if (!hora_apertura || !hora_cierre || hora_apertura >= hora_cierre) {
                throw new Error("La hora de apertura debe ser anterior a la hora de cierre.");
            }
        }

        const db = obtenerDB();
        const existente = db.excepcion_horario.find(e => e.fecha === fecha);

        if (existente) {
            existente.cerrado = Boolean(cerrado);
            existente.hora_apertura = cerrado ? null : hora_apertura;
            existente.hora_cierre = cerrado ? null : hora_cierre;
            existente.motivo = motivo.trim();
        } else {
            const nuevoId = db.excepcion_horario.length > 0 ? Math.max(...db.excepcion_horario.map(e => e.id)) + 1 : 1;
            db.excepcion_horario.push({
                id: nuevoId,
                negocio_id: db.negocio.id,
                fecha,
                cerrado: Boolean(cerrado),
                hora_apertura: cerrado ? null : hora_apertura,
                hora_cierre: cerrado ? null : hora_cierre,
                motivo: motivo.trim()
            });
        }

        guardarDB(db);
    },

    async eliminarExcepcionHorario(excepcionId) {
        this.verificarPermisoAdmin();
        const db = obtenerDB();
        db.excepcion_horario = db.excepcion_horario.filter(e => e.id !== Number(excepcionId));
        guardarDB(db);
    },

    // CU-08 / RF-13: Gestión de avisos comerciales
    async crearAviso({ titulo, contenido }) {
        this.verificarPermisoAdmin();
        if (!titulo || !contenido) {
            throw new Error("El título y contenido del aviso son obligatorios.");
        }

        const db = obtenerDB();
        const nuevoId = db.avisos.length > 0 ? Math.max(...db.avisos.map(a => a.id)) + 1 : 1;
        const fechaPub = fechaNegocio();

        db.avisos.push({
            id: nuevoId,
            negocio_id: db.negocio.id,
            titulo: titulo.trim(),
            contenido: contenido.trim(),
            fecha_publicacion: fechaPub,
            activo: true
        });

        guardarDB(db);
    },

    async toggleEstadoAviso(avisoId) {
        this.verificarPermisoAdmin();
        const db = obtenerDB();
        const aviso = db.avisos.find(a => a.id === Number(avisoId));
        if (!aviso) throw new Error("Aviso no encontrado.");
        aviso.activo = !aviso.activo;
        guardarDB(db);
    },

    async eliminarAviso(avisoId) {
        this.verificarPermisoAdmin();
        const db = obtenerDB();
        db.avisos = db.avisos.filter(a => a.id !== Number(avisoId));
        guardarDB(db);
    }
};