// Menu développeur, ouvert par 20 appuis sur le numéro de version (Réglages). Caché mais pas secret : rien ici ne
// montre d'identifiant, de jeton, de mot de passe ni de note ; seulement des compteurs, des dates et des essais d'animation.
import Constants from 'expo-constants';
import { useCallback, useEffect, useState } from 'react';
import { Platform, View } from 'react-native';

import { lireJournal } from '@/api/ecoledirecte/journal';
import { MODE_DEMO } from '@/demo';
import { afficherBandeau, PREF_NB_RECONNEXIONS_MDP } from '@/features/annonces';
import { reconnecter } from '@/features/compte/acces';
import { messageErreur } from '@/features/compte/essai';
import { useCompte } from '@/features/compte/store';
import { depot, diagnosticBase, ecrirePreference, lirePreference } from '@/storage/base';
import { type BilanFond, echecsConsecutifs } from '@/sync/historique';
import { PREF_HISTORIQUE_FOND } from '@/sync/tache';
import { Bouton, Ecran, EnTete, Ligne, Panneau, Section, Texte } from '@/ui/composants';
import { espace } from '@/ui/theme';

import { afficher } from '../modules/notifications-locales';

function Valeur({ libelle, valeur, dernier }: { libelle: string; valeur: string; dernier?: boolean }) {
  return (
    <Ligne dernier={dernier}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: espace.m }}>
        <Texte variante="liste">{libelle}</Texte>
        <Texte variante="liste" attenue style={{ flexShrink: 1, textAlign: 'right' }}>
          {valeur}
        </Texte>
      </View>
    </Ligne>
  );
}

async function lireStats(eleveIds: string[]) {
  if (MODE_DEMO) return undefined;
  let notes = 0;
  for (const id of eleveIds) notes += (await depot.lire(id))?.donnees.notes.length ?? 0;
  return {
    reconnexions: await lirePreference<number>(PREF_NB_RECONNEXIONS_MDP, 0),
    historique: await lirePreference<BilanFond[]>(PREF_HISTORIQUE_FOND, []),
    notes,
    base: await diagnosticBase().catch(() => 'illisible'),
  };
}

export default function Developpeur() {
  const { profils, idCompte } = useCompte();
  const eleves = profils.flatMap((p) => p.eleves);
  const [stats, setStats] = useState<{ reconnexions: number; historique: BilanFond[]; notes: number; base: string }>();
  const [info, setInfo] = useState('');
  const [journal, setJournal] = useState<readonly string[]>([]);

  const relire = useCallback(
    () =>
      lireStats(eleves.map((e) => e.id)).then((r) => {
        setStats(r);
        setJournal(lireJournal());
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- relu à l'ouverture et à la demande
    [eleves.length],
  );
  useEffect(() => {
    void relire();
  }, [relire]);

  const essai = (nom: string, action: () => Promise<unknown>) => async () => {
    setInfo(`${nom}…`);
    const debut = Date.now();
    try {
      await action();
      setInfo(`${nom} : ok (${Date.now() - debut} ms)`);
    } catch (e) {
      setInfo(`${nom} : ${messageErreur(e, 'developpeur')}`);
    }
    void relire();
  };

  const h = stats?.historique ?? [];
  const reussies = h.filter((b) => !b.erreur).length;

  return (
    <Ecran>
      <EnTete titre="Développeur" retour />
      <Texte variante="petit" attenue>
        Réglages d’essai. Aucune donnée personnelle ni secret n’est affiché ici.
      </Texte>

      <Section titre="Animations">
        <Bouton variante="secondaire" titre="Bandeau de reconnexion" onPress={() => afficherBandeau('App reconnectée automatiquement en arrière-plan')} />
        <Bouton
          variante="secondaire"
          titre="Bandeau, texte long"
          onPress={() => afficherBandeau('Un texte bien plus long pour voir comment le bandeau passe à la ligne sur deux ou trois lignes, sans déborder.')}
        />
      </Section>

      <Section titre="Essais">
        <Bouton variante="secondaire" titre="Notification de test" onPress={essai('Notification', () => afficher(99, 'Coef', 'Notification de test.', 'systeme'))} />
        {idCompte && !MODE_DEMO ? (
          <Bouton variante="secondaire" titre="Forcer une reconnexion silencieuse" onPress={essai('Reconnexion', () => reconnecter(idCompte))} />
        ) : null}
        {info ? <Texte variante="liste">{info}</Texte> : null}
      </Section>

      <Section titre="Statistiques">
        <Panneau>
          <Valeur libelle="Version" valeur={`${Constants.expoConfig?.version ?? '?'} · ${Platform.OS} ${Platform.Version}`} />
          <Valeur libelle="Mode démo" valeur={MODE_DEMO ? 'oui' : 'non'} />
          <Valeur libelle="Élèves" valeur={String(eleves.length)} />
          <Valeur libelle="Notes en cache" valeur={stats ? String(stats.notes) : MODE_DEMO ? '—' : '…'} />
          <Valeur libelle="Base" valeur={stats?.base ?? (MODE_DEMO ? '—' : '…')} />
          <Valeur libelle="Reconnexions par mot de passe" valeur={stats ? String(stats.reconnexions) : MODE_DEMO ? '—' : '…'} />
          <Valeur libelle="Vérifications de fond" valeur={`${reussies} réussies / ${h.length}`} />
          <Valeur libelle="Échecs d’affilée" valeur={String(echecsConsecutifs(h))} dernier />
        </Panneau>
        <Bouton
          variante="secondaire"
          titre="Remettre le compteur de reconnexions à zéro"
          onPress={essai('Remise à zéro', () => ecrirePreference(PREF_NB_RECONNEXIONS_MDP, 0))}
        />
      </Section>

      <Section titre="Journal des requêtes" aide="Depuis le lancement de l’app : chemins (numéros masqués), statut et durée. Ni corps, ni jeton.">
        {journal.length ? (
          <Panneau>
            {[...journal].reverse().map((l, i) => (
              <Ligne key={`${i}${l}`} dernier={i === journal.length - 1}>
                <Texte variante="petit">{l}</Texte>
              </Ligne>
            ))}
          </Panneau>
        ) : (
          <Texte variante="liste" attenue>
            Aucune requête pour l’instant.
          </Texte>
        )}
        <Bouton variante="secondaire" titre="Relire" onPress={() => void relire()} />
      </Section>
    </Ecran>
  );
}
