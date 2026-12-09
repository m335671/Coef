// Synchro en arrière-plan (WorkManager sur Android, BGTaskScheduler sur iOS) et notifications locales.
// Importé au démarrage (app/_layout) : la tâche doit être définie avant que le système la réveille.
import * as BackgroundTask from 'expo-background-task';
import * as TaskManager from 'expo-task-manager';
import { AppState } from 'react-native';

import { ClientED } from '@/api/ecoledirecte/client';
import { ErreurED } from '@/api/ecoledirecte/erreurs';
import { versProfil } from '@/api/ecoledirecte/mapping';
import type { DocumentEleve, EvenementVieScolaire, Message } from '@/domain/types';
import { reconnecter } from '@/features/compte/acces';
import { depot, ecrireCache, ecrirePreference, lireCache, lirePreference } from '@/storage/base';
import { comptesEnregistres, sauverAcces } from '@/storage/secrets';

import { afficher, type EcranVerrouille, lancerTestFond } from '../../modules/notifications-locales';
import { remplacerEnBase } from '@/features/notes/simulation';
import { annonceRemplacement } from '@/features/notes/remplacement';

import { annonce, annonceDocuments, annonceMessages, annonceVieScolaire, cleDocument, libelleMatiere, nouveaux, nouveauxMessages } from './annonce';
import { ajouterBilan, type BilanFond, decrireBilan, echecsConsecutifs } from './historique';
import { DELAI_MIN_MS, synchroniser } from './synchro';

export const TACHE = 'coef.synchro-notes';
export const PREF_ECRAN_VERROUILLE = 'notifications.ecran-verrouille';
/** Bilan de la dernière synchro d'arrière-plan, affiché dans Réglages : sans lui, un échec passe inaperçu. */
export const PREF_BILAN_FOND = 'synchro.fond';
/** Les derniers bilans (le plus récent d'abord), pour l'historique de Réglages. */
export const PREF_HISTORIQUE_FOND = 'synchro.fond.historique';
/** Date d'une demande de test (bouton de Réglages) : la prochaine vérification annonce son résultat. */
const PREF_TEST_FOND = 'synchro.fond.test';
/** Lisible sur l'écran verrouillé selon le réglage du téléphone, sauf choix contraire dans Réglages. */
export const ECRAN_VERROUILLE_DEFAUT: EcranVerrouille = 'systeme';

/** Enregistre le bilan ; rend l'historique à jour (vide si la base est indisponible). */
async function bilan(b: Omit<BilanFond, 'date'>): Promise<BilanFond[]> {
  const complet: BilanFond = { date: new Date().toISOString(), ...b };
  try {
    await ecrirePreference(PREF_BILAN_FOND, complet);
    const h = ajouterBilan(await lirePreference<BilanFond[]>(PREF_HISTORIQUE_FOND, []), complet);
    await ecrirePreference(PREF_HISTORIQUE_FOND, h);
    return h;
  } catch {
    // Base indisponible : le bilan est perdu, la synchro elle-même a eu lieu.
    return [];
  }
}
/** Échecs d'affilée avant de prévenir : une panne d'une heure ou deux d'ED (maintenance de nuit) ne mérite pas de notification. */
const ECHECS_AVANT_ALERTE = 3;
/** Minutes. Le système peut espacer davantage (batterie, réseau). */
const INTERVALLE = 60;

const idNotification = (eleveId: string) => Number(eleveId) % 2_147_483_647 || 1;
// Une notification de messages ne remplace pas celle des notes du même élève.
const idNotificationMessages = (eleveId: string) => 1_000_000_000 + (Number(eleveId) % 1_000_000_000 || 1);
// Documents et vie scolaire : leurs propres plages, sous 2^31.
const idNotificationDocuments = (eleveId: string) => 2_000_000_000 + (Number(eleveId) % 50_000_000 || 1);
const idNotificationVie = (eleveId: string) => 2_050_000_000 + (Number(eleveId) % 50_000_000 || 1);

