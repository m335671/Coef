import { create } from 'zustand';

import { ClientED, type Session } from '@/api/ecoledirecte/client';
import { ErreurED } from '@/api/ecoledirecte/erreurs';
import { versProfil } from '@/api/ecoledirecte/mapping';
import type { Profil } from '@/domain/types';
import { ecrirePreference, effacerBase, lirePreference } from '@/storage/base';
import { comptesEnregistres, lireAcces, migrerSecrets, oublierCompte, sauverAcces, sauverMotDePasse, toutEffacerSecrets } from '@/storage/secrets';
import { activerSynchroAuto, desactiverSynchroAuto } from '@/sync/tache';

import { reconnecter } from './acces';

import { demanderAutorisation } from '../../../modules/notifications-locales';
import { effacerFichiers } from '../vie/fichiers';

type EtatCompte = {
  client?: ClientED;
  idCompte?: string;
  profils: Profil[];
  /** Compte restauré sans réseau : profils et notes en cache, pas de client tant qu'ED est injoignable. */
  horsLigne: boolean;
  /** Reconnexion de fond refusée par ED (accès périmé) : retour à l'écran de connexion. */
  expiree: boolean;
  /**
   * Lancement : ouvre aussitôt sur le cache (profils gardés dans la base chiffrée), se reconnecte en fond.
   * Sans cache, attend la reconnexion. Faux s'il n'y a pas de session enregistrée.
   */
  demarrer: () => Promise<boolean>;
  /** Reprend la session enregistrée, sans mot de passe ; une seule reprise à la fois. Faux s'il n'y en a pas. */
  restaurer: () => Promise<boolean>;
  /** Avec « rester connecté », le mot de passe saisi est gardé (chiffré) pour se reconnecter si l'accès est refusé. */
  ouvrir: (session: Session, resterConnecte: boolean, motDePasse?: string) => Promise<void>;
  deconnecter: () => Promise<void>;
  toutEffacer: () => Promise<void>;
};

function idDe(session: Session): string {
  const principal = session.comptes.find((c) => c.main) ?? session.comptes[0]!;
  return String(principal.idLogin);
}

let reprise: Promise<boolean> | undefined;
/** Dernier échec de reprise : chaque écran qui charge la redemandait, et ED (pare-feu) se voyait mitraillé. */
let echec: { date: number; erreur: unknown } | undefined;
const PAUSE_APRES_ECHEC = 60_000;

export const useCompte = create<EtatCompte>((set, get) => ({
  profils: [],
  horsLigne: false,
  expiree: false,

  async demarrer() {
    await migrerSecrets();
    const id = (await comptesEnregistres())[0];
    if (!id || !(await lireAcces(id))) return false;
    const profils = await lirePreference<Profil[]>(`profils.${id}`, []);
    if (profils.length === 0) return get().restaurer();
    set({ idCompte: id, profils, horsLigne: true });
    get()
      .restaurer()
      .catch(() => undefined); // réseau : on reste sur le cache ; accès refusé : `expiree`
    return true;
  },

  restaurer() {
    if (!reprise && echec && Date.now() - echec.date < PAUSE_APRES_ECHEC) return Promise.reject(echec.erreur);
    reprise ??= (async () => {
      // shortcut: reprend le premier compte enregistré ; un sélecteur viendra s'il y a plusieurs comptes de connexion.
      const id = (await comptesEnregistres())[0];
      if (!id || !(await lireAcces(id))) return false;
      try {
        const session = await reconnecter(id);
        await get().ouvrir(session, true);
        return true;
      } catch (e) {
        // Accès refusé par ED : il ne resservira pas. Le garder faisait retenter la reconnexion à chaque retour dans
        // l'app et à chaque vérification de fond, y compris pendant la nouvelle connexion par mot de passe.
        if (e instanceof ErreurED && e.type === 'session-expiree') {
          set({ expiree: true });
          throw e;
        }
        // Hors ligne ou ED en panne (maintenance de nuit, pare-feu…) : l'accès reste bon, on reste sur le cache plutôt
        // que de renvoyer vers la connexion ; la reconnexion sera retentée après la pause.
        echec = { date: Date.now(), erreur: e };
        // Déjà ouvert sur le cache : les profils ne sont pas remplacés (de nouveaux objets faisaient recharger les
        // écrans, qui relançaient la reprise : boucle).
        if (get().horsLigne && get().idCompte === id) throw e;
        const profils = await lirePreference<Profil[]>(`profils.${id}`, []);
        if (profils.length === 0) {
          if (get().horsLigne) set({ expiree: true });
          throw e;
        }
        set({ idCompte: id, profils, horsLigne: true });
        throw e;
      }
    })().finally(() => (reprise = undefined));
    return reprise;
  },

  async ouvrir(session, resterConnecte, motDePasse) {
    echec = undefined;
    const id = idDe(session);
    const sauver = resterConnecte ? (a: Session['acces']) => sauverAcces(id, a) : () => undefined;
    await sauver(session.acces);
    if (resterConnecte && motDePasse) await sauverMotDePasse(id, motDePasse);
    const profils = session.comptes.map(versProfil);
    set({ client: new ClientED(session, sauver, resterConnecte ? () => reconnecter(id) : undefined), idCompte: id, profils, horsLigne: false, expiree: false });
    // Synchro et notifications en arrière-plan seulement pour un compte gardé (sinon pas d'accès pour se reconnecter).
    if (resterConnecte) {
      await ecrirePreference(`profils.${id}`, profils); // dans la base chiffrée, pour ouvrir hors ligne
      await demanderAutorisation();
      await activerSynchroAuto();
    }
  },

  async deconnecter() {
    const id = get().idCompte;
    if (id) await oublierCompte(id);
    if ((await comptesEnregistres()).length === 0) await desactiverSynchroAuto();
    effacerFichiers();
    set({ client: undefined, idCompte: undefined, profils: [] });
  },

  async toutEffacer() {
    await desactiverSynchroAuto();
    await effacerBase();
    await toutEffacerSecrets();
    effacerFichiers();
    set({ client: undefined, idCompte: undefined, profils: [] });
  },
}));
