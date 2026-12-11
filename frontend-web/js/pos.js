// js/pos.js
// Lógica del Punto de Venta para ACT-02 (Vendedor / Encargado) y ACT-03 (Admin)

let estadoPOS = {
    sesion: null,
    productos: [],
    carritoVenta: [] // { producto_id, nombre, unidad_medida, precio_actual, cantidad }
};

let modalTicketInstancia = null;
let modalMermaInstancia = null;

document.addEventListener("DOMContentLoaded", async () => {
    // 1. Verificar sesión activa (RNF-05 / RN-05)
    const sesion = CarniceriaAPI.obtenerSesionActual();
    if (!sesion) {
        window.location.href = "login.html";
        return;
    }

    estadoPOS.sesion = sesion;
    document.getElementById("infoUsuarioNav").innerHTML =
        `<i class="bi bi-person-badge me-1"></i> ${escaparHTML(sesion.nombre)} (${escaparHTML(sesion.rol)})`;

    if (sesion.rol === "ADMIN") {
        document.getElementById("btnIrAdminNav").classList.remove("d-none");
    }

    modalTicketInstancia = new bootstrap.Modal(document.getElementById("modalTicket"));
    modalMermaInstancia = new bootstrap.Modal(document.getElementById("modalMerma"));

    configurarEventosPOS();
    await cargarProductosPOS().catch(informarError);
});

function configurarEventosPOS() {
    document.getElementById("btnCerrarSesion").addEventListener("click", async () => {
        try {
            await CarniceriaAPI.cerrarSesion();
        } finally {
            window.location.href = "login.html";
        }
    });

    document.getElementById("posFiltroCategoria").addEventListener("change", renderizarTablaPOS);
    document.getElementById("posBuscador").addEventListener("input", renderizarTablaPOS);

    // Autocompletar cliente frecuente si coincide el teléfono (RF-09)
    document.getElementById("inputClienteTel").addEventListener("blur", async (e) => {
        const tel = e.target.value.trim();
        if (tel.length >= 7) {
            const cliente = await CarniceriaAPI.buscarClientePorTelefono(tel).catch(informarError);
            if (cliente && e.target.value.trim() === tel) {
                document.getElementById("inputClienteNombre").value = cliente.nombre;
                document.getElementById("inputClienteDireccion").value = cliente.direccion || "";
            }
        }
    });

    document.getElementById("btnLimpiarVenta").addEventListener("click", () => {
        estadoPOS.carritoVenta = [];
        renderizarCarritoVenta();
    });

    document.getElementById("btnConfirmarVenta").addEventListener("click", procesarVentaPOS);
    document.getElementById("formMerma").addEventListener("submit", procesarMermaPOS);
}

async function cargarProductosPOS() {
    estadoPOS.productos = await CarniceriaAPI.obtenerCatalogoPOS();
    renderizarTablaPOS();
    llenarSelectMermas();
}

