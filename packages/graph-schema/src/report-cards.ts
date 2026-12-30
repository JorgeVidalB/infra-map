/**
 * Fichas del informe en lenguaje simple (tarea 6B.1, ADR-047, F3): por cada regla que avisa, qué
 * pasa, por qué importa, cómo se arregla y quién lo hace. Texto propio y fijo, sin IA.
 *
 * El tipo `Record<AlertRuleId, …>` obliga a escribir la ficha de cada regla nueva del analizador.
 * El nivel de cada regla está en `problems.ts`. Las usa también la API, que guarda sus textos con cada entrega.
 * Lo que es una sospecha y no una certeza (secretos por su forma, un `.env`) dice "revisa si…".
 */
import {
  FIXABLE_RULE_IDS,
  type AlertRuleId,
  type FixableRuleId,
  type SecretShapeId,
} from "./alert-rules.ts";

/** Quién puede arreglarlo: quien programa, o con ayuda de quien administra una cuenta. */
export type ReportWho = "developer" | "account-owner";

export interface ReportCard {
  title: string;
  why: string;
  steps: readonly string[];
  who: ReportWho;
}

const LEAKED_KEY_STEPS = [
  "Comprueba si la clave es real. Si es un ejemplo, no hay nada que arreglar.",
  "Si es real, anúlala en la web del proveedor y crea una nueva. Borrarla del código no basta: sigue en el historial.",
  "Guarda la nueva fuera del código, en una variable de entorno o un gestor de secretos.",
];

/** Clave de un proveedor concreto. `what` va con artículo: "un token de GitHub". */
function leakedKey(what: string, danger: string): ReportCard {
  return {
    title: `Revisa si hay ${what} a la vista en los archivos`,
    why: danger,
    steps: LEAKED_KEY_STEPS,
    who: "account-owner",
  };
}

const SECRET_CARDS: Readonly<Record<SecretShapeId, ReportCard>> = {
  "github-token": leakedKey(
    "un token de GitHub",
    "Quien lo vea puede entrar en tus repositorios y, según sus permisos, cambiar el código.",
  ),
  "gitlab-token": leakedKey(
    "un token de GitLab",
    "Quien lo vea puede entrar en tus repositorios y, según sus permisos, cambiar el código.",
  ),
  "aws-access-key": leakedKey(
    "una clave de Amazon Web Services",
    "Con ella se puede entrar en tu cuenta de la nube, ver datos o generar gastos a tu nombre.",
  ),
  "google-api-key": leakedKey(
    "una clave de Google",
    "Otra persona puede usar los servicios de Google a tu costa si la clave no está limitada.",
  ),
  "stripe-key": leakedKey(
    "una clave de cobros de Stripe",
    "Es la clave real: da acceso a los pagos y a los datos de tus clientes.",
  ),
  "stripe-test-key": {
    ...leakedKey(
      "una clave de prueba de Stripe",
      "No mueve dinero real, pero deja ver y cambiar los datos de prueba, y es fácil que la clave real acabe en el mismo sitio.",
    ),
  },
  "slack-token": leakedKey(
    "un token de Slack",
    "Quien lo vea puede leer o escribir mensajes en tu Slack, según sus permisos.",
  ),
  "npm-token": leakedKey(
    "un token de npm",
    "Quien lo vea puede publicar paquetes en tu nombre, según sus permisos.",
  ),
  "sk-api-key": leakedKey(
    "una clave de un servicio de pago, como los de inteligencia artificial",
    "Otra persona puede usar el servicio y el gasto se carga a tu cuenta.",
  ),
  jwt: {
    title: "Revisa si hay una sesión iniciada guardada en los archivos",
    why: "Es un pase de acceso. Si no ha caducado, quien lo vea puede entrar como esa persona.",
    steps: [
      "Comprueba si el pase es real. Si es un ejemplo, no hay nada que arreglar.",
      "Si es real, cierra esa sesión o cambia la clave con la que se firmó.",
      "Quítalo del código.",
    ],
    who: "developer",
  },
  "private-key": leakedKey(
    "una clave privada",
    "Permite hacerse pasar por tu servidor o entrar en él, según para qué se use.",
  ),
  "url-credentials": {
    title: "Revisa si hay una contraseña escrita dentro de una dirección",
    why: "Si es la contraseña real, por ejemplo de la base de datos, quien vea el código puede usarla.",
    steps: [
      "Comprueba si la contraseña es real. Si es un ejemplo, no hay nada que arreglar.",
      "Si es real, cámbiala en el servicio al que pertenece. Borrarla del código no basta: sigue en el historial.",
      "Guarda la dirección completa fuera del código, en una variable de entorno o un gestor de secretos.",
    ],
    who: "account-owner",
  },
};

