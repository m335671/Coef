// Bandeau d'information en haut de l'écran (ex. : reconnexion automatique faite en arrière-plan).
// Part seul après 7 s, au défilement, ou glissé vers le haut ; tenu du doigt, il reste et suit le doigt.
import { useEffect, useRef } from 'react';
import { View } from 'react-native';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useReducedMotion, useSharedValue, withSpring, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { DUREE_BANDEAU, useBandeau } from '@/features/annonces';
import { Texte } from '@/ui/composants';
import { espace, rayon, useCouleurs } from '@/ui/theme';

export function Bandeau() {
  const { message, id } = useBandeau();
  return message ? <Carte key={id} message={message} /> : null;
}

function Carte({ message }: { message: string }) {
  const c = useCouleurs();
  const haut = useSafeAreaInsets().top;
  const reduit = useReducedMotion();
  const sortie = useBandeau((s) => s.sortie);
  const ty = useSharedValue(-160);
  const tx = useSharedValue(0);
  const minuteur = useRef<ReturnType<typeof setTimeout>>(undefined);
  const part = useRef(false);

  const fermer = () => useBandeau.setState({ message: undefined, sortie: false });
  const partir = () => {
    clearTimeout(minuteur.current);
    ty.set(reduit ? -160 : withTiming(-160, { duration: 220 }));
    setTimeout(fermer, reduit ? 0 : 230);
  };
  const relancer = () => {
    clearTimeout(minuteur.current);
    minuteur.current = setTimeout(partir, DUREE_BANDEAU);
  };

  useEffect(() => {
    ty.set(reduit ? 0 : withSpring(0, { damping: 18, stiffness: 180 }));
    relancer();
    return () => clearTimeout(minuteur.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- une fois, à l'arrivée
  }, []);
  useEffect(() => {
    if (sortie) partir();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- seulement quand la sortie est demandée
  }, [sortie]);

  // Tenu : le minuteur s'arrête et le bandeau suit le doigt (freiné vers le bas). Lâché vers le haut : il part.
  const geste = usePanGesture({
    runOnJS: true,
    onBegin: () => clearTimeout(minuteur.current),
    onUpdate: (e) => {
      ty.set(e.translationY < 0 ? e.translationY : e.translationY * 0.25);
      tx.set(e.translationX * 0.4);
    },
    onDeactivate: (e) => {
      if (e.translationY < -30 || e.velocityY < -500) part.current = true;
    },
    // Toujours appelé, même tenu sans bouger (pas d'activation) : il repart ou reprend son minuteur.
    onFinalize: () => {
      tx.set(withSpring(0, { damping: 18, stiffness: 200 }));
      if (part.current) return partir();
      ty.set(withSpring(0, { damping: 18, stiffness: 200 }));
      relancer();
    },
  });
  const style = useAnimatedStyle(() => ({ transform: [{ translateY: ty.value }, { translateX: tx.value }] }));

  return (
    <View pointerEvents="box-none" style={{ position: 'absolute', top: 0, left: 0, right: 0, paddingTop: haut + espace.s, paddingHorizontal: espace.l }}>
      <GestureDetector gesture={geste}>
        <Animated.View
          accessibilityRole="alert"
          accessibilityLiveRegion="polite"
          style={[
            {
              flexDirection: 'row',
              alignItems: 'center',
              gap: espace.m,
              alignSelf: 'center',
              maxWidth: 480,
              paddingVertical: espace.m,
              paddingHorizontal: espace.l,
              borderRadius: rayon.carte,
              backgroundColor: c.surface,
              borderWidth: 1,
              borderColor: c.teinte50,
              shadowColor: c.ombre,
              shadowOpacity: 1,
              shadowRadius: 18,
              shadowOffset: { width: 0, height: 6 },
              elevation: 8,
            },
            style,
          ]}>
          <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: c.accent }} />
          <Texte variante="liste" moyen style={{ flexShrink: 1 }}>
            {message}
          </Texte>
        </Animated.View>
      </GestureDetector>
    </View>
  );
}
