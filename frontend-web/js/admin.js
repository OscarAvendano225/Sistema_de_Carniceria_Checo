// js/admin.js
// Lógica del Panel de Administración (ACT-03: Administrador / Dueño)

const DIAS_SEMANA_ADMIN = {
    1: "Lunes", 2: "Martes", 3: "Miércoles", 4: "Jueves", 5: "Viernes", 6: "Sábado", 7: "Domingo"
};

let estadoAdmin = {
    datos: null,
    lineasEntrada: [] // { producto_id, producto_nombre, unidad_medida, cantidad, costo_unitario }
};

let modalProdInstancia = null;
let modalTicketAdminInstancia = null;

document.addEventListener("DOMContentLoaded", async () => {
    // 1. Verificar sesión y rol ADMIN (RNF-05)
    const sesion = CarniceriaAPI.obtenerSesionActual();
    if (!sesion || sesion.rol !== "ADMIN") {
        window.location.href = "login.html";
        return;
    }

    document.getElementById("infoAdminNav").innerHTML =
        `<i class="bi bi-person-check-fill me-1"></i> ${escaparHTML(sesion.nombre)} (ADMIN)`;

    modalProdInstancia = new bootstrap.Modal(document.getElementById("modalProducto"));
    modalTicketAdminInstancia = new bootstrap.Modal(document.getElementById("modalTicketAdmin"));

    configurarEventosAdmin();
    await recargarTodoAdmin().catch(informarError);
});

function configurarEventosAdmin() {
    document.getElementById("btnCerrarSesionAdmin").addEventListener("click", async () => {
        try {
            await CarniceriaAPI.cerrarSesion();
        } finally {
            window.location.href = "login.html";
        }
    });

    // Catálogo y Sustitutos
    document.getElementById("buscadorAdminProducto").addEventListener("input", renderizarTablaProductosAdmin);
    document.getElementById("btnNuevoProducto").addEventListener("click", abrirModalNuevoProducto);
    document.getElementById("formProducto").addEventListener("submit", guardarFormularioProducto);
    document.getElementById("formSustituto").addEventListener("submit", vincularSustituto);

    // Proveedores y Entradas
    document.getElementById("formProveedor").addEventListener("submit", guardarFormularioProveedor);
    document.getElementById("btnCancelarEdicionProv").addEventListener("click", limpiarFormularioProveedor);
    document.getElementById("btnAgregarLineaEntrada").addEventListener("click", agregarLineaEntrada);
    document.getElementById("btnGuardarEntrada").addEventListener("click", confirmarEntradaInventario);

    // Historial de Ventas
    document.getElementById("btnFiltrarVentas").addEventListener("click", filtrarVentasAdmin);
    document.getElementById("btnLimpiarFiltroVentas").addEventListener("click", () => {
        document.getElementById("filtroVentaInicio").value = "";
        document.getElementById("filtroVentaFin").value = "";
        filtrarVentasAdmin();
    });

    // Horarios y Avisos
    document.getElementById("formSemanaHabitual").addEventListener("submit", guardarSemanaHabitual);
    document.getElementById("excCerrado").addEventListener("change", (e) => {
        document.getElementById("excApertura").disabled = e.target.checked;
        document.getElementById("excCierre").disabled = e.target.checked;
    });
    document.getElementById("formExcepcion").addEventListener("submit", guardarExcepcion);
    document.getElementById("formAviso").addEventListener("submit", publicarNuevoAviso);
}

async function recargarTodoAdmin() {
    estadoAdmin.datos = await CarniceriaAPI.obtenerResumenAdmin();
    const d = estadoAdmin.datos;
    estadoAdmin.ventasVisibles = d.ventas;

    // KPIs superiores y alerta de stock mínimo (RF-03)
    const activos = d.productos.filter(p => p.activo);
    const bajos = activos.filter(p => p.stock_actual <= p.stock_minimo);
    const sumaVentas = d.ventas.reduce((acc, v) => acc + v.total, 0);

    document.getElementById("kpiTotalProductos").textContent = activos.length;
    document.getElementById("kpiAlertasStock").textContent = bajos.length;
    document.getElementById("kpiVentasTotal").textContent = `$${sumaVentas.toFixed(2)}`;
    document.getElementById("kpiAvisosActivos").textContent = d.avisos.filter(a => a.activo).length;

    const badgeTab = document.getElementById("badgeAlertasTab");
    if (bajos.length > 0) {
        badgeTab.textContent = bajos.length;
        badgeTab.classList.remove("d-none");
    } else {
        badgeTab.classList.add("d-none");
    }

    renderizarTablaProductosAdmin();
    renderizarSustitutosAdmin();
    renderizarProveedoresYEntradas();
    renderizarHistorialVentasAdmin(d.ventas, sumaVentas);
    renderizarMermasAdmin(d.mermas);
    renderizarHorariosYAvisosAdmin();
}