/** Synchronise chaque élève de chaque compte enregistré et notifie ses nouvelles notes. */
export async function synchroniserComptes(): Promise<number> {
  let notifiees = 0;
  const ecranVerrouille = await lirePreference<EcranVerrouille>(PREF_ECRAN_VERROUILLE, ECRAN_VERROUILLE_DEFAUT);
  for (const id of await comptesEnregistres()) {
    let session;
    try {
      session = await reconnecter(id);
    } catch (e) {
      if (!(e instanceof ErreurED && e.type === 'session-expiree')) throw e;
      // Accès refusé par ED : oublié par reconnecter (le retenter chaque heure ne sert à rien), l'élève est prévenu une fois.
      await afficher(
        ID_NOTIFICATION_RECONNEXION,
        'Coef : reconnexion nécessaire',
        'EcoleDirecte a fermé la session. Ouvre Coef pour te reconnecter.',
        'systeme',
      );
      continue;
    }
    const client = new ClientED(session, (a) => sauverAcces(id, a), () => reconnecter(id));
    const eleves = session.comptes.map(versProfil).flatMap((p) => p.eleves);
    for (const e of eleves) {
      const prenom = eleves.length > 1 ? e.prenom : undefined;
      notifiees += await verifierMessages(client, e.id, prenom, ecranVerrouille);
      notifiees += await verifierListe<EvenementVieScolaire>({
        cle: `vie:${e.id}`,
        lire: () => client.vieScolaire(e.id),
        detecter: (avant, apres) => nouveaux(avant, apres, (x) => x.id),
        annoncer: (n) => annonceVieScolaire(n, prenom),
        idNotif: idNotificationVie(e.id),
        ecranVerrouille,
      });
      notifiees += await verifierListe<DocumentEleve>({
        cle: `documents:${e.id}`,
        // L'année en cours seulement (les archives sont lues par l'écran Documents) ; sans liste connue, rien à comparer.
        lire: () => client.documents(e.id, undefined, 0),
        detecter: (avant, apres) => nouveaux(avant, apres, cleDocument),
        fusionner: (avant, nouveauxDocs) => (avant ? [...nouveauxDocs, ...avant] : undefined),
        annoncer: (n) => annonceDocuments(n, prenom),
        idNotif: idNotificationDocuments(e.id),
        ecranVerrouille,
      });
      const r = await synchroniser(e.id, () => client.notes(e.id), depot);
      if (r.premiere || r.depuisCache) continue;
      const d = r.instantane.donnees;
      const remplacees = await remplacerEnBase(e.id, r.nouvelles, d);
      // Une note simulée est arrivée : notification dédiée (elle prime sur « nouvelle note »).
      const a = annonceRemplacement(remplacees, d, (n) => libelleMatiere(d, n), prenom) ?? annonce(r, d, prenom);
      if (a && (await afficher(idNotification(e.id), a.titre, a.texte, ecranVerrouille))) notifiees++;
    }
  }
  return notifiees;
}

/**
 * Messages reçus : la liste seulement (expéditeur, sujet, date), jamais le contenu, qu'ED marquerait comme lu.
 * Comparée à la liste en cache (celle de l'écran Messages), qu'elle remplace : l'app les montre ensuite sans attendre.
 */
async function verifierMessages(client: ClientED, eleveId: string, prenom: string | undefined, ecranVerrouille: EcranVerrouille): Promise<number> {
  const cle = `messages:${eleveId}`;
  const avant = await lireCache<Message[]>(cle);
  if (avant && Date.now() - Date.parse(avant.maj) < DELAI_MIN_MS) return 0; // l'app vient de les relire
  const apres = await client.messages(eleveId);
  await ecrireCache(cle, apres, new Date().toISOString());
  const a = annonceMessages(nouveauxMessages(avant?.valeur, apres), prenom);
  return a && (await afficher(idNotificationMessages(eleveId), a.titre, a.texte, ecranVerrouille)) ? 1 : 0;
}

/**
 * Liste de l'app (vie scolaire, documents) comparée à son cache, qu'elle remplace ; les nouveaux éléments sont notifiés.
 * Cache frais (l'app vient de la relire) : rien à faire. `fusionner` : ce qu'il faut écrire (undefined : ne rien écrire).
 */
