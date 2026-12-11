-- ============================================================================
-- SISTEMA DE GESTIÓN OPERATIVA Y ATENCIÓN AL CLIENTE - CARNICERÍA CHECO
-- Script de creación de esquema y carga inicial (MySQL 8.0+)
-- ============================================================================

-- Instalación inicial. Si el esquema ya existe, conserva sus datos.
CREATE DATABASE carniceria_checo CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE carniceria_checo;

-- 1. NEGOCIO
CREATE TABLE NEGOCIO (
    id INT AUTO_INCREMENT PRIMARY KEY,
    nombre VARCHAR(100) NOT NULL,
    telefono VARCHAR(20) NOT NULL,
    zona_horaria VARCHAR(50) NOT NULL DEFAULT 'America/Mexico_City'
) ENGINE=InnoDB;

-- 2. USUARIO (Contraseñas cifradas con SHA-256 - RNF-06)
CREATE TABLE USUARIO (
    id INT AUTO_INCREMENT PRIMARY KEY,
    negocio_id INT NOT NULL,
    nombre VARCHAR(100) NOT NULL,
    usuario VARCHAR(50) NOT NULL UNIQUE,
    password_hash VARCHAR(64) NOT NULL,
    rol ENUM('ADMIN', 'VENDEDOR') NOT NULL,
    activo BOOLEAN NOT NULL DEFAULT TRUE,
    CONSTRAINT fk_usuario_negocio FOREIGN KEY (negocio_id) REFERENCES NEGOCIO(id)
) ENGINE=InnoDB;

-- 3. PRODUCTO
CREATE TABLE PRODUCTO (
    id INT AUTO_INCREMENT PRIMARY KEY,
    negocio_id INT NOT NULL,
    nombre VARCHAR(120) NOT NULL,
    categoria ENUM('CARNICERIA', 'ABARROTES') NOT NULL,
    unidad_medida ENUM('KG', 'PIEZA') NOT NULL,
    precio_actual DECIMAL(10,2) NOT NULL,
    stock_actual DECIMAL(10,3) NOT NULL DEFAULT 0.000,
    stock_minimo DECIMAL(10,3) NOT NULL DEFAULT 0.000,
    activo BOOLEAN NOT NULL DEFAULT TRUE,
    CONSTRAINT fk_producto_negocio FOREIGN KEY (negocio_id) REFERENCES NEGOCIO(id)
) ENGINE=InnoDB;

-- 4. PRODUCTO_SUSTITUTO (RF-02 / RF-08)
CREATE TABLE PRODUCTO_SUSTITUTO (
    producto_id INT NOT NULL,
    sustituto_id INT NOT NULL,
    PRIMARY KEY (producto_id, sustituto_id),
    CONSTRAINT fk_sust_principal FOREIGN KEY (producto_id) REFERENCES PRODUCTO(id) ON DELETE CASCADE,
    CONSTRAINT fk_sust_alternativo FOREIGN KEY (sustituto_id) REFERENCES PRODUCTO(id) ON DELETE CASCADE
) ENGINE=InnoDB;

-- 5. PROVEEDOR (RF-05)
CREATE TABLE PROVEEDOR (
    id INT AUTO_INCREMENT PRIMARY KEY,
    nombre_comercial VARCHAR(120) NOT NULL,
    contacto VARCHAR(100),
    telefono VARCHAR(20),
    notas VARCHAR(255)
) ENGINE=InnoDB;

-- 6. ENTRADA_INVENTARIO y DETALLE_ENTRADA (RF-06)
CREATE TABLE ENTRADA_INVENTARIO (
    entrada_id INT AUTO_INCREMENT PRIMARY KEY,
    proveedor_id INT NOT NULL,
    usuario_id INT NOT NULL,
    fecha DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    observaciones VARCHAR(255),
    CONSTRAINT fk_entrada_proveedor FOREIGN KEY (proveedor_id) REFERENCES PROVEEDOR(id),
    CONSTRAINT fk_entrada_usuario FOREIGN KEY (usuario_id) REFERENCES USUARIO(id)
) ENGINE=InnoDB;

CREATE TABLE DETALLE_ENTRADA (
    id INT AUTO_INCREMENT PRIMARY KEY,
    entrada_id INT NOT NULL,
    producto_id INT NOT NULL,
    cantidad DECIMAL(10,3) NOT NULL,
    costo_unitario DECIMAL(10,2) NOT NULL DEFAULT 0.00,
    CONSTRAINT fk_det_entrada FOREIGN KEY (entrada_id) REFERENCES ENTRADA_INVENTARIO(entrada_id) ON DELETE CASCADE,
    CONSTRAINT fk_det_entrada_prod FOREIGN KEY (producto_id) REFERENCES PRODUCTO(id)
) ENGINE=InnoDB;

