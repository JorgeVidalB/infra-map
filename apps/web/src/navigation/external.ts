/** Sale de la web a otra dirección. Va aparte para que los tests la sustituyan. */
export function leaveTo(url: string): void {
  location.assign(url);
}
