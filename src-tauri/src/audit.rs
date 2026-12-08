//! Modo auditoría: AdminOps solo mira. Se bloquea en un único punto (el
//! despachador de comandos) todo lo que cambia el equipo, así ningún botón se
//! escapa aunque la interfaz no lo desactive. Lo propio de AdminOps (contactos,
//! notas, informes, diagnósticos) sigue funcionando.
//!
//! Dura mientras AdminOps esté abierta: al volver a abrirla empieza desactivado,
//! salvo que se arranque con `--auditoria`.

use std::sync::atomic::{AtomicBool, Ordering};

static ON: AtomicBool = AtomicBool::new(false);

pub const MESSAGE: &str = "Modo auditoría activo: AdminOps no hace cambios en este equipo. Desactívalo en el menú «⋯» de la barra de arriba para continuar.";

/// Comandos que cambian el equipo (sistema, programas, usuarios, red, archivos).
const BLOCKED: &[&str] = &[
    // barra: pantallas (Win+P), Wi-Fi y Bluetooth, reconectar la Wi-Fi y reiniciar
    "bar_display_mode", "bar_set_radio", "bar_wifi_reconnect", "bar_restart", "usb_fix_letters", "update_uninstall", "kbd_use",
    // connected: buscar driver, volver a detectar y habilitar cambian el equipo
    "connected_action",
    // pantallas: cambiar la resolución o la disposición, confirmar o deshacer, y reiniciar el driver gráfico
    "display_apply",
    "display_confirm",
    "display_undo",
    "display_restart_driver",
    // escanear a carpeta: crea usuario, recurso compartido y reglas del cortafuegos; cambia la contraseña, la red o la firma SMB; crea un acceso
    "scanfolder_setup", "scanfolder_new_password", "scanfolder_private_network", "scanfolder_disable_signing", "scanfolder_desktop_shortcut",
    // uso de la red: pausar OneDrive cierra el programa y programa una tarea
    "onedrive_pause",
    // teclado: dejar solo Español y quitar el atajo de cambio
    "kbd_only_spanish",
    // «Abrir una copia» de lo que no se guardó: crea un archivo en el Escritorio
    "unsaved_copy",
    // Trabajos de noche: empezar ya ejecuta reparaciones.
    "night_run_now",
    // Arreglar un aviso de la campana: limpia, repara o reinicia algo.
    "fix_windows_alert",
    // Ajustes, reparaciones y perfiles
    "apply_tweak",
    "revert_tweak",
    "revert_entry",
    "rescue_create",
    "run_action",
    "fix_finding",
    "apply_profile",
    "revert_profile",
    "create_restore_point",
    "delete_old_restore_points",
    "set_maintenance_schedule",
    "troubleshoot_fix",
    // accesos directos rotos: cambia los .lnk; preferencias de impresión: cambia los tickets de la impresora
    "shortcuts_retarget",
    "print_prefs_set",
    "repair_network",
    // Discos: reparar el sistema de archivos, chkdsk /r y copiar archivos a otra carpeta
    "disk_repair",
    "disk_surface_scan",
    "disk_rescue",
    "disk_capacity_test",
    "disk_format",
    "disk_eject",
    "smart_selftest",
    "partition_table_restore",
    "partition_restore",
    "boot_repair",
    "autorun_disable",
    "driver_rollback",
    "verifier_enable",
    "verifier_disable",
    "carve_recover",
    "disk_clone",
    "backups_run",
    // Programas y Windows
    "remove_apps",
    "reinstall_app",
    "set_startup_enabled",
    // Reiniciar el equipo para seguir un plan de «Preparar equipos»
    "plan_reboot",
    "upgrade_software",
    "install_apps", "user_app_install", "remote_ready_apply", "remote_ready_revert",
    // enlace entre equipos: abrir el puerto, enlazar y mandar órdenes o archivos a otro equipo
    "link_set_accept", "link_pair", "link_remove", "link_call", "link_send_file", "link_net_private", "link_service_set", "link_trust_clear",
    "install_enqueue",
    "install_retry",
    "install_close_and_retry",
    "update_install",
    "uninstall_program",
    "remove_leftovers",
    "remove_orphan_entry",
    "repair_program",
    "install_pawnio",
    "restore_drivers", "driver_copy_install",
    "update_pause",
    "set_update_hidden",
    "disable_task",
    "kill_process",
    "set_autostart",
    "migrate_restore",
    // Dominio, usuarios y seguridad
    "domain_join",
    "domain_leave",
    "domain_repair",
    "rename_computer",
    "create_user",
    "set_user_password",
    "set_user_enabled",
    "set_user_admin",
    "delete_user",
    "rename_user",
    "unlock_account",
    "reset_domain_password",
    "set_dns_filter",
    "set_blocked_sites",
    "set_logon_hours",
    "leave_azure_ad",
    "remove_work_account",
    "office_sign_out",
    "delete_credential",
    "sign_out_windows",
    // Diagnóstico de experto: cerrar un programa o una conexión de red que tiene un archivo, y el usuario de prueba
    "close_holder",
    "close_smb_file",
    "create_test_user",
    "delete_test_user",
    // Red y Wi-Fi
    "set_dns",
    "save_hosts",
    "forget_wifi_profile",
    "set_wifi_radio",
    "restart_wifi_adapter",
    "remove_ghost_wifi",
    "wifi_power_saving_off",
    "enable_wake_on_lan",
    "set_remote_desktop",
    "set_rdp_user",
    "set_connection_password",
    "install_remote_tool",
    "station_action",
    "create_share",
    "remove_share",
    "enable_file_sharing",
    // Descarga la versión nueva y abre su instalador
    "install_update",
    "rollback_previous",
    // Cambia el dueño y los permisos de %ProgramData%\AdminOps
    "auto_return_repair",
    "share_grant",
    "share_revoke",
    "map_network_drive",
    "unmap_network_drive",
    "reconnect_network_drive",
    "set_share_backup",
    "remove_share_backup",
    "run_share_backup",
    // Arreglos rápidos desde la bandeja (cambian el equipo).
    "tray_run_fix",
    // Impresoras
    "clear_printer_queue", "bar_cancel_print_job",
    "set_default_printer",
    "remove_printer",
    // Actualizar el driver de una impresora (y deshacerlo)
    "printer_driver_update",
    "printer_driver_undo",
    "printer_install",
    "run_vendor_installer",
    // Archivos del equipo
    "vault_create",
    "vault_open",
    "vault_close",
    "vault_change_password",
    "vault_add_existing",
    "vault_remove",
    "encrypt_folder",
    "decrypt_archive",
    "wipe_items",
    "space_recycle",
    "space_fill_delete",
    "av_remove_stale",
    "av_enable_defender",
    // Carpeta compartida: olvidar la clave guardada, cerrar conexiones y poner la red como privada; navegador: quitar una extensión
    "share_forget_credential", "share_close_connections", "share_private_network", "browser_remove_extension",
    "wipe_free_space",
    "recover_install",
    "recover_run",
    // El cohete borra temporales y vacía memoria.
    "rocket_boost",
    "rocket_deep_clean",
    "rocket_restart_hung",
    "rocket_prepare_call",
    "rocket_set_startup",
    // Predeterminados para usuarios nuevos (DISM), permisos de cámara y activar/desactivar cámaras.
    "defapps_apply_new_users",
    "cam_allow",
    "cam_enable",
    // Mueve ventanas de otros programas; bloquea los avisos de webs en los ajustes del navegador.
    "bring_windows",
    "web_notifications_remove",
    // Energía: cambia el plan activo del equipo.
    "power_set",
    // Audio: predeterminado, volumen y permisos de micrófono. winget: lo reinstala y restablece orígenes.
    "audio_use",
    "audio_allow_mic",
    "winget_repair",
    // Programas predeterminados: la directiva del equipo.
    "defapps_apply",
    "defapps_remove_policy",
    // Memorias USB: directivas de almacenamiento extraíble.
    "usb_set",
    "usb_allow_for",
];

