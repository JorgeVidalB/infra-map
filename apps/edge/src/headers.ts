// Aparte del worker: Cloudflare no arranca si su módulo de entrada exporta algo que no sea un handler.

/** Demuestra a la API que la petición viene de aquí. */
export const GATEWAY_HEADER = "x-infra-map-gateway";
/** IP de quien visita la web; la API solo la cree junto a la clave. */
export const CLIENT_IP_HEADER = "x-infra-map-client-ip";
