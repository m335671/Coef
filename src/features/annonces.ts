// Annonces en bandeau (état et déclencheurs) ; l'affichage est dans features/bandeau.
import { AppState } from 'react-native';
import { create } from 'zustand';

import { ecrirePreference, lirePreference } from '@/storage/base';

/** Compteur affiché dans le menu développeur. */
export const PREF_NB_RECONNEXIONS_MDP = 'dev.reconnexionsMotDePasse';
export const DUREE_BANDEAU = 7_000;
/** Date de la dernière reconnexion par mot de passe pas encore annoncée (base chiffrée, aucune donnée sensible). */
export const PREF_RECONNEXION_A_ANNONCER = 'compte.reconnexionAAnnoncer';

export const useBandeau = create<{ message?: string; id: number; sortie: boolean }>(() => ({ id: 0, sortie: false }));
export const afficherBandeau = (message: string) => useBandeau.setState((s) => ({ message, id: s.id + 1, sortie: false }));
/** Fait partir le bandeau (défilement de l'écran). */
export const quitterBandeau = () => useBandeau.getState().message && useBandeau.setState({ sortie: true });

/** Après une reconnexion par mot de passe (features/compte/acces) : annoncée tout de suite si l'app est ouverte, sinon au retour. */
export async function signalerReconnexion(): Promise<void> {
  await ecrirePreference(PREF_RECONNEXION_A_ANNONCER, new Date().toISOString());
  await ecrirePreference(PREF_NB_RECONNEXIONS_MDP, (await lirePreference<number>(PREF_NB_RECONNEXIONS_MDP, 0)) + 1);
  if (AppState.currentState === 'active') await annoncerReconnexion();
}

/** Au lancement et au retour dans l'app : annonce une fois une reconnexion automatique faite entre-temps. */
export async function annoncerReconnexion(): Promise<void> {
  if (!(await lirePreference<string | null>(PREF_RECONNEXION_A_ANNONCER, null))) return;
  await ecrirePreference(PREF_RECONNEXION_A_ANNONCER, null);
  afficherBandeau('App reconnectée automatiquement en arrière-plan');
}

