// Connexion EcoleDirecte et question de sécurité (double authentification).
import { router } from 'expo-router';
import { useState } from 'react';
import { Switch, View } from 'react-native';

import { CAPTURE } from '@/api/ecoledirecte/capture';
import { type CleAppareil, connexion, repondreQCM } from '@/api/ecoledirecte/client';
import { ErreurED } from '@/api/ecoledirecte/erreurs';
import { exporterCaptures, messageErreur } from '@/features/compte/essai';
import { useCompte } from '@/features/compte/store';
import { diagnosticBase } from '@/storage/base';
import { lireCleAppareil, renouvelerUuidAppareil, sauverCleAppareil, uuidAppareil } from '@/storage/secrets';
import { Bouton, Champ, Ecran, EnTete, Ligne, Panneau, Section, Texte } from '@/ui/composants';
import { espace, useCouleurs } from '@/ui/theme';

import { effacerCookies } from '../modules/notifications-locales';

type QCM = { jeton2fa: string; question: string; propositions: string[] };

export default function Connexion() {
  const c = useCouleurs();
  const ouvrir = useCompte((s) => s.ouvrir);
  const [identifiant, setIdentifiant] = useState('');
  const [motDePasse, setMotDePasse] = useState('');
  const [resterConnecte, setResterConnecte] = useState(true);
  const [qcm, setQcm] = useState<QCM>();
  const [occupe, setOccupe] = useState(false);
  const [erreur, setErreur] = useState('');

  async function lancer(action: () => Promise<void>) {
    setOccupe(true);
    setErreur('');
    try {
      await action();
    } catch (e) {
      setErreur(messageErreur(e, 'connexion'));
    } finally {
      setOccupe(false);
    }
  }

  const seConnecter = (appareil?: CleAppareil) =>
    lancer(async () => {
      const id = identifiant.trim();
      // Clé d'appareil d'une connexion précédente : ED ne repose pas la question de sécurité (relue après un nouvel uuid).
      const essayer = async () => connexion({ identifiant: id, motDePasse, uuid: await uuidAppareil(), appareil: appareil ?? (await lireCleAppareil(id)) });
      // Connexion par mot de passe : session vierge (les cookies d'une session fermée la faisaient échouer).
      if (!appareil) effacerCookies();
      let r;
      try {
        r = await essayer();
      } catch (e) {
        // Erreur inattendue d'ED : un second essai comme après « Vider le stockage » (nouvel identifiant d'appareil,
        // question de sécurité reposée). Les erreurs connues (identifiants, réseau, version) ne sont pas retentées.
        // Une panne (« HTTP 503 ») n'est pas un état d'appareil à repartir de zéro : seul un code d'ED l'est.
        if (appareil || !(e instanceof ErreurED && e.type === 'serveur' && e.detail?.startsWith('code'))) throw e;
        await renouvelerUuidAppareil();
        effacerCookies();
        r = await essayer();
      }
      if (r.etape === 'qcm') return setQcm(r);
      if (r.session.acces.appareil) await sauverCleAppareil(id, r.session.acces.appareil);
      setMotDePasse(''); // effacé de l'écran ; gardé chiffré seulement avec « rester connecté »
      await ouvrir(r.session, resterConnecte, motDePasse);
      router.replace('/');
    });

  const repondre = (choix: string) =>
    lancer(async () => {
      const appareil = await repondreQCM(qcm!.jeton2fa, choix);
      setQcm(undefined);
      await seConnecter(appareil);
    });

  const message = erreur ? (
    <Texte accessibilityLiveRegion="polite" style={{ color: c.negatif }}>
      {erreur}
    </Texte>
  ) : null;

  if (qcm) {
    return (
      <Ecran>
        <EnTete titre="Question de sécurité" />
        <Texte>{qcm.question}</Texte>
        <Texte variante="liste" attenue>
          EcoleDirecte la pose une fois par appareil. Coef garde ensuite la clé de cet appareil.
        </Texte>
        {message}
        <Panneau>
          {qcm.propositions.map((p, i) => (
            <Ligne key={p} dernier={i === qcm.propositions.length - 1} onPress={occupe ? undefined : () => repondre(p)}>
              <Texte variante="liste">{p}</Texte>
            </Ligne>
          ))}
        </Panneau>
      </Ecran>
    );
  }

  return (
    <Ecran>
      <EnTete titre="Connexion" />
      <Texte variante="liste" attenue>
        Avec vos identifiants EcoleDirecte.
      </Texte>
      <View style={{ gap: espace.l }}>
        <Champ
          libelle="Identifiant"
          autoCapitalize="none"
          autoCorrect={false}
          autoComplete="username"
          textContentType="username"
          value={identifiant}
          onChangeText={setIdentifiant}
        />
        <Champ
          libelle="Mot de passe"
          secureTextEntry
          autoComplete="current-password"
          textContentType="password"
          value={motDePasse}
          onChangeText={setMotDePasse}
          onSubmitEditing={() => identifiant && motDePasse && seConnecter()}
        />
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: espace.m }}>
          <View style={{ flex: 1 }}>
            <Texte variante="liste" moyen>
              Rester connecté
            </Texte>
            <Texte variante="petit" attenue>
              Reconnexion automatique : garde le mot de passe sur ce téléphone, chiffré en AES-256 par le coffre sécurisé du système (Keystore, Trousseau), pour
              se reconnecter seul si EcoleDirecte ferme la session. Jamais affiché, ni envoyé ailleurs qu’à EcoleDirecte. Nécessaire aux
              notifications.
            </Texte>
          </View>
          <Switch value={resterConnecte} onValueChange={setResterConnecte} accessibilityLabel="Rester connecté" />
        </View>
        {message}
        <Bouton titre={occupe ? 'Connexion…' : 'Se connecter'} desactive={occupe || !identifiant || !motDePasse} onPress={() => seConnecter()} />
      </View>
      <Texte variante="petit" attenue>
        Les identifiants ne sont envoyés qu’à EcoleDirecte. Coef n’a aucun serveur : les notes restent sur ce téléphone, chiffrées. Client non officiel, non affilié à
        EcoleDirecte.
      </Texte>
      {CAPTURE ? (
        <Section titre="Essai">
          <Bouton variante="secondaire" titre="Exporter les captures (fichier)" onPress={() => exporterCaptures()} />
          <Bouton
            variante="secondaire"
            titre="Essai : base chiffrée"
            onPress={() => diagnosticBase().then(setErreur, (e: unknown) => setErreur(messageErreur(e, 'base')))}
          />
        </Section>
      ) : null}
    </Ecran>
  );
}