type FixedRuleId = Exclude<AlertRuleId, `security/secret-${SecretShapeId}`>;

const FIXED_CARDS: Readonly<Record<FixedRuleId, ReportCard>> = {
  "security/jwt-hardcoded-secret": {
    title: "La clave que protege los inicios de sesión está escrita en el código",
    why: "Quien vea el código puede fabricar un pase y entrar como cualquier usuario.",
    steps: [
      "Crea una clave nueva, larga y aleatoria.",
      "Guárdala fuera del código, en una variable de entorno o un gestor de secretos.",
      "Publica el cambio. Los usuarios tendrán que volver a iniciar sesión.",
    ],
    who: "developer",
  },
  "security/jwt-fallback-secret": {
    title: "Si falta la clave de los inicios de sesión, se usa una escrita en el código",
    why: "Si se publica sin configurar la clave, quien vea el código puede entrar como cualquier usuario.",
    steps: [
      "Quita la clave de reserva: si falta la de verdad, la aplicación no debe arrancar.",
      "Comprueba que la aplicación publicada tiene su propia clave, larga y aleatoria.",
      "Si no la tenía, ponla. Los usuarios tendrán que volver a iniciar sesión.",
    ],
    who: "developer",
  },
  "security/session-hardcoded-secret": {
    title: "La clave que protege las sesiones está escrita en el código",
    why: "Si es la que usa la aplicación publicada, quien vea el código puede falsificar sesiones u otros datos firmados.",
    steps: [
      "Comprueba si la aplicación publicada usa esta clave o tiene otra configurada.",
      "Si la usa, crea una nueva, larga y aleatoria, y guárdala en una variable de entorno o un gestor de secretos.",
      "Quita la del código, también si solo es de reserva: sin clave, la aplicación no debe arrancar.",
    ],
    who: "developer",
  },
  "security/jwt-verification-disabled": {
    title: "La aplicación acepta pases de acceso sin comprobar que sean auténticos",
    why: "Alguien podría fabricar un pase falso y entrar como otra persona.",
    steps: [
      "Activa la comprobación de la firma en los lugares indicados.",
      "Si en alguno solo se lee un dato y la firma ya se comprobó antes, déjalo anotado en el código.",
      "Prueba que un pase modificado se rechaza.",
    ],
    who: "developer",
  },
  "security/jwt-none-algorithm": {
    title: "La aplicación acepta pases de acceso sin firma",
    why: "Cualquiera puede escribir un pase sin firma y entrar como otra persona.",
    steps: [
      'Quita "none" de los algoritmos permitidos y deja solo el que usa la aplicación.',
      "Prueba que un pase sin firma se rechaza.",
    ],
    who: "developer",
  },
  "security/tls-verification-disabled": {
    title: "Una conexión segura no comprueba con quién habla",
    why: "Alguien en medio de la red podría hacerse pasar por el otro servicio y leer o cambiar los datos.",
    steps: [
      "Vuelve a activar la comprobación del certificado.",
      "Si se desactivó por un certificado propio, añádelo a la lista de confianza en vez de saltarse la comprobación.",
    ],
    who: "developer",
  },
  "security/token-in-web-storage": {
    title: "La sesión del usuario se guarda en un lugar poco protegido del navegador",
    why: "Si se cuela un programa malicioso en la página, puede copiar la sesión y usarla.",
    steps: [
      "Guarda la sesión en una cookie que solo pueda leer el servidor (httpOnly, Secure y SameSite).",
      "Quita el guardado actual del código de la página.",
    ],
    who: "developer",
  },
  "security/token-cookie-from-js": {
    title: "La cookie de la sesión se crea desde la página y no desde el servidor",
    why: "Así cualquier programa que se cuele en la página puede leerla y usar la sesión.",
    steps: ["Crea la cookie en el servidor, con las opciones httpOnly, Secure y SameSite."],
    who: "developer",
  },
  "security/cookie-without-httponly": {
    title: "La cookie de la sesión se puede leer desde la página",
    why: "Si se cuela un programa malicioso en la página, puede copiar la sesión y usarla.",
    steps: ["Activa la opción httpOnly en la cookie de los lugares indicados."],
    who: "developer",
  },
  "security/cookie-without-secure": {
    title: "La cookie de la sesión puede viajar sin cifrar",
    why: "En una red abierta, otra persona podría verla y usar la sesión.",
    steps: [
      "Activa la opción secure en la cookie de los lugares indicados.",
      "Comprueba que la web siempre se abre con https.",
    ],
    who: "developer",
  },
  "security/django-insecure-cookie": {
    title: "Las cookies de la aplicación tienen una protección desactivada",
    why: "La sesión de un usuario podría viajar sin cifrar o leerse desde la página.",
    steps: [
      "Pon a True los ajustes de cookies en los lugares indicados.",
      "Si solo hace falta desactivarlos para desarrollar, hazlo en un archivo de ajustes aparte.",
    ],
    who: "developer",
  },
  "security/env-file": {
    title: "Revisa si un archivo de claves (.env) se está compartiendo con el código",
    why: "Ese archivo suele tener contraseñas y claves. Si está en el repositorio, las ve todo el que tenga acceso.",
    steps: [
      "Mira si el archivo está guardado en el repositorio y si sus valores son reales.",
      "Si lo está, quítalo y añádelo a .gitignore. Deja un .env.example sin valores.",
      "Si tenía claves reales, cámbialas: siguen en el historial.",
    ],
    who: "developer",
  },
  "data/django-runsql": {
    title: "Hay cambios de la base de datos escritos a mano",
    why: "Pueden ser difíciles de deshacer si algo sale mal, o fallar en otra base de datos.",
    steps: [
      "Comprueba que cada cambio tenga escrita la forma de deshacerlo.",
      "Pruébalos en una copia antes de aplicarlos en producción.",
    ],
    who: "developer",
  },
  "data/django-no-migrations": {
    title: "Falta el historial de cambios de una parte de la base de datos",
    why: "Al instalar la aplicación de nuevo podrían faltar tablas, y esa parte no funcionaría.",
    steps: [
      "Genera las migraciones de esa parte con makemigrations.",
      "Guárdalas en el repositorio y prueba una instalación desde cero.",
    ],
    who: "developer",
  },
  "deployment/pull-request-target": {
    title: "Una tarea automática trabaja con claves cuando alguien de fuera propone un cambio",
    why: "Si además ejecuta el código propuesto, esa persona podría robar las claves del proyecto.",
    steps: [
      "Cambia pull_request_target por pull_request si la tarea no necesita claves.",
      "Si las necesita, no descargues ni ejecutes en ella el código de la propuesta.",
    ],
    who: "developer",
  },
  "deployment/workflow-permissions": {
    title: "Las tareas automáticas pueden tener más permisos de los que necesitan",
    why: "Si una tarea falla o la manipulan, cuantos menos permisos tenga, menos daño puede hacer.",
    steps: ["Añade a cada tarea un bloque permissions con lo mínimo que necesita."],
    who: "developer",
  },
  "deployment/unpinned-action": {
    title: "Las tareas automáticas usan piezas de terceros que pueden cambiar sin aviso",
    why: "Si alguien modifica una de esas piezas, el cambio entra en tu proyecto sin que nadie lo revise.",
    steps: [
      "Fija cada pieza a una versión exacta (su SHA).",
      "Usa Dependabot o Renovate para recibir las actualizaciones como propuestas.",
    ],
    who: "developer",
  },
  "deployment/docker-unpinned": {
    title: "La aplicación se construye sobre una base sin versión fija",
    why: "La base puede cambiar de un día a otro, y la aplicación dejar de funcionar sin haberla tocado.",
    steps: ["Escribe la versión exacta de la imagen base en el Dockerfile."],
    who: "developer",
  },
  "deployment/docker-root": {
    title: "La aplicación funciona con permisos de administrador dentro de su contenedor",
    why: "Si alguien logra entrar en ella, tendría más facilidades para hacer daño.",
    steps: [
      "Crea un usuario sin privilegios en el Dockerfile y actívalo con USER.",
      "Prueba que la aplicación sigue pudiendo escribir donde lo necesita.",
    ],
    who: "developer",
  },
  "deployment/docker-add-url": {
    title: "Al construir la aplicación se descarga un archivo sin comprobarlo",
    why: "Si alguien cambia ese archivo en su origen, entraría en tu aplicación sin que se note.",
    steps: ["Descarga el archivo comprobando su huella (checksum)."],
    who: "developer",
  },
  "deployment/docker-pipe-shell": {
    title: "Al construir la aplicación se ejecuta un programa de internet sin comprobarlo",
    why: "Si alguien cambia ese programa en su origen, se ejecutaría en tu aplicación sin que se note.",
    steps: [
      "Descarga primero el programa, comprueba su huella (checksum) y ejecútalo después.",
      "Si existe como paquete oficial, usa el paquete.",
    ],
    who: "developer",
  },
};