// ==========================================
// 1. CATÁLOGO Y SUSTITUTOS (CU-04)
// ==========================================
function renderizarTablaProductosAdmin() {
    const filtro = document.getElementById("buscadorAdminProducto").value.trim().toLowerCase();
    const tbody = document.getElementById("tablaAdminProductos");

    const lista = estadoAdmin.datos.productos.filter(p => p.nombre.toLowerCase().includes(filtro));

    tbody.innerHTML = lista.map(prod => {
        const u = prod.unidad_medida === "KG" ? "kg" : "pza";
        const alertaMinimo = prod.activo && prod.stock_actual <= prod.stock_minimo;

        return `
            <tr class="${alertaMinimo ? "table-warning" : (!prod.activo ? "table-secondary text-muted" : "")}">
                <td class="fw-semibold">${escaparHTML(prod.nombre)}</td>
                <td>${prod.categoria}</td>
                <td>$${prod.precio_actual.toFixed(2)} / ${u}</td>
                <td>
                    <span class="fw-bold ${alertaMinimo ? "text-danger" : ""}">${prod.stock_actual} ${u}</span>
                    <small class="text-muted">(Mín: ${prod.stock_minimo})</small>
                    ${alertaMinimo ? `<span class="badge bg-danger ms-1">Stock Bajo</span>` : ""}
                </td>
                <td>
                    <span class="badge ${prod.activo ? "bg-success" : "bg-secondary"}">
                        ${prod.activo ? "Activo" : "Inactivo"}
                    </span>
                </td>
                <td class="text-nowrap">
                    <button class="btn btn-outline-primary btn-sm py-0 px-2" onclick="abrirModalEditarProducto(${prod.id})" title="Editar">
                        <i class="bi bi-pencil"></i>
                    </button>
                    <button class="btn btn-outline-secondary btn-sm py-0 px-2" onclick="cambiarEstadoProducto(${prod.id})" title="Activar/Desactivar">
                        <i class="bi bi-power"></i>
                    </button>
                </td>
            </tr>
        `;
    }).join("");
}

function abrirModalNuevoProducto() {
    document.getElementById("tituloModalProducto").textContent = "Nuevo Producto";
    document.getElementById("formProducto").reset();
    document.getElementById("prodId").value = "";
    document.getElementById("prodActivo").checked = true;
    modalProdInstancia.show();
}

function abrirModalEditarProducto(id) {
    const prod = estadoAdmin.datos.productos.find(p => p.id === id);
    if (!prod) return;

    document.getElementById("tituloModalProducto").textContent = "Editar Producto";
    document.getElementById("prodId").value = prod.id;
    document.getElementById("prodNombre").value = prod.nombre;
    document.getElementById("prodCategoria").value = prod.categoria;
    document.getElementById("prodUnidad").value = prod.unidad_medida;
    document.getElementById("prodPrecio").value = prod.precio_actual;
    document.getElementById("prodStock").value = prod.stock_actual;
    document.getElementById("prodStock").dataset.original = prod.stock_actual;
    document.getElementById("prodStockMin").value = prod.stock_minimo;
    document.getElementById("prodActivo").checked = prod.activo;
    modalProdInstancia.show();
}