/// Comandos revisados uno a uno que **no cambian el equipo del cliente**: leen,
/// abren una herramienta de Windows, o solo tocan los datos del propio AdminOps
/// (clientes, contactos, portales, ajustes de la aplicación).
///
/// No es decoración: junto a `BLOCKED` forma la clasificación completa, y la
/// prueba `every_command_is_classified` falla en cuanto se registra un comando
/// nuevo que no esté en ninguna de las dos listas. Así el modo auditoría no se
/// puede escapar por olvido al añadir una función.
///
/// Al añadir un comando, la pregunta es una sola: **¿deja el equipo del cliente
/// distinto a como estaba?** Si la respuesta es sí (o «depende»), va a `BLOCKED`.
/// (Solo se compila en las pruebas: su trabajo es hacerlas fallar, no viajar en el programa.)
#[cfg(test)]
const SAFE: &[&str] = &[
    // accounts
    "accounts_status",
    // agenda
    "list_agenda", "save_visit", "set_visit_status", "delete_visit", "postpone_visit",
    // appbackup
    "backup_app_data", "restore_app_data", "storage_health",
    // appcare
    "autostart_enabled", "auto_return_status", "update_pending", "update_pending_cancel", "data_usage", "data_cleanup", "check_update", "open_release_page",
    // applock
    "lock_status", "lock_verify", "lock_set", "lock_set_idle", "lock_disable", "lock_verify_windows", "data_crypt_status", "data_crypt_enable", "data_crypt_disable", "data_crypt_unlock_recovery",
    // apps
    "app_catalog", "set_catalog_view", "installed_apps", "search_apps", "install_preflight", "save_app_list", "delete_app_list", "install_snapshot", "install_clear", "install_skip", "install_blockers",
    // audit
    "audit_mode", "set_audit_mode",
    // boottime
    "startup_timing", "log_timing",
    // contacts
    "list_contacts", "save_contact", "touch_contact", "bulk_contacts", "merge_contacts", "contact_tag_colors", "set_contact_tag_color",
    "rename_contact_tag", "delete_contact_tag", "list_contact_backups", "backup_contacts_now", "restore_contact_backup", "open_teams", "call_number",
    "save_vcard", "import_contacts", "write_email",
    // diagnostics
    "run_diagnostics", "list_snapshots", "latest_findings", "open_system_tool",
    // diagnostics::report
    "generate_report", "preview_report", "open_report", "reveal_report", "email_report", "email_report_manual",
    // domain
    "domain_status", "domain_check",
    // drivers: copiarlos a una carpeta no cambia el equipo
    "backup_drivers", "driver_copy_scan", "driver_copy_save",
    // elevation
    "is_admin", "relaunch_as_admin", "relaunch_as_user", "tech_on_open", "set_tech_on_open",
    // family
    "dns_filter_status", "blocked_sites", "logon_hours",
    // connected (solo leen)
    "connected_list", "connected_recent",
    // displays, kbdlang y unsaved (solo leen; elegir un archivo solo abre un diálogo)
    // escanear a carpeta (solo mira o abre la carpeta; en auditoría no enciende el registro de SMB1) y uso de la red (solo mide)
    "scanfolder_status", "scanfolder_watch_start", "scanfolder_watch_status", "scanfolder_watch_stop", "scanfolder_diagnose", "scanfolder_open_folder",
    "netusage_start", "netusage_snapshot", "netusage_stop", "netusage_icon",
    // grabar el fallo: solo escribe el vídeo y las marcas en la carpeta de datos de AdminOps y no cambia nada del equipo
    // (la ventana flotante es de AdminOps y se cierra sola); en auditoría funciona igual
    "faultrec_monitors", "faultrec_start", "faultrec_status", "faultrec_capturing", "faultrec_stop", "faultrec_pause", "faultrec_resume", "faultrec_mark", "faultrec_draw", "faultrec_raise_controls", "faultrec_camera", "faultrec_list", "faultrec_get", "faultrec_delete",
    // elegir qué grabar: la lista de ventanas es solo lectura y el selector de zona es una ventana propia de AdminOps
    "faultrec_windows", "faultrec_pick_region", "faultrec_region_done",
    // Vigilar (el último minuto en memoria) y la grabación automática: solo escriben en la carpeta de AdminOps
    "faultrec_watch_start", "faultrec_watch_stop", "faultrec_watch_status", "faultrec_just_happened",
    "faultrec_keep_get", "faultrec_keep_set", "faultrec_auto_get", "faultrec_auto_set", "faultrec_auto_ignore", "faultrec_auto_unignore",
    "faultrec_thumb", "faultrec_to_report", "faultrec_report_remove", "faultrec_export", "faultrec_export_small", "faultrec_export_gif",
    "displays_list", "kbd_state", "unsaved_list", "unsaved_preview", "unsaved_versions", "unsaved_pick",
    // hardware
    "hardware_inventory", "memory_test_result",
    // hardware::sensors
    "read_sensors", "battery_history", "open_third_party_notices",
    // hardware::smart
    "smart_status", "disks_status", "disk_error_history", "problems_list", "night_jobs", "night_job_add", "night_job_remove", "night_set_time", "night_seen", "disk_check", "disk_pick_folder", "bitlocker_local_key", "disk_speed_test", "autobackup_info", "autobackup_set", "autobackup_run_now", "storage_info", "storage_make_portable", "storage_set_browser_on_usb", "company_export", "company_import_preview", "company_import_apply",
    // keys
    "try_shortcut",
    // library
    "library_list", "library_save", "library_delete", "library_touch", "this_place",
    // maintenance
    "boot_analysis", "restore_storage", "list_driver_backups", "maintenance_schedule",
    // metrics
    "get_system_info", "get_live_metrics",
    // migrate
    "migrate_profiles", "migrate_estimate", "migrate_pick_folder", "migrate_backup", "migrate_read_backup",
    // network::diag
    "network_diagnostics",
    // network::lan
    "lan_info", "public_ip", "router_check", "list_routers", "save_router", "delete_router", "wifi_qr", "scan_lan", "set_device_alias",
    "identify_lan", "open_device_page", "lookup_vendors",
    // network::speedtest
    "run_speedtest", "cancel_speedtest", "list_speedtests",
    // network::tools
    "start_ping", "start_trace", "stop_probe", "list_ports", "list_dns_adapters", "read_hosts",
    // network::wifi
    "list_wifi_profiles",
    // network::wifictl
    "wifi_state",
    // iconos de programas y lo que ve el usuario en su Panel (lecturas)
    "program_icons", "appx_icons", "user_panel_get", "user_panel_set", "remote_ready_status", "link_status", "link_pair_cancel", "link_pair_answer", "link_board", "link_history", "link_watch", "link_wake", "link_done_log", "link_help_state", "link_help_ask", "link_help_cancel", "link_net_check", "link_service_state", "link_trust_state", "link_tech_mark",
    // office
    "wake_on_lan", "remote_status", "open_remote_desktop", "open_remote_assistance", "list_shares", "ip_conflicts", "export_csv",
    // shares (consultas; abrir una ruta de red en el Explorador no cambia nada)
    "share_explain", "network_drives", "open_network_path", "remote_shares", "share_sizes", "share_backups",
    // officemap
    "office_map", "save_device_meta", "refresh_device_ips", "watch_status",
    // followups y nota de llamada (datos y ventanas del propio técnico)
    "list_followups", "add_followup", "set_followup_done", "snooze_followup", "delete_followup",
    "open_quick_note", "close_quick_note", "open_screen_clip", "redact_clipboard_image",
    "open_adminops_mini", "close_adminops_mini",
    // el cohete: su ventanita, su modo (ajuste de AdminOps) y abrir AdminOps
    "rocket_size", "rocket_peek", "rocket_memory", "rocket_dock_state", "rocket_cursor_inside", "rocket_deep_scan", "rocket_startup_enabled", "rocket_set_mode", "rocket_open_main", "rocket_status", "rocket_hide_until_restart", "rocket_show_bar",
    // energía (lectura)
    "power_state", "power_profiles", "power_wake",
    // audio (escuchar y un pitido no cambian nada) y winget (comprobar)
    "audio_view", "audio_listen", "audio_beep", "winget_check",
    // programas predeterminados: leer, la elección de la oficina (datos de AdminOps) y abrir Configuración
    "defapps_view", "defapps_set_office", "defapps_open_settings",
    "usb_state", "usb_history",
    // escucharte (graba y reproduce, no cambia nada), la cámara (lectura) y la barra de uso rápido
    "audio_echo", "cam_view", "rocket_bar", "rocket_memory_level", "bar_fixes", "bar_open_comm",
    // abrir Asistencia rápida; la grabación al caso (datos de AdminOps), copiarla al portapapeles y abrirla
    "bar_quick_assist", "bar_screen_clip", "bar_profile", "bar_set_user_tools", "usb_hidden", "bar_ticket_extras", "bar_alerts", "bar_drop", "bar_recent", "bar_drag_out", "bar_copy_recent", "bar_shortcut_from_path", "bar_shortcut_from_url", "bar_open_shortcut", "bar_set_user_shortcuts", "bar_user_shortcuts", "device_in_use", "selfcheck_after_update", "bar_network", "bar_save_desktop", "bar_wireless", "bar_hotkey_status", "bar_hotkeys_suspend", "bar_print_jobs", "energy_state", "bar_open_folder", "bar_lock", "bar_console", "notes_list", "notes_index", "notes_save", "notes_delete", "notes_image", "ui_pref_get", "ui_pref_set", "faultrec_attach_case", "faultrec_copy_file", "faultrec_open_file",
    // ventanas fuera de la pantalla y avisos de webs (solo leer)
    "lost_windows", "web_notifications",
    // bandeja: lista de arreglos (lectura) y lo que queda en modo portable (lectura)
    "tray_fixes_available", "portable_leftovers", "portable_cleanup",
    // cases
    "case_current", "case_open", "case_update", "case_actions", "case_template_draft", "case_draft", "case_close", "case_discard", "cases_for_person",
    // people
    "search_people", "person_details", "laps_password", "bitlocker_recovery",
    // paths
    "get_app_info", "read_log", "log_frontend_error", "open_logs_folder", "open_app_folder",
    // portals
    "list_portals", "save_portal", "delete_portal", "portal_show", "portal_bounds", "portal_hide_all", "portal_reset", "portal_insert_text", "portal_nav", "portal_open_window",
    "portal_open_external", "portal_preload", "portal_close_idle", "portal_go", "portal_allow_domain", "portal_zoom", "portal_find", "portal_login_get", "portal_login_set",
    "portal_compose", "portal_teams", "portal_sign_out", "portal_download_open", "portal_download_reveal", "router_portal", "portal_hide",
    // printers
    "list_printers", "print_test_page", "check_printer", "find_network_printers",
    // printvendor: inventario, biblioteca de drivers (solo copia archivos dentro de los datos de AdminOps), búsqueda en Windows Update (caché propia), página oficial, vigilar Descargas y prueba de escaneo
    "printer_inventory", "scanner_inventory", "driver_library", "driver_library_add", "set_driver_library_dir", "driver_candidates", "open_vendor_page", "watch_downloads", "scanner_test",
    // processes
    "list_processes", "open_process_location",
    // programs
    "list_programs", "scan_leftovers",
    // recover
    "recover_status",
    // remote
    "list_connections", "save_connection", "delete_connection", "connect_rdp", "connect_saved", "test_connection", "remote_tools", "connect_tool_id",
    "open_remote_tool", "rdp_server",
    // security
    "security_audit", "bitlocker_status", "bitlocker_keys", "bitlocker_export", "suspicious_items", "browser_extensions",
    // sheet
    "machine_sheet", "machine_sheet_cached", "open_warranty",
    // software
    "list_software_updates", "ignored_updates", "cached_software_updates", "set_update_ignored",
    // space
    "scan_space", "cancel_space_scan", "av_stale_check", "share_check", "time_check", "shortcuts_broken", "shortcuts_preview", "print_prefs", "browser_audit", "browser_open_reset", "printer_default_pinned", "space_freeable", "space_fill_map", "space_fill_candidates", "space_fill_measure", "space_fill_review", "space_folder", "space_files", "space_kind_files", "space_duplicates", "reveal_in_explorer",
    // Ctrl+K con una IP o ruta de red (ping, puerto, abrir la carpeta en el Explorador) y el archivo soltado en el cohete: solo miran
    "quick_ping", "quick_port", "open_share", "bar_file_info",
    // stations
    "check_stations", "check_stations_stream", "review_station",
    // ¿Qué cambió? y Pregúntale al equipo: solo leen (la foto diaria es un dato propio de AdminOps).
    "whatchanged_info", "whatchanged_snapshot", "whatchanged_since", "ask_pc",
    // support
    "support_package",
    // Prepara un correo (lo envía el técnico) y enseña los términos: no cambian el equipo.
    "report_problem",
    // «Ver el comando» (lee el catálogo), guardarlo como .ps1 donde elija el técnico, medidas de antes y después
    "action_command", "action_save_script", "measure_read", "measure_text", "measure_record",
    // El plan de «Preparar equipos» guardado en los datos de AdminOps (reiniciar sí está bloqueado)
    "plan_state_save", "plan_state_load", "plan_state_clear", "plan_check",
    // Guarda un PDF donde elija el técnico: no cambia el equipo.
    "export_journal_pdf",
    "terms_of_use",
    // target_user
    "get_target_user",
    // task
    "cancel_task",
    // timeline
    "machine_timeline",
    // toolbox
    "list_tools", "launch_tool", "set_tool_favorite", "save_custom_tool", "delete_custom_tool", "pick_tool_target",
    // troubleshoot
    "troubleshoot_check", "quick_net_check",
    // context (barra de arriba)
    "machine_context", "internet_probe",
    // historial de rendimiento, arranques, abrir Teams/Correo, vigilante de la conexión
    "perf_history", "boot_history", "comm_apps", "open_comm",
    // «Ya lo sé» del diagnóstico: una nota del técnico, no cambia el equipo
    "diag_accepted", "diag_accept", "diag_unaccept",
    "netwatch_start", "netwatch_stop", "netwatch_status", "netwatch_clear",
    // tweaks
    "list_tweaks", "tweak_index", "get_journal", "recheck_applied", "list_restore_points", "open_system_restore",
    // tweaks::appx
    "list_apps",
    // tweaks::profiles
    "list_profiles", "save_custom_profile", "delete_custom_profile", "export_custom_profiles", "import_custom_profiles",
    // tweaks::startup
    "list_startup",
    // users
    "list_users", "user_profile_size",
    // vault
    "vault_support", "vault_list", "vault_recovery_key", "vault_save_recovery", "vault_pick_location", "pick_folder", "pick_encrypted_zip",
    // window_state
    "set_ui_zoom", "current_monitor_name", "ui_ready", "ui_booting", "quit_app", "open_mini_monitor",
    // winupdate
    "update_history", "update_pause_state", "update_install_running", "pending_updates", "update_cause",
    // winwatch
    "list_windows_alerts", "mark_windows_alerts_read", "clear_windows_alerts", "check_windows_now", "unread_windows_alerts",
    "dismiss_windows_alert", "mute_windows_alert", "unmute_windows_alert", "muted_windows_alerts",
    // wipe
    "wipe_pick", "open_ms_settings",
    // discos a fondo: solo leen (o guardan copias y ajustes propios de AdminOps)
    "diskwatch_get", "diskwatch_set", "smart_full", "smart_selftest_status", "disk_scan", "disk_scan_live", "disk_scan_last",
    "partition_layout", "partition_backup", "partition_backups", "partition_find_lost",
    "carve_scan", "carve_found", "carve_preview", "disk_clone_live", "disk_clone_last",
    // el caso en tres tonos (solo redacta texto)
    "case_tones", "life_report", "parts_advice", "media_in_use", "describe_file", "reveal_path", "open_dropped_pdf", "compose_mail", "tweak_preview", "error_lookup", "error_codes", "mail_domain_check", "autoruns_list", "crash_report", "stress_run", "stress_live", "stress_history", "perf_insights", "event_digest", "learned_record", "learned_stats", "escalation_pack", "save_text_file", "open_text_file", "vulnerable_programs", "rescue_status", "outbound_list", "error_log_record", "error_log_list", "error_log_report", "error_log_clear", "previous_version", "safe_start_info", "session_page", "safe_start_leave", "safe_start_report", "last_crash", "last_crash_report", "last_crash_dismiss", "alert_rules_get", "alert_rules_templates", "alert_rules_save", "alert_rules_reading", "backups_get", "backups_status", "backups_defaults", "backups_save", "backups_check",
    // etiquetas con QR (crean un PDF en la carpeta de informes)
    "label_qr", "label_sheet",
    // workflow
    "get_settings", "save_settings", "list_clients", "visit_changes", "compare_client_machines", "save_client", "delete_client", "get_session",
    "start_session", "update_session", "cancel_session", "finish_session", "set_next_maintenance", "export_config", "import_config",
    "inventory_add_this", "inventory_remove", "save_network_map",
    // diagnóstico de experto (solo leen; el apunte del culpable es del diario propio de AdminOps)
    "why_not_responding", "file_holders", "holder_drives", "holder_pick", "error_lens_text", "error_lens_image", "error_lens_file", "error_lens_clipboard", "test_user_status", "bisect_note",
];

