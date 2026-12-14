// Détail d'un devoir. Sa question : « Qu'est-ce que je dois faire exactement, et qu'a-t-on vu en classe ? »
import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { StyleSheet } from 'react-native';

import type { Devoir } from '@/domain/types';
import { LigneFichier } from '@/features/vie/LigneFichier';
import { marquerDevoirs, useDonnee } from '@/features/vie/store';
import { Coche, Ecran, EnTete, Entree, Panneau, Pastille, Section, Texte } from '@/ui/composants';
import { jour, jourLong } from '@/ui/format';
import { espace, useCouleurs } from '@/ui/theme';

export default function DetailDevoir() {
  const c = useCouleurs();
  const { id, eleve } = useLocalSearchParams<{ id: string; eleve: string }>();
  const d = useDonnee<Devoir[]>(`devoirs:${eleve}`)?.valeur?.find((x) => x.id === id);
  const [erreur, setErreur] = useState(false);
  // Un cache d'avant la v0.4.11 ne gardait que les noms : ils attendent la prochaine actualisation.
  const pieces = d?.pieces?.filter((p) => typeof p === 'object');

  if (!d) {
    return (
      <Ecran>
        <EnTete titre="Devoir" retour />
        <Texte>Ce devoir n’existe plus dans le cahier de textes.</Texte>
      </Ecran>
    );
  }

  return (
    <Ecran>
      <EnTete titre={d.matiere} retour />
      <Entree rang={1} style={styles.pastilles}>
        <Pastille texte={`Pour ${jourLong(d.pour)}`} />
        {d.interrogation ? <Pastille texte="Interrogation" fond={c.surface} encre={c.negatif} /> : null}
      </Entree>
      <Entree rang={1}>
        <Coche
          libelle={d.effectue ? 'Fait' : 'Marquer comme fait'}
          coche={d.effectue}
          onChange={(v) => {
            setErreur(false);
            marquerDevoirs(eleve, [d.id], v).catch(() => setErreur(true));
          }}
        />
        {erreur ? (
          <Texte variante="petit" style={{ color: c.negatif }}>
            ED n’a pas accepté la coche : le devoir est remis comme avant.
          </Texte>
        ) : null}
      </Entree>
      <Section titre="À faire" rang={2}>
        <Panneau teinte style={{ paddingVertical: espace.l }}>
          <Texte selectable variante="liste" attenue={!d.contenu}>
            {d.contenu ?? 'Consigne pas encore chargée : ED ne la donne que pour les prochains jours. Elle apparaîtra à l’approche de la date.'}
          </Texte>
        </Panneau>
      </Section>
      {d.seance ? (
        <Section titre="Vu en classe" rang={3}>
          <Panneau style={{ paddingVertical: espace.l }}>
            <Texte selectable variante="liste">
              {d.seance}
            </Texte>
          </Panneau>
        </Section>
      ) : null}
      {pieces?.length ? (
        <Section titre={pieces.length > 1 ? 'Pièces jointes' : 'Pièce jointe'} aide="Téléchargée chez EcoleDirecte, ouverte sur le téléphone." rang={4}>
          <Panneau>
            {pieces.map((f, i) => (
              <LigneFichier key={f.id} f={f} dernier={i === pieces.length - 1} />
            ))}
          </Panneau>
        </Section>
      ) : null}
      <Entree rang={5}>
        <Texte variante="petit" attenue>
          {[d.prof, d.donneLe ? `donné le ${jour(d.donneLe)}` : undefined].filter(Boolean).join(' · ')}
        </Texte>
      </Entree>
    </Ecran>
  );
}

const styles = StyleSheet.create({
  pastilles: { flexDirection: 'row', flexWrap: 'wrap', gap: espace.s },
});