async function guardarFormularioProducto(e) {
    e.preventDefault();
    try {
        await CarniceriaAPI.guardarProducto({
            id: document.getElementById("prodId").value || null,
            nombre: document.getElementById("prodNombre").value,
            categoria: document.getElementById("prodCategoria").value,
            unidad_medida: document.getElementById("prodUnidad").value,
            precio_actual: parseFloat(document.getElementById("prodPrecio").value),
            stock_original: document.getElementById("prodId").value
                ? Number(document.getElementById("prodStock").dataset.original) : null,
            stock_actual: parseFloat(document.getElementById("prodStock").value),
            stock_minimo: parseFloat(document.getElementById("prodStockMin").value),
            activo: document.getElementById("prodActivo").checked
        });
        modalProdInstancia.hide();
        await recargarTodoAdmin();
    } catch (error) {
        alert(error.message);
    }
}

async function cambiarEstadoProducto(id) {
    await CarniceriaAPI.toggleEstadoProducto(id);
    await recargarTodoAdmin();
}

function renderizarSustitutosAdmin() {
    const prods = estadoAdmin.datos.productos.filter(p => p.activo);
    const opciones = prods.map(p => `<option value="${p.id}">${escaparHTML(p.nombre)}</option>`).join("");

    document.getElementById("selectProdPrincipal").innerHTML = opciones;
    document.getElementById("selectProdSustituto").innerHTML = opciones;

    const tbody = document.getElementById("tablaSustitutos");
    const rels = estadoAdmin.datos.sustitutos;

    if (rels.length === 0) {
        tbody.innerHTML = `<tr><td colspan="3" class="text-center text-muted">Sin sustitutos vinculados.</td></tr>`;
        return;
    }

    tbody.innerHTML = rels.map(r => {
        const p1 = estadoAdmin.datos.productos.find(p => p.id === r.producto_id);
        const p2 = estadoAdmin.datos.productos.find(p => p.id === r.sustituto_id);
        return `
            <tr>
                <td>${escaparHTML(p1 ? p1.nombre : r.producto_id)}</td>
                <td>${escaparHTML(p2 ? p2.nombre : r.sustituto_id)}</td>
                <td class="text-center">
                    <button class="btn btn-sm btn-outline-danger py-0 px-1" onclick="quitarSustituto(${r.producto_id}, ${r.sustituto_id})">
                        <i class="bi bi-trash"></i>
                    </button>
                </td>
            </tr>
        `;
    }).join("");
}

async function vincularSustituto(e) {
    e.preventDefault();
    try {
        const p1 = document.getElementById("selectProdPrincipal").value;
        const p2 = document.getElementById("selectProdSustituto").value;
        await CarniceriaAPI.agregarSustituto(p1, p2);
        await recargarTodoAdmin();
    } catch (error) {
        alert(error.message);
    }
}

async function quitarSustituto(p1, p2) {
    await CarniceriaAPI.eliminarSustituto(p1, p2);
    await recargarTodoAdmin();
}

// ==========================================
// 2. PROVEEDORES Y ENTRADAS (CU-05)
// ==========================================
function renderizarProveedoresYEntradas() {
    const provs = estadoAdmin.datos.proveedores;
    const tbodyProv = document.getElementById("tablaProveedores");

    tbodyProv.innerHTML = provs.map(p => `
        <tr>
            <td>
                <div class="fw-semibold">${escaparHTML(p.nombre_comercial)}</div>
                <div class="text-muted" style="font-size:0.75rem;">${escaparHTML(p.contacto || "")} · ${escaparHTML(p.notas || "")}</div>
            </td>
            <td>${escaparHTML(p.telefono || "-")}</td>
            <td>
                <button class="btn btn-sm btn-outline-primary py-0 px-2" onclick="editarProveedor(${p.id})">
                    <i class="bi bi-pencil"></i>
                </button>
            </td>
        </tr>
    `).join("");

    // Selects de entrada de mercancía
    document.getElementById("selectEntradaProveedor").innerHTML =
        provs.map(p => `<option value="${p.id}">${escaparHTML(p.nombre_comercial)}</option>`).join("");

    const prodsActivos = estadoAdmin.datos.productos.filter(p => p.activo);
    document.getElementById("selectEntradaProducto").innerHTML =
        prodsActivos.map(p => `<option value="${p.id}">${escaparHTML(p.nombre)} (${p.unidad_medida})</option>`).join("");

    // Historial de entradas
    const tbodyEnt = document.getElementById("tablaHistorialEntradas");
    const entradas = estadoAdmin.datos.entradas;
    if (entradas.length === 0) {
        tbodyEnt.innerHTML = `<tr><td colspan="4" class="text-center text-muted">Aún no hay entradas registradas.</td></tr>`;
    } else {
        tbodyEnt.innerHTML = entradas.map(ent => {
            const resumen = ent.detalle.map(d => `${d.cantidad} ${d.unidad_medida === "KG" ? "kg" : "pza"} ${escaparHTML(d.producto_nombre)} a $${d.costo_unitario.toFixed(2)}`).join(", ");
            return `
                <tr>
                    <td>${ent.fecha}</td>
                    <td class="fw-semibold">${escaparHTML(ent.proveedor_nombre)}
                        <div class="small fw-normal">${escaparHTML(ent.usuario_nombre)}</div>
                        <div class="small fw-normal">${escaparHTML(ent.observaciones)}</div>
                    </td>
                    <td>${resumen}</td>
                    <td class="fw-bold">$${ent.total_costo.toFixed(2)}</td>
                </tr>
            `;
        }).join("");
    }
}

