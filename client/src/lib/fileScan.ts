import { supabase } from "./supabase";

/**
 * Valida en servidor un archivo recién subido a Storage.
 *
 * El archivo queda en cuarentena (solo lo ve quien lo subió, 15 minutos)
 * hasta que la Edge Function `scan-uploaded-file` comprueba su firma real,
 * su estructura, la ausencia de contenido activo y, si hay motor configurado,
 * el antivirus. Si se rechaza, la función lo elimina y aquí se lanza un error
 * con el motivo para que el flujo no llegue a asociarlo.
 */
export async function scanUploadedFile(bucket: string, path: string): Promise<void> {
  const { data, error } = await supabase.functions.invoke("scan-uploaded-file", {
    body: { bucket, path },
  });

  if (error) {
    let message = "No se ha podido validar el archivo. Inténtalo de nuevo.";
    const context = (error as { context?: Response }).context;
    if (context && typeof context.json === "function") {
      try {
        const body = await context.json();
        if (body && typeof body.error === "string" && body.error.length <= 300) message = body.error;
      } catch {
        // respuesta sin JSON: se mantiene el mensaje genérico
      }
    }
    throw new Error(message);
  }

  if (!data || data.status !== "clean") {
    throw new Error(typeof data?.error === "string" ? data.error : "El archivo no ha superado la validación de seguridad.");
  }
}