const CARDS: ReadonlyMap<string, ReportCard> = new Map([
  ...Object.entries(FIXED_CARDS),
  ...Object.entries(SECRET_CARDS).map(
    ([id, card]) => [`security/secret-${id}`, card] as [string, ReportCard],
  ),
]);

/** Ficha de una regla. El `ruleId` viene del grafo: un `Map` no confunde `__proto__` con una. */
export function reportCard(ruleId: string | undefined): ReportCard | undefined {
  return ruleId === undefined ? undefined : CARDS.get(ruleId);
}

/** Qué cambia el arreglo de un aviso y qué hay que probar después (ADR-061, A7). */
export interface ReportFix {
  ruleId: FixableRuleId;
  change: string;
  test: string;
}

/** Como los textos del PR, que escribe la API (`apps/api/src/github/fixes.ts`). */
const FIXES: Readonly<Record<FixableRuleId, Omit<ReportFix, "ruleId">>> = {
  "security/cookie-without-httponly": {
    change: "Activa httpOnly en la cookie de sesión: ningún programa de la página podrá leerla.",
    test: "Entra y sal de la aplicación. Si la página leía esa cookie, esa parte dejará de funcionar.",
  },
  "security/cookie-without-secure": {
    change: "Activa secure en la cookie de sesión: solo viajará por https.",
    test: "Entra en la aplicación con https. Sin https, la sesión no se guardará.",
  },
  "security/django-insecure-cookie": {
    change: "Activa los ajustes de Django que protegen las cookies.",
    test: "Entra en la aplicación y envía un formulario, con https. Sin https, puede que no se pueda entrar.",
  },
  "security/tls-verification-disabled": {
    change: "Vuelve a comprobar con quién se conecta la aplicación.",
    test: "Prueba lo que usa esa conexión. Si el otro servicio tiene un certificado propio, fallará hasta añadirlo a los de confianza.",
  },
};

/** El arreglo de una regla, si se puede proponer uno. */
export function reportFix(ruleId: string | undefined): ReportFix | undefined {
  const id = FIXABLE_RULE_IDS.find((candidate) => candidate === ruleId);
  return id && { ruleId: id, ...FIXES[id] };
}
