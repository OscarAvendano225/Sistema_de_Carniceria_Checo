package com.checo;

import java.io.File;
import java.io.FileInputStream;
import java.io.IOException;
import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.SQLException;
import java.util.Properties;

public class ConexionDB {
    private static final Properties props = new Properties();

    static {
        File archivoConfig = new File(System.getenv().getOrDefault("CHECO_DB_CONFIG", "db.properties"));
        if (!archivoConfig.exists()) {
            archivoConfig = new File("backend-java/db.properties");
        }

        if (archivoConfig.exists()) {
            try (FileInputStream fis = new FileInputStream(archivoConfig)) {
                props.load(fis);
            } catch (IOException e) {
                System.err.println("Advertencia: No se pudo leer db.properties, usando valores por defecto.");
            }
        }
    }

    public static Connection obtenerConexion() throws SQLException {
        String host = props.getProperty("db.host", "localhost");
        String port = props.getProperty("db.port", "3306");
        String name = props.getProperty("db.name", "carniceria_checo");
        String user = props.getProperty("db.user", "root");
        String pass = props.getProperty("db.password", "");

        String url = String.format(
            "jdbc:mysql://%s:%s/%s?useSSL=false&connectionTimeZone=America/Mexico_City&allowPublicKeyRetrieval=true",
            host, port, name
        );

        return DriverManager.getConnection(url, user, pass);
    }
}