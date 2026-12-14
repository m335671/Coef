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
const PREF_DELAI = 'securite.verrou.delai';
/** Absence au-delà de laquelle l'app se reverrouille, réglable ; 30 s par défaut (ouvrir un fichier ailleurs ne la verrouille pas). */
export const DELAI_VERROU_MS = 30_000;
export const DELAIS_VERROU: { ms: number; titre: string }[] = [
  { ms: 0, titre: 'Immédiatement' },
  { ms: 30_000, titre: 'Après 30 secondes' },
  { ms: 60_000, titre: 'Après 1 minute' },
  { ms: 5 * 60_000, titre: 'Après 5 minutes' },
  { ms: 15 * 60_000, titre: 'Après 15 minutes' },
];

export const useVerrou = create<{ charge: boolean; actif: boolean; verrouille: boolean; delai: number }>(() => ({
  charge: false,
  actif: false,
  verrouille: false,
  delai: DELAI_VERROU_MS,
}));

export async function chargerVerrou(): Promise<void> {
  const actif = MODE_DEMO ? false : await lirePreference(PREF_VERROU, false).catch(() => false);
  const delai = MODE_DEMO ? DELAI_VERROU_MS : await lirePreference(PREF_DELAI, DELAI_VERROU_MS).catch(() => DELAI_VERROU_MS);
  useVerrou.setState({ charge: true, actif, verrouille: actif, delai });
}

export async function changerDelaiVerrou(delai: number): Promise<void> {
  useVerrou.setState({ delai });
  await ecrirePreference(PREF_DELAI, delai);
}

export function verrouillerSiAbsent(absenceMs: number): void {
  const { actif, delai } = useVerrou.getState();
  if (actif && absenceMs >= delai) useVerrou.setState({ verrouille: true });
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