function renderizarTablaPOS() {
    const cat = document.getElementById("posFiltroCategoria").value;
    const texto = document.getElementById("posBuscador").value.trim().toLowerCase();
    const tbody = document.getElementById("tablaProductosPOS");

    const filtrados = estadoPOS.productos.filter(p => {
        const okCat = cat === "TODAS" || p.categoria === cat;
        const okTexto = p.nombre.toLowerCase().includes(texto);
        return okCat && okTexto;
    });

    if (filtrados.length === 0) {
        tbody.innerHTML = `<tr><td colspan="4" class="text-center text-muted py-4">No hay productos que coincidan con la búsqueda.</td></tr>`;
        return;
    }

    tbody.innerHTML = filtrados.map(prod => {
        const sinStock = prod.stock_actual <= 0;
        const bajoStock = !sinStock && prod.stock_actual <= prod.stock_minimo;
        const unidad = prod.unidad_medida === "KG" ? "kg" : "pza";
        const step = prod.unidad_medida === "KG" ? "0.001" : "1";
        const valDefault = prod.unidad_medida === "KG" ? "0.5" : "1";

        let badgeStock = `<span class="badge bg-success">${prod.stock_actual} ${unidad}</span>`;
        if (sinStock) {
            badgeStock = `<span class="badge bg-secondary">Agotado (0)</span>`;
        } else if (bajoStock) {
            badgeStock = `<span class="badge bg-warning text-dark" title="Stock mínimo alcanzado">${prod.stock_actual} ${unidad} (Bajo)</span>`;
        }

        return `
            <tr class="${sinStock ? "table-secondary" : ""}">
                <td>
                    <div class="fw-semibold">${escaparHTML(prod.nombre)}</div>
                    <small class="text-muted">${prod.categoria}</small>
                </td>
                <td class="fw-bold text-danger">$${prod.precio_actual.toFixed(2)}/${unidad}</td>
                <td>${badgeStock}</td>
                <td>
                    ${sinStock ? `
                        <button type="button" class="btn btn-outline-warning text-dark btn-sm w-100 fw-semibold"
                                onclick="mostrarSustitutos(${prod.id})">
                            <i class="bi bi-arrow-left-right"></i> Ver sustituto
                        </button>
                    ` : `
                        <div class="input-group input-group-sm">
                            <label for="pos-cant-${prod.id}" class="visually-hidden">Cantidad ${escaparHTML(prod.nombre)}</label>
                            <input type="number" id="pos-cant-${prod.id}" class="form-control"
                                   value="${valDefault}" min="${step}" max="${prod.stock_actual}" step="${step}">
                            <button type="button" class="btn btn-checo" onclick="agregarAVenta(${prod.id})" title="Agregar a venta">
                                <i class="bi bi-plus-lg"></i>
                            </button>
                        </div>
                    `}
                </td>
            </tr>
        `;
    }).join("");
}

function agregarAVenta(productoId, cantidadForzada = null) {
    const prod = estadoPOS.productos.find(p => p.id === productoId);
    if (!prod) return;

    if (prod.stock_actual <= 0) {
        mostrarSustitutos(prod.id);
        return;
    }

    const input = document.getElementById(`pos-cant-${productoId}`);
    let cantidad = cantidadForzada !== null ? cantidadForzada : parseFloat(input.value);

    // RN-01: Piezas enteras, kilos permiten decimales
    if (prod.unidad_medida === "PIEZA") {
        if (!Number.isInteger(cantidad)) {
            alert("Ingresa una cantidad entera para productos por pieza.");
            return;
        }
    }

    if (isNaN(cantidad) || cantidad <= 0) {
        alert("Ingresa una cantidad válida mayor a cero.");
        return;
    }

    const enCarrito = estadoPOS.carritoVenta.find(i => i.producto_id === productoId);
    const nuevaCantidadTotal = Number(((enCarrito ? enCarrito.cantidad : 0) + cantidad).toFixed(3));

    // RN-02: Bloquear si supera stock y activar sugerencia de sustitutos (RF-08)
    if (nuevaCantidadTotal > prod.stock_actual) {
        mostrarSustitutos(prod.id, `Solo quedan ${prod.stock_actual} ${prod.unidad_medida === "KG" ? "kg" : "piezas"} de ${prod.nombre}.`);
        return;
    }

    cerrarAlertaSustitutos();

    if (enCarrito) {
        enCarrito.cantidad = nuevaCantidadTotal;
    } else {
        estadoPOS.carritoVenta.push({
            producto_id: prod.id,
            nombre: prod.nombre,
            unidad_medida: prod.unidad_medida,
            precio_actual: prod.precio_actual,
            cantidad: Number(cantidad.toFixed(3))
        });
    }

    renderizarCarritoVenta();
}

/**
 * Muestra los productos sustitutos disponibles (RF-08 / RN-02)
 */
