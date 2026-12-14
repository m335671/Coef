// Verrouillage de l'app par le code ou la biométrie du téléphone (expo-local-authentication) : à l'ouverture, et au
// retour après une absence. Rien n'est stocké hors de la préférence : le téléphone vérifie, Coef ne voit rien.
import * as LocalAuthentication from 'expo-local-authentication';
import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import { create } from 'zustand';

import { MODE_DEMO } from '@/demo';
import { ecrirePreference, lirePreference } from '@/storage/base';
import { Bouton, Texte } from '@/ui/composants';
import { espace, useCouleurs } from '@/ui/theme';

const PREF_VERROU = 'securite.verrou';
/** Absence au-delà de laquelle l'app se reverrouille (un fichier ouvert dans une autre app ne la verrouille pas). */
export const DELAI_VERROU_MS = 30_000;

export const useVerrou = create<{ charge: boolean; actif: boolean; verrouille: boolean }>(() => ({ charge: false, actif: false, verrouille: false }));

export async function chargerVerrou(): Promise<void> {
  const actif = MODE_DEMO ? false : await lirePreference(PREF_VERROU, false).catch(() => false);
  useVerrou.setState({ charge: true, actif, verrouille: actif });
}

export function verrouillerSiAbsent(absenceMs: number): void {
  if (useVerrou.getState().actif && absenceMs >= DELAI_VERROU_MS) useVerrou.setState({ verrouille: true });
}

const identifier = (promptMessage: string) => LocalAuthentication.authenticateAsync({ promptMessage, cancelLabel: 'Annuler' }).then((r) => r.success);

async function deverrouiller(): Promise<void> {
  if (await identifier('Déverrouiller Coef')) useVerrou.setState({ verrouille: false });
}

/** Active ou désactive le verrouillage ; rend un message si ce n'est pas possible. Les deux demandent l'identification. */
export async function changerVerrou(actif: boolean): Promise<string | undefined> {
  if (actif && (await LocalAuthentication.getEnrolledLevelAsync()) === LocalAuthentication.SecurityLevel.NONE)
    return 'Aucun code ni biométrie n’est configuré sur ce téléphone.';
  if (!(await identifier(actif ? 'Activer le verrouillage de Coef' : 'Désactiver le verrouillage de Coef'))) return 'Identification annulée : rien n’a changé.';
  await ecrirePreference(PREF_VERROU, actif);
  useVerrou.setState({ actif, verrouille: false });
  return undefined;
}

/** Recouvre toute l'app tant qu'elle est verrouillée ; demande l'identification dès qu'il apparaît. */
export function EcranVerrou() {
  const c = useCouleurs();
  useEffect(() => void deverrouiller(), []);
  return (
    <View style={[StyleSheet.absoluteFill, styles.ecran, { backgroundColor: c.fond }]} accessibilityViewIsModal>
      <Texte variante="section" role="heading">
        Coef est verrouillé
      </Texte>
      <Texte variante="liste" attenue style={{ textAlign: 'center' }}>
        Code ou biométrie du téléphone requis.
      </Texte>
      <Bouton titre="Déverrouiller" onPress={() => void deverrouiller()} />
    </View>
  );
}

const styles = StyleSheet.create({
  ecran: { alignItems: 'center', justifyContent: 'center', gap: espace.m, padding: espace.xl },
});
