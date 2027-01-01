/**
 * Valeur de `trust proxy` pour Express, lue dans TRUST_PROXY.
 *
 * Derrière un ou plusieurs proxys (Vercel puis Render), `req.ip` vaut sinon
 * l'adresse du dernier proxy : tous les clients partageraient le même compteur
 * de la limitation de débit. TRUST_PROXY donne le nombre de proxys de confiance
 * devant l'API ; vide ou 0 en local, où aucun proxy n'est présent.
 * Une valeur trop grande laisserait un client choisir son IP via X-Forwarded-For.
 */
export function trustProxySetting(value: string | undefined): number | false {
  const trimmed = value?.trim();
  if (!trimmed) return false;
  const hops = Number(trimmed);
  if (!Number.isInteger(hops) || hops < 0 || hops > 10) {
    throw new Error('TRUST_PROXY doit être un nombre entier de proxys entre 0 et 10');
  }
  return hops === 0 ? false : hops;
}
