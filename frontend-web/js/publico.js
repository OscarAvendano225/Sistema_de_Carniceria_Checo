// js/publico.js
// Lógica de interfaz para el Portal Público (ACT-01: Visitante / Cliente)

const NOMBRES_DIAS = {
    1: "Lunes",
    2: "Martes",
    3: "Miércoles",
    4: "Jueves",
    5: "Viernes",
    6: "Sábado",
    7: "Domingo"
};

let estadoPublico = {
    negocio: null,
    productos: [],
    listaPedido: [] // { producto_id, nombre, unidad_medida, precio_actual, cantidad }
};

/** Función principal de inicialización del portal público.
 * Lo que entiendo que hace es agregar un EventListener.
 * ¿Por qué lo hace? Primero hay que entender qué es el DOM: 
 * El DOM (Document Object Model) es una representación estructurada de un documento HTML o XML. Permite a los lenguajes de programación, como JavaScript, interactuar con el contenido, la estructura y el estilo de la página web. Cuando se carga una página web, el navegador crea un árbol de nodos que representa todos los elementos del documento, como etiquetas HTML, atributos y texto. Este árbol es lo que se conoce como el DOM.
 * 
 * El EventListener es un mecanismo que permite a los desarrolladores web escuchar y responder a eventos específicos que ocurren en la página web. Un evento puede ser cualquier acción del usuario, como hacer clic en un botón, mover el mouse, presionar una tecla, o incluso eventos del sistema, como la carga de la página. Al agregar un EventListener a un elemento del DOM, se puede ejecutar una función específica cuando ocurre ese evento.
 * 
 * En este caso, el EventListener está escuchando el evento "DOMContentLoaded", que se dispara cuando el documento HTML ha sido completamente cargado y parseado, sin esperar a que se carguen hojas de estilo, imágenes y subframes. Esto asegura que el código dentro del EventListener se ejecute solo después de que todos los elementos del DOM estén disponibles para ser manipulados.
 * 
 * En resumen, la función principal de inicialización del portal público agrega un EventListener al objeto document para escuchar el evento "DOMContentLoaded". Cuando este evento ocurre, se ejecuta la función proporcionada, que contiene la lógica para inicializar y configurar la interfaz del portal público.
 */
document.addEventListener("DOMContentLoaded", async () => {
    const inputFecha = document.getElementById("inputFechaConsulta");
    const hoyStr = fechaNegocio();
    inputFecha.value = hoyStr;
    await cargarDatosPortal(hoyStr).catch(informarError);
    window.addEventListener("focus", () => {
        if (inputFecha.value) cargarDatosPortal(inputFecha.value).catch(informarError);
    });

    // Eventos de filtro y consulta
    inputFecha.addEventListener("change", async (e) => {
        if (e.target.value) {
            await cargarDatosPortal(e.target.value).catch(informarError);
        }
    });

    document.getElementById("filtroCategoria").addEventListener("change", renderizarCatalogo);
    document.getElementById("buscadorProducto").addEventListener("input", renderizarCatalogo);

    // Eventos de la lista de WhatsApp
    document.getElementById("btnEnviarWhatsApp").addEventListener("click", enviarPedidoWhatsApp);
    document.getElementById("btnCopiarLista").addEventListener("click", copiarResumenLista);
    document.getElementById("btnVaciarLista").addEventListener("click", () => {
        estadoPublico.listaPedido = [];
        renderizarListaPedido();
    });
});

async function cargarDatosPortal(fechaStr) {
    const resumen = await CarniceriaAPI.obtenerResumenPublico(fechaStr);
    if (document.getElementById("inputFechaConsulta").value !== fechaStr) return;
    document.getElementById("errorConexion").hidden = true;
    estadoPublico.negocio = resumen.negocio;
    estadoPublico.productos = resumen.productosActivos;

    document.getElementById("nombreNegocioNav").textContent = resumen.negocio.nombre;
    estadoPublico.listaPedido = estadoPublico.listaPedido.flatMap(item => {
        const producto = estadoPublico.productos.find(p => p.id === item.producto_id);
        return producto && producto.stock_actual >= item.cantidad
            ? [{ ...item, nombre: producto.nombre, precio_actual: producto.precio_actual }]
            : [];
    });
    renderizarHorarioFecha(resumen.horarioFecha);
    renderizarSemanaHabitual(resumen.horarioSemanal);
    renderizarAvisos(resumen.avisosActivos);
    renderizarCatalogo();
    renderizarListaPedido();
}