async function verifierListe<T>(o: {
  cle: string;
  lire: () => Promise<T[]>;
  detecter: (avant: T[] | undefined, apres: T[]) => T[];
  fusionner?: (avant: T[] | undefined, nouveaux: T[], apres: T[]) => T[] | undefined;
  annoncer: (nouveaux: T[]) => { titre: string; texte: string } | undefined;
  idNotif: number;
  ecranVerrouille: EcranVerrouille;
}): Promise<number> {
  const avant = await lireCache<T[]>(o.cle);
  if (avant && Date.now() - Date.parse(avant.maj) < DELAI_MIN_MS) return 0;
  const apres = await o.lire();
  const n = o.detecter(avant?.valeur, apres);
  const aEcrire = o.fusionner ? o.fusionner(avant?.valeur, n, apres) : apres;
  if (aEcrire) await ecrireCache(o.cle, aEcrire, new Date().toISOString());
  const a = o.annoncer(n);
  return a && (await afficher(o.idNotif, a.titre, a.texte, o.ecranVerrouille)) ? 1 : 0;
}

TaskManager.defineTask(TACHE, async () => {
  // Demande de test récente (moins de 15 min) : cette vérification annonce son résultat, même sans nouveauté.
  const demande = await lirePreference<string | null>(PREF_TEST_FOND, null).catch(() => null);
  const test = !!demande && Date.now() - Date.parse(demande) < 15 * 60_000;
  if (demande) await ecrirePreference(PREF_TEST_FOND, null).catch(() => undefined);
  let b: Omit<BilanFond, 'date'>;
  // App au premier plan : elle synchronise elle-même. Deux reconnexions simultanées useraient deux fois
  // le même accessToken (usage unique) et déconnecteraient le compte.
  if (AppState.currentState === 'active') b = { resultat: 'premier-plan' };
  else {
    try {
      b = { resultat: 'ok', notifiees: await synchroniserComptes() };
    } catch (e) {
      // Le message d'erreur ne contient ni identifiant ni jeton (ErreurED, ErreurReseau) : il peut être gardé et montré.
      const detail = e instanceof ErreurED && e.detail ? ` (${e.detail})` : '';
      const erreur = e instanceof Error ? `${e.name} : ${e.message}${detail}` : String(e);
      console.warn('[coef] synchro de fond :', erreur);
      b = { resultat: 'echec', erreur };
    }
  }
  const historique = await bilan(test ? { ...b, test } : b);
  // Échecs répétés (ED en panne, accès devenu inutilisable…) : prévenu une fois par série, sinon rien ne se voit.
  if (!test && b.resultat === 'echec' && echecsConsecutifs(historique) === ECHECS_AVANT_ALERTE)
    await afficher(
      ID_NOTIFICATION_ECHECS,
      'Coef n’arrive plus à vérifier tes notes',
      `${ECHECS_AVANT_ALERTE} échecs d’affilée : ${b.erreur ?? 'erreur inconnue'}. Ouvre Coef pour vérifier ta connexion.`,
      'systeme',
    );
  if (test) await afficher(ID_NOTIFICATION_TEST, 'Test de la vérification en arrière-plan', decrireBilan(b), 'systeme');
  return b.resultat === 'echec' ? BackgroundTask.BackgroundTaskResult.Failed : BackgroundTask.BackgroundTaskResult.Success;
});

const ID_NOTIFICATION_TEST = 7;
const ID_NOTIFICATION_RECONNEXION = 8;
const ID_NOTIFICATION_ECHECS = 9;

/**
 * Test du vrai chemin d'arrière-plan (WorkManager, app relancée sans écran) : la vérification part dans
 * `delaiSecondes`, il faut quitter l'app avant (au premier plan, Android la repousse). Faux hors Android.
 */
export async function testerSynchroFond(delaiSecondes = 20): Promise<boolean> {
  await ecrirePreference(PREF_TEST_FOND, new Date().toISOString());
  return lancerTestFond(delaiSecondes);
}

export async function activerSynchroAuto(): Promise<void> {
  if ((await BackgroundTask.getStatusAsync()) !== BackgroundTask.BackgroundTaskStatus.Available) return;
  await BackgroundTask.registerTaskAsync(TACHE, { minimumInterval: INTERVALLE });
}

export async function desactiverSynchroAuto(): Promise<void> {
  if (await TaskManager.isTaskRegisteredAsync(TACHE)) await BackgroundTask.unregisterTaskAsync(TACHE);
}