function mostrarSustitutos(productoId, motivoExtra = null) {
    const prod = estadoPOS.productos.find(p => p.id === productoId);
    if (!prod) return;

    const alerta = document.getElementById("alertaSustitutos");
    const titulo = document.getElementById("tituloSustituto");
    const mensaje = document.getElementById("mensajeSustituto");
    const contenedorBotones = document.getElementById("listaBotonesSustitutos");

    titulo.textContent = `Sin disponibilidad suficiente: ${prod.nombre}`;
    mensaje.textContent = motivoExtra || "Este producto está agotado en mostrador. Puedes ofrecer al cliente estas alternativas con existencia:";

    if (!prod.sustitutos || prod.sustitutos.length === 0) {
        contenedorBotones.innerHTML = `<span class="small text-muted fst-italic">No hay productos sustitutos configurados con stock disponible.</span>`;
    } else {
        contenedorBotones.innerHTML = prod.sustitutos.map(sub => {
            const unidad = sub.unidad_medida === "KG" ? "kg" : "pza";
            const cantSugerida = sub.unidad_medida === "KG" ? 0.5 : 1;
            return `
                <button type="button" class="btn btn-sm btn-dark" onclick="agregarAVenta(${sub.id}, ${cantSugerida})">
                    + Agregar ${escaparHTML(sub.nombre)} ($${sub.precio_actual.toFixed(2)}/${unidad} · Stock: ${sub.stock_actual})
                </button>
            `;
        }).join("");
    }

    alerta.classList.remove("d-none");
}

function cerrarAlertaSustitutos() {
    document.getElementById("alertaSustitutos").classList.add("d-none");
}

function quitarDeVenta(productoId) {
    estadoPOS.carritoVenta = estadoPOS.carritoVenta.filter(i => i.producto_id !== productoId);
    renderizarCarritoVenta();
}

function renderizarCarritoVenta() {
    const contenedor = document.getElementById("contenedorDetalleVenta");
    const totalEl = document.getElementById("posTotalVenta");
    const btnConfirmar = document.getElementById("btnConfirmarVenta");
    const btnLimpiar = document.getElementById("btnLimpiarVenta");

    if (estadoPOS.carritoVenta.length === 0) {
        contenedor.innerHTML = `<div class="text-center text-muted py-5 small">Selecciona productos del catálogo para iniciar una venta.</div>`;
        totalEl.textContent = "$0.00";
        btnConfirmar.disabled = true;
        btnLimpiar.disabled = true;
        return;
    }

    let total = 0;
    contenedor.innerHTML = estadoPOS.carritoVenta.map(item => {
        const subtotal = Number((item.cantidad * item.precio_actual).toFixed(2));
        total = Number((total + subtotal).toFixed(2));
        const unidad = item.unidad_medida === "KG" ? "kg" : "pza(s)";

        return `
            <div class="d-flex justify-content-between align-items-center bg-white border rounded p-2 mb-2">
                <div>
                    <div class="fw-semibold small">${escaparHTML(item.nombre)}</div>
                    <div class="text-muted small">${item.cantidad} ${unidad} x $${item.precio_actual.toFixed(2)}</div>
                </div>
                <div class="d-flex align-items-center gap-2">
                    <span class="fw-bold">$${subtotal.toFixed(2)}</span>
                    <button type="button" class="btn btn-sm btn-outline-danger py-0 px-1" onclick="quitarDeVenta(${item.producto_id})" title="Quitar">
                        <i class="bi bi-x-lg"></i>
                    </button>
                </div>
            </div>
        `;
    }).join("");

    totalEl.textContent = `$${total.toFixed(2)}`;
    btnConfirmar.disabled = false;
    btnLimpiar.disabled = false;
}

async function procesarVentaPOS() {
    const tipo_venta = document.getElementById("selectTipoVenta").value;
    const metodo_pago = document.getElementById("selectMetodoPago").value;

    const cliente_datos = {
        telefono: document.getElementById("inputClienteTel").value,
        nombre: document.getElementById("inputClienteNombre").value,
        direccion: document.getElementById("inputClienteDireccion").value
    };

    const boton = document.getElementById("btnConfirmarVenta");
    if (boton.disabled) return;
    boton.disabled = true;
    try {
        const resultado = await CarniceriaAPI.registrarVenta({
            tipo_venta,
            metodo_pago,
            cliente_datos,
            items: estadoPOS.carritoVenta
        });

        // Limpiar carrito y recargar stock actualizado
        estadoPOS.carritoVenta = [];
        document.getElementById("inputClienteTel").value = "";
        document.getElementById("inputClienteNombre").value = "";
        document.getElementById("inputClienteDireccion").value = "";
        renderizarCarritoVenta();
        mostrarModalTicket(resultado.negocio, resultado.venta);
        await cargarProductosPOS().catch(informarError);
    } catch (error) {
        alert("Error al registrar venta: " + error.message);
    } finally {
        boton.disabled = estadoPOS.carritoVenta.length === 0;
    }
}