-- 7. MERMA (RF-04)
CREATE TABLE MERMA (
    id INT AUTO_INCREMENT PRIMARY KEY,
    producto_id INT NOT NULL,
    usuario_id INT NOT NULL,
    cantidad DECIMAL(10,3) NOT NULL,
    motivo VARCHAR(200) NOT NULL,
    fecha DATE NOT NULL,
    CONSTRAINT fk_merma_producto FOREIGN KEY (producto_id) REFERENCES PRODUCTO(id),
    CONSTRAINT fk_merma_usuario FOREIGN KEY (usuario_id) REFERENCES USUARIO(id)
) ENGINE=InnoDB;

-- 8. CLIENTE (RF-09)
CREATE TABLE CLIENTE (
    id INT AUTO_INCREMENT PRIMARY KEY,
    nombre VARCHAR(120) NOT NULL,
    telefono VARCHAR(20),
    direccion VARCHAR(255)
) ENGINE=InnoDB;

-- 9. VENTA y DETALLE_VENTA (RF-07 / RF-10 / RN-05)
CREATE TABLE VENTA (
    venta_id INT AUTO_INCREMENT PRIMARY KEY,
    folio VARCHAR(20) NOT NULL UNIQUE,
    usuario_id INT NOT NULL,
    cliente_id INT NULL,
    fecha_hora DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    tipo_venta ENUM('MOSTRADOR', 'DOMICILIO') NOT NULL DEFAULT 'MOSTRADOR',
    metodo_pago ENUM('EFECTIVO', 'TRANSFERENCIA', 'TARJETA') NOT NULL DEFAULT 'EFECTIVO',
    total DECIMAL(10,2) NOT NULL,
    INDEX idx_venta_fecha (fecha_hora),
    CONSTRAINT fk_venta_usuario FOREIGN KEY (usuario_id) REFERENCES USUARIO(id),
    CONSTRAINT fk_venta_cliente FOREIGN KEY (cliente_id) REFERENCES CLIENTE(id)
) ENGINE=InnoDB;

CREATE TABLE DETALLE_VENTA (
    id INT AUTO_INCREMENT PRIMARY KEY,
    venta_id INT NOT NULL,
    producto_id INT NOT NULL,
    cantidad DECIMAL(10,3) NOT NULL,
    precio_unitario_aplicado DECIMAL(10,2) NOT NULL,
    subtotal DECIMAL(10,2) NOT NULL,
    CONSTRAINT fk_det_venta FOREIGN KEY (venta_id) REFERENCES VENTA(venta_id) ON DELETE CASCADE,
    CONSTRAINT fk_det_venta_prod FOREIGN KEY (producto_id) REFERENCES PRODUCTO(id)
) ENGINE=InnoDB;

-- 10. HORARIO_SEMANAL (RF-12)
CREATE TABLE HORARIO_SEMANAL (
    id INT AUTO_INCREMENT PRIMARY KEY,
    negocio_id INT NOT NULL,
    dia_semana TINYINT NOT NULL, -- 1 = Lunes ... 7 = Domingo
    cerrado BOOLEAN NOT NULL DEFAULT FALSE,
    hora_apertura TIME NULL,
    hora_cierre TIME NULL,
    UNIQUE KEY uk_negocio_dia (negocio_id, dia_semana),
    CONSTRAINT fk_horario_negocio FOREIGN KEY (negocio_id) REFERENCES NEGOCIO(id)
) ENGINE=InnoDB;

-- 11. EXCEPCION_HORARIO (RF-12 / RN-04)
CREATE TABLE EXCEPCION_HORARIO (
    id INT AUTO_INCREMENT PRIMARY KEY,
    negocio_id INT NOT NULL,
    fecha DATE NOT NULL,
    cerrado BOOLEAN NOT NULL DEFAULT FALSE,
    hora_apertura TIME NULL,
    hora_cierre TIME NULL,
    motivo VARCHAR(200),
    UNIQUE KEY uk_negocio_fecha (negocio_id, fecha),
    CONSTRAINT fk_excepcion_negocio FOREIGN KEY (negocio_id) REFERENCES NEGOCIO(id)
) ENGINE=InnoDB;

-- 12. AVISO (RF-13)
CREATE TABLE AVISO (
    id INT AUTO_INCREMENT PRIMARY KEY,
    negocio_id INT NOT NULL,
    titulo VARCHAR(120) NOT NULL,
    contenido TEXT NOT NULL,
    fecha_publicacion DATE NOT NULL,
    activo BOOLEAN NOT NULL DEFAULT TRUE,
    CONSTRAINT fk_aviso_negocio FOREIGN KEY (negocio_id) REFERENCES NEGOCIO(id)
) ENGINE=InnoDB;

