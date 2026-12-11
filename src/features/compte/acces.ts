// Reconnexion silencieuse partagée par l'app et la tâche de fond (même runtime JS) : l'accessToken ne sert qu'une
// fois, deux reconnexions simultanées avec le même jeton en perdaient une, et le compte était oublié à tort.
import { reconnexion, type Session } from '@/api/ecoledirecte/client';
import { ErreurED } from '@/api/ecoledirecte/erreurs';
import { lireAcces, oublierCompte, sauverAcces } from '@/storage/secrets';

import { effacerCookies } from '../../../modules/notifications-locales';

let file: Promise<unknown> = Promise.resolve();

/**
 * Une reconnexion à la fois, toujours avec l'accès le plus récent, sauvegardé aussitôt. Refus d'ED : si l'accès a
 * changé entre-temps (sauvé par un autre chemin), un essai avec le nouveau ; sinon le compte est oublié.
 */
export function reconnecter(idCompte: string): Promise<Session> {
  const r = file.then(async () => {
    const acces = await lireAcces(idCompte);
    if (!acces) throw new ErreurED('session-expiree', 'aucun accès');
    let session: Session;
    try {
      session = await reconnexion(acces).catch((e: unknown) => {
        // Hypothèse (11/12/2026, HTTP 500 dès login.awp?gtk=1, jusque-là sans cause connue) : un cookie périmé du client
        // natif, comme le 29/11. Effacés (la session passe par X-Token, pas par eux), puis un second essai.
        if (!(e instanceof ErreurED && (e.type === 'serveur' || e.type === 'bloque') && e.detail?.startsWith('/login.awp'))) throw e;
        effacerCookies();
        return reconnexion(acces);
      });
    } catch (e) {
      if (!(e instanceof ErreurED && e.type === 'session-expiree')) throw e;
      const recent = await lireAcces(idCompte);
      if (!recent || recent.accessToken === acces.accessToken) {
        await oublierCompte(idCompte);
        throw e;
      }
      session = await reconnexion(recent).catch(async (e2: unknown) => {
        if (e2 instanceof ErreurED && e2.type === 'session-expiree') await oublierCompte(idCompte);
        throw e2;
      });
    }
    await sauverAcces(idCompte, session.acces); // l'accessToken précédent ne sert plus
    return session;
  });
  file = r.catch(() => undefined);
  return r;
}