function mostrarModalTicket(negocio, venta) {
    const ticketDiv = document.getElementById("ticketImprimible");
    const filasProductos = venta.detalle.map(d => {
        const u = d.unidad_medida === "KG" ? "kg" : "pza";
        return `
            <div class="d-flex justify-content-between small">
                <span>${d.cantidad}${u} ${escaparHTML(d.nombre)}</span>
                <span>$${d.subtotal.toFixed(2)}</span>
            </div>
            <div class="text-muted" style="font-size: 0.72rem;">
                (${d.cantidad} x $${d.precio_unitario_aplicado.toFixed(2)})
            </div>
        `;
    }).join("");

    const bloqueCliente = venta.cliente ? `
        <div class="ticket-linea"></div>
        <div class="small">
            <div><strong>Cliente:</strong> ${escaparHTML(venta.cliente.nombre)}</div>
            ${venta.cliente.telefono ? `<div><strong>Tel:</strong> ${escaparHTML(venta.cliente.telefono)}</div>` : ""}
            ${venta.cliente.direccion ? `<div><strong>Dir:</strong> ${escaparHTML(venta.cliente.direccion)}</div>` : ""}
        </div>
    ` : "";

    ticketDiv.innerHTML = `
        <div class="text-center">
            <div class="fw-bold fs-6 text-uppercase">${escaparHTML(negocio.nombre)}</div>
            <div class="small">Comprobante Interno de Venta</div>
            <div class="fw-bold mt-1">FOLIO: ${venta.folio}</div>
        </div>
        <div class="ticket-linea"></div>
        <div class="small">
            <div><strong>Fecha:</strong> ${venta.fecha_hora}</div>
            <div><strong>Atendió:</strong> ${escaparHTML(venta.vendedor_nombre)}</div>
            <div><strong>Modalidad:</strong> ${venta.tipo_venta}</div>
            <div><strong>Pago:</strong> ${venta.metodo_pago}</div>
        </div>
        ${bloqueCliente}
        <div class="ticket-linea"></div>
        <div class="mb-2">${filasProductos}</div>
        <div class="ticket-linea"></div>
        <div class="d-flex justify-content-between fw-bold fs-6">
            <span>TOTAL:</span>
            <span>$${venta.total.toFixed(2)}</span>
        </div>
        <div class="ticket-linea"></div>
        <div class="text-center small mt-2">
            ¡Gracias por su preferencia!
        </div>
    `;

    modalTicketInstancia.show();
}

function llenarSelectMermas() {
    const select = document.getElementById("selectProductoMerma");
    const conStock = estadoPOS.productos.filter(p => p.stock_actual > 0);
    select.innerHTML = conStock.map(p => {
        const u = p.unidad_medida === "KG" ? "kg" : "pza";
        return `<option value="${p.id}">${escaparHTML(p.nombre)} (Disponible: ${p.stock_actual} ${u})</option>`;
    }).join("");
}

async function procesarMermaPOS(e) {
    e.preventDefault();
    const producto_id = document.getElementById("selectProductoMerma").value;
    const cantidad = parseFloat(document.getElementById("inputCantidadMerma").value);
    const motivo = document.getElementById("inputMotivoMerma").value;

    try {
        await CarniceriaAPI.registrarMerma({ producto_id, cantidad, motivo });
        document.getElementById("formMerma").reset();
        modalMermaInstancia.hide();
        await cargarProductosPOS();
        alert("Merma registrada y descontada del inventario correctamente.");
    } catch (error) {
        alert(error.message);
    }
}