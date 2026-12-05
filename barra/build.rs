// Nombre, descripción e icono del ejecutable: es lo que enseña el Administrador de tareas en «Aplicaciones de
// arranque» y lo que ve el antivirus en Propiedades → Detalles.
fn main() {
    if std::env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("windows") {
        let mut res = tauri_winres::WindowsResource::new();
        res.set_icon("../src-tauri/icons/icon.ico")
            .set("FileDescription", "AdminOps Barra")
            .set("ProductName", "AdminOps")
            .set("CompanyName", "David Bonilla")
            .set("InternalName", "AdminOps-barra")
            .set("OriginalFilename", "adminops-barra.exe")
            .set("Comments", "Abre la barra de uso rápido de AdminOps al iniciar sesión. No cambia nada del equipo.");
        res.compile().expect("recursos de Windows");
    }
}