-- ============================================================================
-- DATOS INICIALES (SEED)
-- Contraseña de ambas cuentas de prueba: "123"
-- SHA-256("123") = a665a45920422f9d417e4867efdc4fb8a04a1f3fff1fa07e998e86f7f7a27ae3
-- ============================================================================

INSERT INTO NEGOCIO (id, nombre, telefono, zona_horaria)
VALUES (1, 'Carnicería Checo', '2291234567', 'America/Mexico_City');

INSERT INTO USUARIO (negocio_id, nombre, usuario, password_hash, rol, activo) VALUES
(1, 'Encargado Admin', 'admin', 'a665a45920422f9d417e4867efdc4fb8a04a1f3fff1fa07e998e86f7f7a27ae3', 'ADMIN', TRUE),
(1, 'Despachador Turno 1', 'vendedor', 'a665a45920422f9d417e4867efdc4fb8a04a1f3fff1fa07e998e86f7f7a27ae3', 'VENDEDOR', TRUE);

INSERT INTO PRODUCTO (id, negocio_id, nombre, categoria, unidad_medida, precio_actual, stock_actual, stock_minimo, activo) VALUES
(1, 1, 'Pulpa de cerdo', 'CARNICERIA', 'KG', 128.00, 18.500, 5.000, TRUE),
(2, 1, 'Bistec de res', 'CARNICERIA', 'KG', 195.00, 12.000, 4.000, TRUE),
(3, 1, 'Costilla de cerdo', 'CARNICERIA', 'KG', 135.00, 0.000, 3.000, TRUE),
(4, 1, 'Carne molida especial', 'CARNICERIA', 'KG', 160.00, 6.250, 2.000, TRUE),
(5, 1, 'Tomate rojo saladet', 'ABARROTES', 'KG', 25.00, 15.000, 3.000, TRUE),
(6, 1, 'Cono de huevo blanco (30 pzas)', 'ABARROTES', 'PIEZA', 88.00, 10.000, 3.000, TRUE),
(7, 1, 'Refresco de cola 2L', 'ABARROTES', 'PIEZA', 38.00, 24.000, 6.000, TRUE),
(8, 1, 'Frijoles refritos La Costeña', 'ABARROTES', 'PIEZA', 19.50, 14.000, 5.000, TRUE);

INSERT INTO PRODUCTO_SUSTITUTO (producto_id, sustituto_id) VALUES
(3, 1),
(2, 4);

INSERT INTO PROVEEDOR (nombre_comercial, contacto, telefono, notas) VALUES
('Rastro y Cárnicos del Golfo', 'Sr. Roberto Méndez', '2299876543', 'Surte res y cerdo martes y viernes'),
('Abarrotera Veracruzana', 'Lic. Laura Gómez', '2294567890', 'Enlatados, huevo y refrescos');

INSERT INTO HORARIO_SEMANAL (negocio_id, dia_semana, cerrado, hora_apertura, hora_cierre) VALUES
(1, 1, FALSE, '09:00:00', '22:00:00'),
(1, 2, FALSE, '09:00:00', '22:00:00'),
(1, 3, FALSE, '09:00:00', '22:00:00'),
(1, 4, FALSE, '09:00:00', '22:00:00'),
(1, 5, FALSE, '09:00:00', '22:00:00'),
(1, 6, FALSE, '10:00:00', '20:00:00'),
(1, 7, FALSE, '10:00:00', '20:00:00');

INSERT INTO EXCEPCION_HORARIO (negocio_id, fecha, cerrado, hora_apertura, hora_cierre, motivo)
VALUES (1, DATE_ADD(CURDATE(), INTERVAL 1 DAY), FALSE, '11:00:00', '19:00:00', 'Recepción de mercancía y limpieza profunda por la mañana');

INSERT INTO AVISO (negocio_id, titulo, contenido, fecha_publicacion, activo) VALUES
(1, '¡Carne fresca de cerdo recién llegada!', 'Ya contamos con pulpa, costilla y chuleta fresca del día. Haz tu lista y apártala por WhatsApp.', CURDATE(), TRUE),
(1, 'Formas de pago y envíos locales', 'Aceptamos efectivo, transferencia bancaria y tarjeta en mostrador. Entregas a domicilio sujetas a disponibilidad.', DATE_SUB(CURDATE(), INTERVAL 1 DAY), TRUE);