function editarProveedor(id) {
    const prov = estadoAdmin.datos.proveedores.find(p => p.id === id);
    if (!prov) return;
    document.getElementById("provId").value = prov.id;
    document.getElementById("provNombre").value = prov.nombre_comercial;
    document.getElementById("provContacto").value = prov.contacto;
    document.getElementById("provTelefono").value = prov.telefono;
    document.getElementById("provNotas").value = prov.notas;
    document.getElementById("btnCancelarEdicionProv").classList.remove("d-none");
}

function limpiarFormularioProveedor() {
    document.getElementById("formProveedor").reset();
    document.getElementById("provId").value = "";
    document.getElementById("btnCancelarEdicionProv").classList.add("d-none");
}

async function guardarFormularioProveedor(e) {
    e.preventDefault();
    try {
        await CarniceriaAPI.guardarProveedor({
            id: document.getElementById("provId").value || null,
            nombre_comercial: document.getElementById("provNombre").value,
            contacto: document.getElementById("provContacto").value,
            telefono: document.getElementById("provTelefono").value,
            notas: document.getElementById("provNotas").value
        });
        limpiarFormularioProveedor();
        await recargarTodoAdmin();
    } catch (error) {
        alert(error.message);
    }
}

function agregarLineaEntrada() {
    const prodId = Number(document.getElementById("selectEntradaProducto").value);
    const cantidad = parseFloat(document.getElementById("inputEntradaCantidad").value);
    const costo = parseFloat(document.getElementById("inputEntradaCosto").value) || 0;

    const prod = estadoAdmin.datos.productos.find(p => p.id === prodId);
    if (!prod || isNaN(cantidad) || cantidad <= 0) {
        alert("Selecciona un producto e ingresa una cantidad válida mayor a cero.");
        return;
    }

    estadoAdmin.lineasEntrada.push({
        producto_id: prod.id,
        producto_nombre: prod.nombre,
        unidad_medida: prod.unidad_medida,
        cantidad: Number(cantidad.toFixed(3)),
        costo_unitario: Number(costo.toFixed(2))
    });

    document.getElementById("inputEntradaCantidad").value = "";
    renderizarLineasEntrada();
}

function quitarLineaEntrada(index) {
    estadoAdmin.lineasEntrada.splice(index, 1);
    renderizarLineasEntrada();
}

function renderizarLineasEntrada() {
    const cont = document.getElementById("contenedorLineasEntrada");
    const btnGuardar = document.getElementById("btnGuardarEntrada");

    if (estadoAdmin.lineasEntrada.length === 0) {
        cont.innerHTML = `<span class="text-muted">Agrega los productos recibidos para sumarlos al inventario.</span>`;
        btnGuardar.disabled = true;
        return;
    }

    cont.innerHTML = estadoAdmin.lineasEntrada.map((l, idx) => `
        <div class="d-flex justify-content-between align-items-center border rounded px-2 py-1 mb-1 bg-white text-dark">
            <span><strong>+${l.cantidad} ${l.unidad_medida === "KG" ? "kg" : "pza"}</strong> de ${escaparHTML(l.producto_nombre)} ($${l.costo_unitario.toFixed(2)} c/u)</span>
            <button type="button" class="btn btn-sm btn-outline-danger py-0 px-1" onclick="quitarLineaEntrada(${idx})">
                <i class="bi bi-x"></i>
            </button>
        </div>
    `).join("");

    btnGuardar.disabled = false;
}

