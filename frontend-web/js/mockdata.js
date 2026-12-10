// js/mockData.js
// Simulación de base de datos relacional (MySQL) en memoria/localStorage

const STORAGE_KEY = "carniceria_checo_db_v1";

function obtenerFechaRelativa(diasOffset) {
    const fecha = new Date();
    fecha.setDate(fecha.getDate() + diasOffset);
    const yyyy = fecha.getFullYear();
    const mm = String(fecha.getMonth() + 1).padStart(2, "0");
    const dd = String(fecha.getDate()).padStart(2, "0");
    return `${yyyy}-${mm}-${dd}`;
}

const DATOS_INICIALES = {
    negocio: {
        id: 1,
        nombre: "Carnicería Checo",
        telefono: "2291234567", // Número para armado de pedido por WhatsApp
        zona_horaria: "America/Mexico_City"
    },
    usuarios: [
        { id: 1, negocio_id: 1, nombre: "Encargado Admin", usuario: "admin", password: "123", rol: "ADMIN", activo: true },
        { id: 2, negocio_id: 1, nombre: "Despachador Turno 1", usuario: "vendedor", password: "123", rol: "VENDEDOR", activo: true }
    ],
    // 1 = Lunes ... 7 = Domingo (Horario documentado en evidencia de campo)
    horario_semanal: [
        { id: 1, negocio_id: 1, dia_semana: 1, cerrado: false, hora_apertura: "09:00", hora_cierre: "22:00" },
        { id: 2, negocio_id: 1, dia_semana: 2, cerrado: false, hora_apertura: "09:00", hora_cierre: "22:00" },
        { id: 3, negocio_id: 1, dia_semana: 3, cerrado: false, hora_apertura: "09:00", hora_cierre: "22:00" },
        { id: 4, negocio_id: 1, dia_semana: 4, cerrado: false, hora_apertura: "09:00", hora_cierre: "22:00" },
        { id: 5, negocio_id: 1, dia_semana: 5, cerrado: false, hora_apertura: "09:00", hora_cierre: "22:00" },
        { id: 6, negocio_id: 1, dia_semana: 6, cerrado: false, hora_apertura: "10:00", hora_cierre: "20:00" },
        { id: 7, negocio_id: 1, dia_semana: 7, cerrado: false, hora_apertura: "10:00", hora_cierre: "20:00" }
    ],
    // Excepción de prueba configurada para mañana (RN-04)
    excepcion_horario: [
        {
            id: 1,
            negocio_id: 1,
            fecha: obtenerFechaRelativa(1),
            cerrado: false,
            hora_apertura: "11:00",
            hora_cierre: "19:00",
            motivo: "Recepción de mercancía y limpieza profunda por la mañana"
        }
    ],
    avisos: [
        {
            id: 1,
            negocio_id: 1,
            titulo: "¡Carne fresca de cerdo recién llegada!",
            contenido: "Ya contamos con pulpa, costilla y chuleta fresca del día. Haz tu lista y apártala por WhatsApp.",
            fecha_publicacion: obtenerFechaRelativa(0),
            activo: true
        },
        {
            id: 2,
            negocio_id: 1,
            titulo: "Formas de pago y envíos locales",
            contenido: "Aceptamos efectivo, transferencia bancaria y tarjeta en mostrador. Entregas a domicilio sujetas a disponibilidad.",
            fecha_publicacion: obtenerFechaRelativa(-1),
            activo: true
        }
    ],
    productos: [
        { id: 1, negocio_id: 1, nombre: "Pulpa de cerdo", categoria: "CARNICERIA", unidad_medida: "KG", precio_actual: 128.00, stock_actual: 18.500, stock_minimo: 5.000, activo: true },
        { id: 2, negocio_id: 1, nombre: "Bistec de res", categoria: "CARNICERIA", unidad_medida: "KG", precio_actual: 195.00, stock_actual: 12.000, stock_minimo: 4.000, activo: true },
        { id: 3, negocio_id: 1, nombre: "Costilla de cerdo", categoria: "CARNICERIA", unidad_medida: "KG", precio_actual: 135.00, stock_actual: 0.000, stock_minimo: 3.000, activo: true },
        { id: 4, negocio_id: 1, nombre: "Carne molida especial", categoria: "CARNICERIA", unidad_medida: "KG", precio_actual: 160.00, stock_actual: 6.250, stock_minimo: 2.000, activo: true },
        { id: 5, negocio_id: 1, nombre: "Tomate rojo saladet", categoria: "ABARROTES", unidad_medida: "KG", precio_actual: 25.00, stock_actual: 15.000, stock_minimo: 3.000, activo: true },
        { id: 6, negocio_id: 1, nombre: "Cono de huevo blanco (30 pzas)", categoria: "ABARROTES", unidad_medida: "PIEZA", precio_actual: 88.00, stock_actual: 10.000, stock_minimo: 3.000, activo: true },
        { id: 7, negocio_id: 1, nombre: "Refresco de cola 2L", categoria: "ABARROTES", unidad_medida: "PIEZA", precio_actual: 38.00, stock_actual: 24.000, stock_minimo: 6.000, activo: true },
        { id: 8, negocio_id: 1, nombre: "Frijoles refritos La Costeña", categoria: "ABARROTES", unidad_medida: "PIEZA", precio_actual: 19.50, stock_actual: 14.000, stock_minimo: 5.000, activo: true }
    ],
    // Relación de sustitutos (Costilla de cerdo agotada -> sugiere Pulpa de cerdo)
    producto_sustituto: [
        { producto_id: 3, sustituto_id: 1 },
        { producto_id: 2, sustituto_id: 4 }
    ],
    proveedores: [
        { id: 1, nombre_comercial: "Rastro y Cárnicos del Golfo", contacto: "Sr. Roberto Méndez", telefono: "2299876543", notas: "Surte res y cerdo martes y viernes" },
        { id: 2, nombre_comercial: "Abarrotera Veracruzana", contacto: "Lic. Laura Gómez", telefono: "2294567890", notas: "Enlatados, huevo y refrescos" }
    ],
    clientes: [],
    ventas: [],
    mermas: []
};

function obtenerDB() {
    const guardado = localStorage.getItem(STORAGE_KEY);
    if (!guardado) {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(DATOS_INICIALES));
        return JSON.parse(JSON.stringify(DATOS_INICIALES));
    }
    return JSON.parse(guardado);
}

function guardarDB(db) {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(db));
}