function renderizarHorarioFecha(horario) {
    const badge = document.getElementById("badgeOrigenHorario");
    const texto = document.getElementById("textoHorarioResultado");
    const motivo = document.getElementById("motivoHorarioResultado");

    texto.textContent = horario.estado;

    if (horario.origen === "EXCEPCION") {
        badge.className = "badge bg-warning text-dark mb-1";
        badge.textContent = "Cambio puntual / Excepción";
        motivo.textContent = horario.motivo;
    } else if (horario.origen === "HABITUAL") {
        badge.className = "badge bg-success mb-1";
        badge.textContent = "Horario habitual";
        motivo.textContent = "Atención en horario regular del día.";
    } else {
        badge.className = "badge bg-secondary mb-1";
        badge.textContent = "Sin registro";
        motivo.textContent = horario.motivo;
    }
}

function renderizarSemanaHabitual(semana) {
    const tbody = document.getElementById("tablaSemanaHabitual");
    tbody.innerHTML = "";

    for (let dia = 1; dia <= 7; dia++) {
        const reg = semana.find(s => s.dia_semana === dia);
        let horarioTexto = '<span class="text-muted fst-italic">Por confirmar</span>';
        if (reg) {
            horarioTexto = reg.cerrado
                ? '<span class="text-danger fw-semibold">Cerrado</span>'
                : `${reg.hora_apertura} - ${reg.hora_cierre}`;
        }

        tbody.innerHTML += `
            <tr>
                <td class="fw-semibold">${NOMBRES_DIAS[dia]}</td>
                <td>${horarioTexto}</td>
            </tr>
        `;
    }
}

function renderizarAvisos(avisos) {
    const contenedor = document.getElementById("contenedorAvisos");
    if (avisos.length === 0) {
        contenedor.innerHTML = `<p class="text-muted small mb-0">No hay avisos comerciales activos por el momento.</p>`;
        return;
    }

    contenedor.innerHTML = avisos.map(aviso => `
        <div class="p-3 rounded shadow-sm card-aviso">
            <div class="d-flex justify-content-between align-items-center mb-1">
                <h3 class="h6 fw-bold mb-0">${escaparHTML(aviso.titulo)}</h3>
                <span class="badge bg-light text-dark border">${aviso.fecha_publicacion}</span>
            </div>
            <p class="small text-secondary mb-0">${escaparHTML(aviso.contenido)}</p>
        </div>
    `).join("");
}

function renderizarCatalogo() {
    const categoria = document.getElementById("filtroCategoria").value;
    const textoBusqueda = document.getElementById("buscadorProducto").value.trim().toLowerCase();
    const grid = document.getElementById("gridProductos");

    const filtrados = estadoPublico.productos.filter(prod => {
        const coincideCat = categoria === "TODAS" || prod.categoria === categoria;
        const coincideTexto = prod.nombre.toLowerCase().includes(textoBusqueda);
        return coincideCat && coincideTexto;
    });

    if (filtrados.length === 0) {
        grid.innerHTML = `<div class="col-12 text-center py-4 text-muted">No se encontraron productos con ese filtro.</div>`;
        return;
    }

    grid.innerHTML = filtrados.map(prod => {
        const disponible = prod.stock_actual > 0;
        const etiquetaUnidad = prod.unidad_medida === "KG" ? "kg" : "pza";
        const step = prod.unidad_medida === "KG" ? "0.5" : "1";
        const sePuedePedir = prod.stock_actual >= Number(step);
        const valorInicial = prod.unidad_medida === "KG" ? "0.5" : "1";

        return `
            <div class="col-12 col-sm-6 col-md-4 col-lg-3">
                <div class="card h-100 tarjeta-producto ${disponible ? "" : "producto-agotado"}">
                    <div class="card-body d-flex flex-column">
                        <div class="d-flex justify-content-between align-items-start mb-2">
                            <span class="badge ${prod.categoria === "CARNICERIA" ? "bg-danger-subtle text-danger" : "bg-primary-subtle text-primary"}">
                                ${prod.categoria}
                            </span>
                            <span class="badge ${disponible ? "bg-success" : "bg-secondary"}">
                                ${disponible ? "Disponible" : "Agotado"}
                            </span>
                        </div>

                        <h3 class="h6 fw-bold mb-1">${escaparHTML(prod.nombre)}</h3>
                        <p class="h5 text-danger fw-bold mb-1">
                            $${prod.precio_actual.toFixed(2)} <small class="fs-6 text-muted fw-normal">/ ${etiquetaUnidad}</small>
                        </p>
                        <p class="small text-muted mb-3">
                            Existencia: ${disponible ? `${prod.stock_actual} ${etiquetaUnidad}` : "Sin stock"}
                        </p>

                        <div class="mt-auto">
                            ${sePuedePedir ? `
                                <div class="input-group input-group-sm">
                                    <label for="cant-${prod.id}" class="visually-hidden">Cantidad de ${escaparHTML(prod.nombre)}</label>
                                    <input type="number" id="cant-${prod.id}" class="form-control"
                                           value="${valorInicial}" min="${step}" max="${prod.stock_actual}" step="${step}">
                                    <button class="btn btn-checo" type="button" onclick="agregarALista(${prod.id})">
                                        <i class="bi bi-plus-lg"></i> Agregar
                                    </button>
                                </div>
                            ` : `
                                <button class="btn btn-outline-secondary btn-sm w-100" disabled>No disponible</button>
                            `}
                        </div>
                    </div>
                </div>
            </div>
        `;
    }).join("");
}