async function confirmarEntradaInventario() {
    try {
        await CarniceriaAPI.registrarEntradaInventario({
            proveedor_id: document.getElementById("selectEntradaProveedor").value,
            observaciones: document.getElementById("inputEntradaObs").value,
            items: estadoAdmin.lineasEntrada
        });
        estadoAdmin.lineasEntrada = [];
        document.getElementById("inputEntradaObs").value = "";
        renderizarLineasEntrada();
        await recargarTodoAdmin();
        alert("Entrada de mercancía registrada y stock actualizado correctamente.");
    } catch (error) {
        alert(error.message);
    }
}

// ==========================================
// 3. HISTORIAL DE VENTAS Y MERMAS (CU-07)
// ==========================================
async function filtrarVentasAdmin() {
    const fechaInicio = document.getElementById("filtroVentaInicio").value;
    const fechaFin = document.getElementById("filtroVentaFin").value;
    const res = await CarniceriaAPI.consultarHistorialVentas({ fechaInicio, fechaFin }).catch(informarError);
    if (!res) return;
    estadoAdmin.ventasVisibles = res.ventas;
    renderizarHistorialVentasAdmin(res.ventas, res.totalAcumulado);
}

function renderizarHistorialVentasAdmin(ventas, totalAcumulado) {
    document.getElementById("ventasAcumuladoPeriodo").textContent = `$${totalAcumulado.toFixed(2)}`;
    const tbody = document.getElementById("tablaHistorialVentas");

    if (ventas.length === 0) {
        tbody.innerHTML = `<tr><td colspan="7" class="text-center text-muted py-3">No hay ventas registradas en el rango seleccionado.</td></tr>`;
        return;
    }

    tbody.innerHTML = ventas.map(v => `
        <tr>
            <td class="fw-bold text-danger">${v.folio}</td>
            <td>${v.fecha_hora}</td>
            <td>${escaparHTML(v.vendedor_nombre)}</td>
            <td><span class="badge ${v.tipo_venta === "DOMICILIO" ? "bg-info text-dark" : "bg-light text-dark border"}">${v.tipo_venta}</span></td>
            <td>${v.metodo_pago}</td>
            <td class="fw-bold">$${v.total.toFixed(2)}</td>
            <td>
                <button class="btn btn-sm btn-outline-dark py-0 px-2" onclick="verTicketHistorial(${v.venta_id})">
                    <i class="bi bi-receipt"></i> Ver Ticket
                </button>
            </td>
        </tr>
    `).join("");
}

function verTicketHistorial(ventaId) {
    const venta = estadoAdmin.ventasVisibles.find(v => v.venta_id === ventaId);
    if (!venta) return;

    const negocio = estadoAdmin.datos.negocio;
    const ticketDiv = document.getElementById("ticketImprimible");
    const filasProductos = venta.detalle.map(d => {
        const u = d.unidad_medida === "KG" ? "kg" : "pza";
        return `
            <div class="d-flex justify-content-between small">
                <span>${d.cantidad}${u} ${escaparHTML(d.nombre)}</span>
                <span>$${d.subtotal.toFixed(2)}</span>
            </div>
        `;
    }).join("");

    ticketDiv.innerHTML = `
        <div class="text-center">
            <div class="fw-bold fs-6 text-uppercase">${escaparHTML(negocio.nombre)}</div>
            <div class="small">Reimpresión de Comprobante</div>
            <div class="fw-bold mt-1">FOLIO: ${venta.folio}</div>
        </div>
        <div class="ticket-linea"></div>
        <div class="small">
            <div><strong>Fecha:</strong> ${venta.fecha_hora}</div>
            <div><strong>Atendió:</strong> ${escaparHTML(venta.vendedor_nombre)}</div>
            <div><strong>Modalidad:</strong> ${venta.tipo_venta}</div>
            <div><strong>Pago:</strong> ${venta.metodo_pago}</div>
        </div>
        <div class="ticket-linea"></div>
        ${venta.cliente ? `<div class="mb-2">Cliente: ${escaparHTML(venta.cliente.nombre)}
            <div>${escaparHTML(venta.cliente.telefono)}</div>
            <div>${escaparHTML(venta.cliente.direccion)}</div></div>` : ""}
        <div class="mb-2">${filasProductos}</div>
        <div class="ticket-linea"></div>
        <div class="d-flex justify-content-between fw-bold fs-6">
            <span>TOTAL:</span>
            <span>$${venta.total.toFixed(2)}</span>
        </div>
    `;

    modalTicketAdminInstancia.show();
}