pub fn active() -> bool {{
    ON.load(Ordering::Relaxed)
}}

/// ¿Hay que rechazar este comando ahora?
pub fn blocks(command: &str) -> bool {
    active() && BLOCKED.contains(&command)
}

pub fn set(on: bool) {
    ON.store(on, Ordering::Relaxed);
    log::info!("Modo auditoría: {}", if on { "activado" } else { "desactivado" });
    // En auditoría no hay marca de «en marcha»: un cierre así no cuenta como cierre de golpe.
    crate::crashmark::audit_changed(on);
}

/// Envuelve el despachador de comandos: con el modo activo, rechaza los que cambian el equipo.
pub fn guard<R: tauri::Runtime, F>(handler: F) -> impl Fn(tauri::ipc::Invoke<R>) -> bool + Send + Sync + 'static
where
    F: Fn(tauri::ipc::Invoke<R>) -> bool + Send + Sync + 'static,
{
    move |invoke| {
        if blocks(invoke.message.command()) {
            log::info!("Modo auditoría: bloqueado {}", invoke.message.command());
            invoke.resolver.reject(MESSAGE);
            return true;
        }
        handler(invoke)
    }
}

#[tauri::command]
pub fn audit_mode() -> bool {
    active()
}

#[tauri::command]
pub fn set_audit_mode(on: bool) {
    set(on);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn blocks_only_system_changes_when_active() {
        set(false);
        assert!(!blocks("apply_tweak"));
        set(true);
        assert!(blocks("apply_tweak"));
        assert!(blocks("domain_join"));
        assert!(!blocks("run_diagnostics"));
        assert!(!blocks("save_contact"));
        assert!(!blocks("set_audit_mode"));
        set(false);
    }

    /// Todo comando bloqueado existe de verdad (una errata lo dejaría sin bloquear).
    #[test]
    fn every_blocked_command_is_registered() {
        let lib = include_str!("lib.rs");
        for c in BLOCKED {
            assert!(lib.contains(&format!("::{c},")), "«{c}» no está registrado en lib.rs");
        }
    }

    /// Nombres de los comandos registrados en `lib.rs`, tal y como los recibe el
    /// despachador (el último tramo tras `::`).
    fn registered() -> Vec<String> {
        let lib = include_str!("lib.rs");
        let block = lib.split("generate_handler![").nth(1).expect("lib.rs registra los comandos");
        let block = block.split("])").next().expect("la lista de comandos se cierra");
        block
            .lines()
            .map(|l| l.trim().trim_end_matches(',').trim())
            .filter(|l| !l.is_empty() && !l.starts_with("//"))
            .map(|l| l.rsplit("::").next().unwrap_or(l).to_string())
            .collect()
    }

    /// **La prueba que sostiene el modo auditoría.** Cada comando registrado está
    /// clasificado: o cambia el equipo (`BLOCKED`) o no (`SAFE`). Si esta prueba
    /// falla es porque se añadió un comando y nadie decidió en cuál va; decidirlo
    /// es parte de añadirlo, no un detalle que se pueda dejar para después.
    #[test]
    fn every_command_is_classified() {
        let sin_clasificar: Vec<String> = registered().into_iter().filter(|c| !BLOCKED.contains(&c.as_str()) && !SAFE.contains(&c.as_str())).collect();
        assert!(
            sin_clasificar.is_empty(),
            "Comandos sin clasificar en audit.rs: {sin_clasificar:?}.
¿Cambian el equipo del cliente? Sí → BLOCKED · No → SAFE."
        );
    }

    /// Ningún comando en las dos listas a la vez, y ninguno que ya no exista.
    #[test]
    fn the_two_lists_are_consistent() {
        let reg = registered();
        for c in SAFE {
            assert!(!BLOCKED.contains(c), "«{c}» está en SAFE y en BLOCKED a la vez");
            assert!(reg.iter().any(|r| r == c), "«{c}» está en SAFE pero ya no se registra en lib.rs");
        }
        assert_eq!(reg.len(), BLOCKED.len() + SAFE.len(), "las dos listas deben cubrir exactamente los comandos registrados");
    }
}