function agregarALista(productoId) {
    const producto = estadoPublico.productos.find(p => p.id === productoId);
    if (!producto || producto.stock_actual <= 0) return;

    const input = document.getElementById(`cant-${productoId}`);
    const cantidad = input.valueAsNumber;
    if (!input.checkValidity() || !Number.isFinite(cantidad)) {
        alert("Selecciona una cantidad en incrementos de medio kilo o de una pieza.");
        return;
    }

    const existente = estadoPublico.listaPedido.find(item => item.producto_id === productoId);
    const cantidadTotal = (existente ? existente.cantidad : 0) + cantidad;

    if (cantidadTotal > producto.stock_actual) {
        alert(`Solo hay ${producto.stock_actual} ${producto.unidad_medida === "KG" ? "kg" : "piezas"} disponibles de ${producto.nombre}.`);
        return;
    }

    if (existente) {
        existente.cantidad = Number(cantidadTotal.toFixed(3));
    } else {
        estadoPublico.listaPedido.push({
            producto_id: producto.id,
            nombre: producto.nombre,
            unidad_medida: producto.unidad_medida,
            precio_actual: producto.precio_actual,
            cantidad: Number(cantidad.toFixed(3))
        });
    }

    renderizarListaPedido();
}

function eliminarDeLista(productoId) {
    estadoPublico.listaPedido = estadoPublico.listaPedido.filter(i => i.producto_id !== productoId);
    renderizarListaPedido();
}

function renderizarListaPedido() {
    const contenedor = document.getElementById("contenedorItemsLista");
    const badgeContador = document.getElementById("badgeContadorLista");
    const totalEl = document.getElementById("totalEstimadoLista");
    const btnWa = document.getElementById("btnEnviarWhatsApp");
    const btnCopiar = document.getElementById("btnCopiarLista");
    const btnVaciar = document.getElementById("btnVaciarLista");

    badgeContador.textContent = estadoPublico.listaPedido.length;

    if (estadoPublico.listaPedido.length === 0) {
        contenedor.innerHTML = `<div class="text-center text-muted py-5 small">Tu lista está vacía. Agrega productos del catálogo.</div>`;
        totalEl.textContent = "$0.00";
        btnWa.disabled = true;
        btnCopiar.disabled = true;
        btnVaciar.disabled = true;
        return;
    }

    let total = 0;
    contenedor.innerHTML = estadoPublico.listaPedido.map(item => {
        const subtotal = item.cantidad * item.precio_actual;
        total += subtotal;
        const unidad = item.unidad_medida === "KG" ? "kg" : "pza(s)";

        return `
            <div class="d-flex justify-content-between align-items-center border-bottom py-2">
                <div>
                    <div class="fw-semibold small">${escaparHTML(item.nombre)}</div>
                    <div class="text-muted small">${item.cantidad} ${unidad} x $${item.precio_actual.toFixed(2)}</div>
                </div>
                <div class="d-flex align-items-center gap-2">
                    <span class="fw-bold small">$${subtotal.toFixed(2)}</span>
                    <button class="btn btn-sm btn-outline-danger py-0 px-1" onclick="eliminarDeLista(${item.producto_id})" title="Quitar">
                        <i class="bi bi-trash"></i>
                    </button>
                </div>
            </div>
        `;
    }).join("");

    totalEl.textContent = `$${total.toFixed(2)}`;
    btnWa.disabled = false;
    btnCopiar.disabled = false;
    btnVaciar.disabled = false;
}

function generarTextoPedido() {
    let total = 0;
    const lineas = estadoPublico.listaPedido.map(item => {
        const subtotal = item.cantidad * item.precio_actual;
        total += subtotal;
        const unidad = item.unidad_medida === "KG" ? "kg" : "pza(s)";
        return `- ${item.cantidad} ${unidad} de ${item.nombre} ($${subtotal.toFixed(2)})`;
    });

    return `Hola *${estadoPublico.negocio.nombre}*, me gustaría consultar disponibilidad / apartar:\n\n` +
           `${lineas.join("\n")}\n\n` +
           `*Total estimado:* $${total.toFixed(2)}`;
}

function enviarPedidoWhatsApp() {
    const mensaje = encodeURIComponent(generarTextoPedido());
    const telefono = estadoPublico.negocio.telefono.replace(/\D/g, "");
    window.open(`https://wa.me/${telefono.length === 10 ? "52" + telefono : telefono}?text=${mensaje}`, "_blank", "noopener");
}

function copiarResumenLista() {
    navigator.clipboard.writeText(generarTextoPedido());
    alert("Resumen copiado al portapapeles.");
}