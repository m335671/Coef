import { Geist_400Regular } from '@expo-google-fonts/geist/400Regular';
import { Geist_500Medium } from '@expo-google-fonts/geist/500Medium';
import { Geist_600SemiBold } from '@expo-google-fonts/geist/600SemiBold';
import { Geist_700Bold } from '@expo-google-fonts/geist/700Bold';
import { useFonts } from 'expo-font';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useRef } from 'react';
import { AppState, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';

import { chargerApparence, lireCouleurSysteme } from '@/features/apparence';
import { annoncerReconnexion, quitterBandeau } from '@/features/annonces';
import { Bandeau } from '@/features/bandeau';
import { useSimulation } from '@/features/notes/simulation';
import { useNotes } from '@/features/notes/store';
import { chargerVerrou, EcranVerrou, useVerrou, verrouillerSiAbsent } from '@/features/verrou';
import { useCouleurs } from '@/ui/theme';

import { effacer } from '../modules/notifications-locales';


export default function RootLayout() {
  const c = useCouleurs();
  // Polices embarquées dans l'app (fichiers locaux, aucune requête réseau). Quatre graisses seulement.
  const [pret] = useFonts({ Geist_400Regular, Geist_500Medium, Geist_600SemiBold, Geist_700Bold });
  const { charge, verrouille } = useVerrou();
  const parti = useRef<number | undefined>(undefined);
  const toucherY = useRef(0);

  // Ouvrir l'app, même sans toucher la notification, vaut lecture : on retire les notifications de notes.
  useEffect(() => {
    void effacer();
    void chargerApparence();
    void chargerVerrou();
    void annoncerReconnexion().catch(() => undefined);
    const abonnement = AppState.addEventListener('change', (e) => {
      if (e === 'background') parti.current = Date.now();
      if (e !== 'active') return;
      if (parti.current !== undefined) verrouillerSiAbsent(Date.now() - parti.current);
      parti.current = undefined;
      void effacer();
      void annoncerReconnexion().catch(() => undefined); // reconnexion faite par la vérification de fond
      lireCouleurSysteme(); // le fond d'écran a pu changer
      void useSimulation.getState().rattraper(); // notes simulées remplacées pendant la synchro d'arrière-plan
      // Retour dans l'app, notification touchée comprise : relit la base, où la synchro de fond a pu écrire une note
      // que l'écran n'a pas encore, puis interroge ED si la dernière synchro date de plus de 5 min (anti-rafale).
      const notes = useNotes.getState();
      for (const eleveId of Object.keys(notes.eleves)) void notes.charger(eleveId);
    });
    return () => abonnement.remove();
  }, []);

  if (!pret || !charge) return <View style={{ flex: 1, backgroundColor: c.fond }} />;
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <StatusBar style="auto" />
      {/* Défilement (le doigt bouge de plus de 12 px) : le bandeau d'information s'en va. */}
      <View
        style={{ flex: 1 }}
        onTouchStart={(e) => (toucherY.current = e.nativeEvent.pageY)}
        onTouchMove={(e) => Math.abs(e.nativeEvent.pageY - toucherY.current) > 12 && quitterBandeau()}>
        <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: c.fond }, animation: 'default' }}>
          <Stack.Screen name="simulateur" options={{ presentation: 'modal' }} />
          <Stack.Screen name="note/[id]" options={{ presentation: 'modal' }} />
          <Stack.Screen name="devoir/[id]" options={{ presentation: 'modal' }} />
        </Stack>
      </View>
      <Bandeau />
      {verrouille ? <EcranVerrou /> : null}
    </GestureHandlerRootView>
  );
}
