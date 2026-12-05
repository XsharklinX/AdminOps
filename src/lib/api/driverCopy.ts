// Copia de los drivers del equipo (drivers.rs): los que no vienen con Windows, a una carpeta o memoria USB.
import { invoke } from "./core";

export interface ThirdPartyDriver {
  /** `oem12.inf`. */
  inf: string;
  /** El nombre original del paquete (`netrtwlane.inf`). */
  original: string;
  provider: string;
  /** Los dispositivos que lo usan ahora; vacío si está en el equipo pero no lo usa ninguno. */
  devices: string[];
  version: string;
  class: string;
  size: number;
}

export interface DriverScan {
  /** «HP ProBook 450 G8» (o «este equipo»), para el nombre de la carpeta. */
  model: string;
  drivers: ThirdPartyDriver[];
  totalSize: number;
  devicesInUse: number;
}

export interface DriverCopyResult {
  dir: string;
  /** «E:\…\Drivers HP ProBook 450 G8 (2026-12-05)»: sin la ruta entera. */
  shown: string;
  copied: number;
  total: number;
  failed: string[];
  cancelled: boolean;
}

export const driverCopyApi = {
  scan: () => invoke<DriverScan>("driver_copy_scan"),
  /** Copia todos a una carpeta nueva dentro de `parent` (tarea «drivers-copy»). */
  save: (parent: string) => invoke<DriverCopyResult>("driver_copy_save", { parent }),
  /** Instala todos los de una copia (tarea «drivers-install»). */
  install: (dir: string) => invoke<string>("driver_copy_install", { dir }),
};