function renderizarMermasAdmin(mermas) {
    const tbody = document.getElementById("tablaHistorialMermas");
    if (mermas.length === 0) {
        tbody.innerHTML = `<tr><td colspan="5" class="text-center text-muted">No hay mermas registradas.</td></tr>`;
        return;
    }

    tbody.innerHTML = mermas.map(m => `
        <tr>
            <td>${m.fecha}</td>
            <td class="fw-semibold">${escaparHTML(m.producto_nombre)}</td>
            <td class="text-danger fw-bold">-${m.cantidad}</td>
            <td>${escaparHTML(m.motivo)}</td>
            <td>${escaparHTML(m.usuario_nombre)}</td>
        </tr>
    `).join("");
}

// ==========================================
// 4. HORARIOS Y AVISOS (CU-08)
// ==========================================
function renderizarHorariosYAvisosAdmin() {
    // Semana habitual
    const tbodySem = document.getElementById("tbodyAdminSemana");
    const semana = estadoAdmin.datos.horarioSemanal;

    tbodySem.innerHTML = [1, 2, 3, 4, 5, 6, 7].map(dia => {
        const reg = semana.find(s => s.dia_semana === dia) || { cerrado: false, hora_apertura: "09:00", hora_cierre: "22:00" };
        return `
            <tr>
                <td class="fw-semibold">${DIAS_SEMANA_ADMIN[dia]}</td>
                <td class="text-center">
                    <input type="checkbox" class="form-check-input sem-cerrado" data-dia="${dia}" ${reg.cerrado ? "checked" : ""}>
                </td>
                <td>
                    <input type="time" class="form-control form-control-sm sem-apertura" data-dia="${dia}" value="${reg.hora_apertura || "09:00"}" ${reg.cerrado ? "disabled" : ""}>
                </td>
                <td>
                    <input type="time" class="form-control form-control-sm sem-cierre" data-dia="${dia}" value="${reg.hora_cierre || "22:00"}" ${reg.cerrado ? "disabled" : ""}>
                </td>
            </tr>
        `;
    }).join("");

    document.querySelectorAll(".sem-cerrado").forEach(chk => {
        chk.addEventListener("change", (e) => {
            const dia = e.target.dataset.dia;
            document.querySelector(`.sem-apertura[data-dia="${dia}"]`).disabled = e.target.checked;
            document.querySelector(`.sem-cierre[data-dia="${dia}"]`).disabled = e.target.checked;
        });
    });

    // Excepciones
    const tbodyExc = document.getElementById("tablaExcepciones");
    const excs = estadoAdmin.datos.excepciones;
    if (excs.length === 0) {
        tbodyExc.innerHTML = `<tr><td colspan="4" class="text-center text-muted">No hay excepciones registradas.</td></tr>`;
    } else {
        tbodyExc.innerHTML = excs.map(e => `
            <tr>
                <td class="fw-semibold">${e.fecha}</td>
                <td>${e.cerrado ? '<span class="badge bg-danger">Cerrado</span>' : `${e.hora_apertura} - ${e.hora_cierre}`}</td>
                <td>${escaparHTML(e.motivo || "-")}</td>
                <td class="text-end">
                    <button type="button" class="btn btn-sm btn-outline-primary py-0 px-2" onclick="editarExcepcion(${e.id})" title="Editar excepción">
                        <i class="bi bi-pencil-fill"></i>
                    </button>
                    <button class="btn btn-sm btn-outline-danger py-0 px-2" onclick="borrarExcepcion(${e.id})" title="Retirar excepción">
                        <i class="bi bi-trash"></i>
                    </button>
                </td>
            </tr>
        `).join("");
    }

    // Avisos
    const contAvisos = document.getElementById("contenedorAdminAvisos");
    const avisos = estadoAdmin.datos.avisos;
    if (avisos.length === 0) {
        contAvisos.innerHTML = `<p class="small text-muted mb-0">No hay avisos registrados.</p>`;
    } else {
        contAvisos.innerHTML = avisos.map(a => `
            <div class="d-flex justify-content-between align-items-center border rounded p-2 ${a.activo ? "bg-white" : "bg-light text-muted"}">
                <div>
                    <span class="badge ${a.activo ? "bg-success" : "bg-secondary"} me-1">${a.activo ? "Visible" : "Oculto"}</span>
                    <strong class="small">${escaparHTML(a.titulo)}:</strong>
                    <span class="small">${escaparHTML(a.contenido)}</span>
                </div>
                <div class="d-flex gap-1 ms-2">
                    <button class="btn btn-sm btn-outline-secondary py-0 px-2" onclick="cambiarEstadoAviso(${a.id})" title="Mostrar/Ocultar">
                        <i class="bi bi-eye${a.activo ? "-slash" : ""}"></i>
                    </button>
                    <button class="btn btn-sm btn-outline-danger py-0 px-2" onclick="borrarAviso(${a.id})" title="Eliminar">
                        <i class="bi bi-trash"></i>
                    </button>
                </div>
            </div>
        `).join("");
    }
}

