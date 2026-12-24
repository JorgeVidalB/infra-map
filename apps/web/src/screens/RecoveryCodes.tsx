/** Los códigos de recuperación, justo después de crearlos: no se vuelven a mostrar. */
import { PRIMARY, ShownOnce } from "../components/ui.tsx";

export function RecoveryCodes({ codes, onSaved }: { codes: string[]; onSaved: () => void }) {
  return (
    <>
      <ShownOnce label="Tus códigos nuevos" value={codes.join("\n")}>
        Guarda estos códigos en un sitio seguro, fuera de este dispositivo. Si pierdes tu llave,
        cada uno te deja entrar una vez. <strong>No se vuelven a mostrar.</strong>
      </ShownOnce>
      <button type="button" className={`${PRIMARY} self-start`} onClick={onSaved}>
        Ya los he guardado
      </button>
    </>
  );
}
