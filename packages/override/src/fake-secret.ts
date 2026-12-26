/**
 * Token falso con forma de token de GitHub, solo para tests. Se arma en tiempo de ejecución para que
 * gitleaks no lo marque en el código fuente; no es una credencial real.
 */
export const FAKE_SECRET = ["ghp", "_", "Fak3T0k3nF0rT3st1ngInfraMap0nly00000"].join("");