async function guardarSemanaHabitual(e) {
    e.preventDefault();
    try {
        const diasConfigurados = [1, 2, 3, 4, 5, 6, 7].map(dia => ({
            dia_semana: dia,
            cerrado: document.querySelector(`.sem-cerrado[data-dia="${dia}"]`).checked,
            hora_apertura: document.querySelector(`.sem-apertura[data-dia="${dia}"]`).value,
            hora_cierre: document.querySelector(`.sem-cierre[data-dia="${dia}"]`).value
        }));

        await CarniceriaAPI.actualizarHorarioSemanal(diasConfigurados);
        await recargarTodoAdmin();
        alert("Horario semanal habitual actualizado correctamente.");
    } catch (error) {
        alert(error.message);
    }
}

function editarExcepcion(id) {
    const excepcion = estadoAdmin.datos.excepciones.find(registro => registro.id === id);
    if (!excepcion) return;
    document.getElementById("excFecha").value = excepcion.fecha;
    const cerrado = document.getElementById("excCerrado");
    cerrado.checked = excepcion.cerrado;
    cerrado.dispatchEvent(new Event("change"));
    document.getElementById("excApertura").value = excepcion.hora_apertura || "";
    document.getElementById("excCierre").value = excepcion.hora_cierre || "";
    document.getElementById("excMotivo").value = excepcion.motivo || "";
    document.getElementById("excFecha").focus();
}

async function guardarExcepcion(e) {
    e.preventDefault();
    try {
        await CarniceriaAPI.guardarExcepcionHorario({
            fecha: document.getElementById("excFecha").value,
            cerrado: document.getElementById("excCerrado").checked,
            hora_apertura: document.getElementById("excApertura").value,
            hora_cierre: document.getElementById("excCierre").value,
            motivo: document.getElementById("excMotivo").value
        });
        document.getElementById("formExcepcion").reset();
        document.getElementById("excApertura").disabled = false;
        document.getElementById("excCierre").disabled = false;
        await recargarTodoAdmin();
    } catch (error) {
        alert(error.message);
    }
}

async function borrarExcepcion(id) {
    await CarniceriaAPI.eliminarExcepcionHorario(id);
    await recargarTodoAdmin();
}

async function publicarNuevoAviso(e) {
    e.preventDefault();
    try {
        await CarniceriaAPI.crearAviso({
            titulo: document.getElementById("avisoTitulo").value,
            contenido: document.getElementById("avisoContenido").value
        });
        document.getElementById("formAviso").reset();
        await recargarTodoAdmin();
    } catch (error) {
        alert(error.message);
    }
}

async function cambiarEstadoAviso(id) {
    await CarniceriaAPI.toggleEstadoAviso(id);
    await recargarTodoAdmin();
}

async function borrarAviso(id) {
    await CarniceriaAPI.eliminarAviso(id);
    await recargarTodoAdmin();
}