const configuracion = window.CarniceriaConfig;
const modoDemo = localStorage.getItem("carniceria_modo") === "demo";
const claveSesion = "carniceria_checo_api_sesion";

async function solicitar(ruta, metodo = "GET", datos) {
    const sesion = CarniceriaRemota.obtenerSesionActual();
    const headers = {};
    if (sesion) headers.Authorization = `Bearer ${sesion.token}`;
    if (datos !== undefined) headers["Content-Type"] = "application/json";

    let respuesta;
    try {
        respuesta = await fetch(configuracion.api + ruta, {
            method: metodo, headers, cache: "no-store",
            body: datos === undefined ? undefined : JSON.stringify(datos)
        });
    } catch {
        throw new Error("No se pudo conectar con el servidor de Carnicería Checo.");
    }

    const resultado = await respuesta.json();
    if (respuesta.status === 401 && sesion) {
        sessionStorage.removeItem(claveSesion);
        if (/\/(admin|pos)\.html$/.test(location.pathname)) location.href = "login.html";
    }
    if (!respuesta.ok) throw new Error(resultado.error || "La operación no se pudo completar.");
    return resultado;
}

function consultar(ruta, parametros) {
    return solicitar(`${ruta}?${new URLSearchParams(parametros)}`);
}

function escaparHTML(valor) {
    const entidades = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
    return String(valor ?? "").replace(/[&<>"']/g, caracter => entidades[caracter]);
}

function informarError(error) {
    const alerta = document.getElementById("errorConexion");
    if (alerta) {
        alerta.textContent = error.message;
        alerta.hidden = false;
    }
}

function fechaNegocio() {
    const partes = new Intl.DateTimeFormat("en", {
        timeZone: "America/Mexico_City", year: "numeric", month: "2-digit", day: "2-digit"
    }).formatToParts(new Date());
    const valores = Object.fromEntries(partes.map(({ type, value }) => [type, value]));
    return `${valores.year}-${valores.month}-${valores.day}`;
}

const CarniceriaRemota = {
    obtenerResumenPublico: fecha => consultar("/publico/resumen", { fecha }),
    consultarHorarioPorFecha: fecha => consultar("/publico/horario", { fecha }),
    async iniciarSesion(usuario, password, area) {
        const sesion = await solicitar("/auth/login", "POST", { usuario, password, area });
        sessionStorage.setItem(claveSesion, JSON.stringify(sesion));
        return sesion;
    },
    obtenerSesionActual() {
        return JSON.parse(sessionStorage.getItem(claveSesion));
    },
    async cerrarSesion() {
        try {
            await solicitar("/auth/logout", "POST");
        } finally {
            sessionStorage.removeItem(claveSesion);
        }
    },
    obtenerCatalogoPOS: () => solicitar("/pos/catalogo"),
    buscarClientePorTelefono: telefono => consultar("/pos/cliente", { telefono }),
    registrarVenta: datos => solicitar("/ventas", "POST", datos),
    registrarMerma: datos => solicitar("/mermas", "POST", datos),
    obtenerResumenAdmin: () => solicitar("/admin/resumen"),
    guardarProducto: datos => solicitar("/admin/productos", "POST", datos),
    toggleEstadoProducto: id => solicitar("/admin/productos/estado", "POST", { id }),
    agregarSustituto: (producto_id, sustituto_id) =>
        solicitar("/admin/sustitutos", "POST", { producto_id, sustituto_id }),
    eliminarSustituto: (producto_id, sustituto_id) =>
        solicitar("/admin/sustitutos", "DELETE", { producto_id, sustituto_id }),
    guardarProveedor: datos => solicitar("/admin/proveedores", "POST", datos),
    registrarEntradaInventario: datos => solicitar("/admin/entradas", "POST", datos),
    consultarHistorialVentas: ({ fechaInicio, fechaFin }) =>
        consultar("/admin/ventas", { inicio: fechaInicio || "", fin: fechaFin || "" }),
    actualizarHorarioSemanal: dias => solicitar("/admin/horarios/semanal", "PUT", { dias }),
    guardarExcepcionHorario: datos => solicitar("/admin/horarios/excepciones", "POST", datos),
    eliminarExcepcionHorario: id => solicitar(`/admin/horarios/excepciones?id=${id}`, "DELETE"),
    crearAviso: datos => solicitar("/admin/avisos", "POST", datos),
    toggleEstadoAviso: id => solicitar("/admin/avisos/estado", "POST", { id }),
    eliminarAviso: id => solicitar(`/admin/avisos?id=${id}`, "DELETE")
};

const CarniceriaAPI = modoDemo ? CarniceriaDemoAPI : CarniceriaRemota;

const controlModo = document.getElementById("modoDemo");
if (controlModo) {
    controlModo.checked = modoDemo;
    controlModo.addEventListener("change", () => {
        localStorage.setItem("carniceria_modo", controlModo.checked ? "demo" : "servidor");
        location.reload();
    });
}
const indicadorModo = document.getElementById("indicadorModoDemo");
if (indicadorModo) indicadorModo.hidden = !modoDemo;
