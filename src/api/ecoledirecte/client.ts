// Client EcoleDirecte, parcours « application mobile » (voir docs/API-ED.md pour chaque hypothèse).
import type { z } from 'zod';

import type { Cours, Devoir, DocumentEleve, DonneesNotes, EvenementVieScolaire, Fichier, Message } from '@/domain/types';

import { ErreurReseau, FAUX_ED, requete } from '../http';
import { decoderBase64, encoderBase64 } from './base64';
import { CAPTURE, capturer } from './capture';
import { ErreurED } from './erreurs';
import { masquer, noter } from './journal';
import { anneeScolaire, versCours, versDevoirs, versDocuments, versDonneesNotes, versMessage, versMessages, versVieScolaire } from './mapping';
import {
  cahierDuJour,
  cleAppareil,
  type CompteED,
  devoirsAFaire,
  documentsED,
  donneesConnexion,
  donneesNotes,
  emploiDuTemps,
  enveloppe,
  messageED,
  messagesRecus,
  questionQCM,
  vieScolaire,
} from './schemas';

export const API = FAUX_ED ?? 'https://api.ecoledirecte.com/v3';
/** Paramètre v= : hypothèse, à corriger ici si ED renvoie le code 517. */
export const VERSION_API = '8.0.0';
// Même User-Agent que blocksdirecte (Papillon, en production) : un User-Agent à nous serait peut-être refusé.
const USER_AGENT = `Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 EDMOBILE v${VERSION_API}`;

const CODE = { OK: 200, VIDE: 210, QCM: 250, IDENTIFIANTS: 505, VERSION: 517, JETON_INVALIDE: 520, JETON_EXPIRE: 525 };

export type CleAppareil = z.infer<typeof cleAppareil>;

/** De quoi se reconnecter sans mot de passe. À ranger dans SecureStore uniquement. */
export type Acces = {
  identifiant: string;
  uuid: string;
  typeCompte: string;
  accessToken: string;
  appareil?: CleAppareil;
};

export type Session = { token: string; comptes: CompteED[]; acces: Acces };

export type ResultatConnexion = { etape: 'connecte'; session: Session } | { etape: 'qcm'; jeton2fa: string; question: string; propositions: string[] };

type Reponse = { code: number; token?: string; data: unknown; entetes: Headers };

// Hypothèse (essai réel du 16/11/2026, 505 sans lui) : ED exige le jeton GTK avant login, même en parcours mobile.
// Les cookies posés avec lui sont gardés et renvoyés par le client HTTP natif.
let enteteGTK: Record<string, string> = {};

async function preparerGTK(): Promise<void> {
  const debut = Date.now();
  try {
    const rep = await requete(`${API}/login.awp?gtk=1&v=${VERSION_API}`, { method: 'GET', headers: { 'User-Agent': USER_AGENT } });
    const gtk = /GTK=([^;,\s]+)/.exec(rep.headers.get('set-cookie') ?? '')?.[1];
    enteteGTK = gtk ? { 'X-Gtk': gtk } : {};
    noter('/login.awp?gtk=1', `HTTP ${rep.status}${gtk ? '' : ', sans GTK'}`, debut);
    if (CAPTURE) capturer('/login.awp?gtk=1', rep.status, rep.headers, { gtkRecu: Boolean(gtk) });
  } catch {
    noter('/login.awp?gtk=1', 'réseau', debut);
    enteteGTK = {}; // on tente quand même la connexion
  }
}

async function appel(chemin: string, verbe: string | undefined, data: object, entetes: Record<string, string>): Promise<Reponse> {
  const url = `${API}${chemin}${chemin.includes('?') ? '&' : '?'}${verbe ? `verbe=${verbe}&` : ''}v=${VERSION_API}`;
  let rep: Response;
  const debut = Date.now();
  try {
    rep = await requete(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': USER_AGENT, ...enteteGTK, ...entetes },
      body: `data=${encodeURIComponent(JSON.stringify(data))}`,
    });
  } catch (e) {
    noter(chemin, 'réseau', debut);
    if (e instanceof ErreurReseau) throw new ErreurED('reseau');
    throw e;
  }
  if (rep.status !== 200) noter(chemin, `HTTP ${rep.status}`, debut);
  if (rep.status >= 500) throw new ErreurED('serveur', `${masquer(chemin)} : HTTP ${rep.status}`);
  // Page HTML « Request forbidden by administrative rules » : refus du pare-feu, pas un changement d'API.
  if (rep.status === 403 || rep.status === 429) throw new ErreurED('bloque', `${chemin} : HTTP ${rep.status}`);
  let json: unknown;
  try {
    json = await rep.json();
  } catch {
    throw new ErreurED('reponse-inattendue', `${chemin} : pas du JSON (HTTP ${rep.status})`);
  }
  if (CAPTURE) capturer(chemin, rep.status, rep.headers, json);
  const env = valider(enveloppe, json, chemin);
  if (rep.status === 200) noter(chemin, `code ${env.code}`, debut);
  // Le jeton est renouvelé à chaque réponse : en-tête x-token, sinon champ token du corps.
  const token = rep.headers.get('x-token') || env.token || undefined;
  return { code: env.code, token, data: env.data, entetes: rep.headers };
}

function valider<T>(schema: z.ZodType<T>, valeur: unknown, ou: string): T {
  const r = schema.safeParse(valeur);
  if (!r.success) {
    // Seuls les chemins des champs fautifs sont gardés, jamais les valeurs.
    const champs = r.error.issues.map((i) => i.path.join('.') || '(racine)').join(', ');
    throw new ErreurED('reponse-inattendue', `${ou} : ${champs}`);
  }
  return r.data;
}

function verifierCode(code: number): void {
  if (code === CODE.OK || code === CODE.VIDE) return;
  if (code === CODE.IDENTIFIANTS) throw new ErreurED('identifiants');
  if (code === CODE.VERSION) throw new ErreurED('version-api');
  if (code === CODE.JETON_INVALIDE || code === CODE.JETON_EXPIRE) throw new ErreurED('session-expiree', `code ${code}`);
  throw new ErreurED('serveur', `code ${code}`);
}

function ouvrirSession(r: Reponse, acces: Omit<Acces, 'accessToken' | 'typeCompte'>): Session {
  const { accounts } = valider(donneesConnexion, r.data, 'login');
  const principal = accounts.find((c) => c.main) ?? accounts[0]!;
  if (!r.token || !principal.accessToken) throw new ErreurED('reponse-inattendue', 'login : jeton absent');
  return {
    token: r.token,
    comptes: accounts,
    acces: { ...acces, typeCompte: principal.typeCompte, accessToken: principal.accessToken },
  };
}

/**
 * Connexion par mot de passe. Le mot de passe n'est ni stocké ni journalisé ici :
 * la reconnexion se fait ensuite avec l'accessToken (Acces).
 */
export async function connexion(p: { identifiant: string; motDePasse: string; uuid: string; appareil?: CleAppareil }): Promise<ResultatConnexion> {
  await preparerGTK();
  const r = await appel(
    '/login.awp',
    undefined,
    {
      identifiant: p.identifiant,
      motdepasse: p.motDePasse,
      isReLogin: false,
      sesouvenirdemoi: true,
      uuid: p.uuid,
      cn: p.appareil?.cn,
      cv: p.appareil?.cv,
      fa: p.appareil ? [p.appareil] : undefined,
    },
    {},
  );

  if (r.code === CODE.QCM) {
    const jeton2fa = r.entetes.get('2fa-token') ?? r.token;
    if (!jeton2fa) throw new ErreurED('reponse-inattendue', 'login : jeton 2FA absent');
    const q = await appel('/connexion/doubleauth.awp', 'get', {}, { '2fa-token': jeton2fa });
    verifierCode(q.code);
    const { question, propositions } = valider(questionQCM, q.data, 'doubleauth');
    return { etape: 'qcm', jeton2fa, question: decoderBase64(question), propositions: propositions.map(decoderBase64) };
  }
  verifierCode(r.code);
  return { etape: 'connecte', session: ouvrirSession(r, { identifiant: p.identifiant, uuid: p.uuid, appareil: p.appareil }) };
}

/** Réponse au QCM. Rend la clé d'appareil (cn/cv) à repasser à connexion() puis à conserver. */
export async function repondreQCM(jeton2fa: string, choix: string): Promise<CleAppareil> {
  const r = await appel('/connexion/doubleauth.awp', 'post', { choix: encoderBase64(choix) }, { '2fa-token': jeton2fa });
  if (r.code === CODE.IDENTIFIANTS) throw new ErreurED('qcm-echoue');
  verifierCode(r.code);
  return valider(cleAppareil, r.data, 'doubleauth');
}

/** Reconnexion silencieuse. L'accessToken est à usage unique : le nouveau doit être sauvegardé. */
export async function reconnexion(acces: Acces): Promise<Session> {
  await preparerGTK();
  const r = await appel(
    '/login.awp',
    undefined,
    {
      identifiant: acces.identifiant,
      uuid: acces.uuid,
      isReLogin: true,
      motdepasse: '???',
      typeCompte: acces.typeCompte,
      accesstoken: acces.accessToken,
      fa: acces.appareil ? [acces.appareil] : undefined,
    },
    {},
  );
  // Seuls ces codes disent que l'accès est mort (il sera oublié). Une version refusée (517) ou un code inconnu
  // n'est pas un refus de l'accès : verifierCode les signale tels quels, et l'accès est gardé.
  if (r.code === CODE.IDENTIFIANTS || r.code === CODE.QCM || r.code === CODE.JETON_INVALIDE || r.code === CODE.JETON_EXPIRE)
    throw new ErreurED('session-expiree', `relogin code ${r.code}`);
  verifierCode(r.code);
  return ouvrirSession(r, acces);
}

/** Appels authentifiés, avec reconnexion silencieuse une fois si le jeton a expiré. */
/** Années passées demandées au plus pour les documents. */
const ANNEES_ARCHIVES = 8;

export class ClientED {
  private renouvellement?: Promise<void>;

  constructor(
    private session: Session,
    /** Appelé à chaque rotation de l'accessToken, pour le sauvegarder. */
    private readonly surNouvelAcces: (acces: Acces) => Promise<void> | void,
    /**
     * Reconnexion partagée (features/compte/acces), avec l'accès le plus récent : la tâche de fond a pu se reconnecter
     * pendant que l'app gardait ce client, l'accessToken en mémoire est alors déjà consommé.
     */
    private readonly relogin?: () => Promise<Session>,
  ) {}

  get comptes(): CompteED[] {
    return this.session.comptes;
  }

  async post(chemin: string, data: object = {}, verbe: 'get' | 'put' = 'get'): Promise<unknown> {
    let r = await appel(chemin, verbe, data, { 'X-Token': this.session.token });
    if (r.code === CODE.JETON_INVALIDE || r.code === CODE.JETON_EXPIRE) {
      await this.renouveler();
      r = await appel(chemin, verbe, data, { 'X-Token': this.session.token });
    }
    verifierCode(r.code);
    if (r.token) this.session.token = r.token;
    return r.data;
  }

  /** Une seule reconnexion à la fois : l'accessToken ne sert qu'une fois. */
  private renouveler(): Promise<void> {
    this.renouvellement ??= (async () => {
      try {
        this.session = await (this.relogin ? this.relogin() : reconnexion(this.session.acces));
        await this.surNouvelAcces(this.session.acces);
      } finally {
        this.renouvellement = undefined;
      }
    })();
    return this.renouvellement;
  }

  /** Cours entre deux dates (AAAA-MM-JJ). Chemin et format supposés : docs/API-ED.md. */
  async emploiDuTemps(eleveId: string, debut: string, fin: string): Promise<Cours[]> {
    const data = await this.post(`/E/${eleveId}/emploidutemps.awp`, { dateDebut: debut, dateFin: fin, avecTrous: false });
    return versCours(valider(emploiDuTemps, data, 'emploidutemps'));
  }

  /**
   * Devoirs à faire, avec la consigne des `joursDetailles` prochains jours à partir d'aujourd'hui (une requête
   * par jour, en file : pas de rafale). La liste d'ED contient aussi les jours passés (capture réelle) : sans ce
   * filtre, le détail chargé était celui des devoirs déjà rendus. Chemins : docs/API-ED.md.
   */
  async devoirs(eleveId: string, joursDetailles = 7, aujourdhui = jourLocal()): Promise<Devoir[]> {
    const liste = valider(devoirsAFaire, await this.post(`/Eleves/${eleveId}/cahierdetexte.awp`, {}), 'cahierdetexte');
    const jours = [];
    for (const date of Object.keys(liste)
      .filter((j) => j >= aujourdhui)
      .sort()
      .slice(0, joursDetailles)) {
      jours.push(valider(cahierDuJour, await this.post(`/Eleves/${eleveId}/cahierdetexte/${date}.awp`, {}), 'cahierdetexte/jour'));
    }
    return versDevoirs(liste, jours);
  }

  /**
   * Coche ou décoche des devoirs « effectués » : la première écriture vers ED. Verbe `put` et corps
   * `idDevoirsEffectues` / `idDevoirsNonEffectues` supposés (docs/API-ED.md).
   */
  async marquerDevoirs(eleveId: string, faits: string[], nonFaits: string[] = []): Promise<void> {
    await this.post(`/Eleves/${eleveId}/cahierdetexte.awp`, { idDevoirsEffectues: faits.map(Number), idDevoirsNonEffectues: nonFaits.map(Number) }, 'put');
  }

  /**
   * Messages reçus de l'année scolaire en cours (100 au plus). Le contenu n'y est pas : il vient avec `message`.
   * Chemin et paramètres supposés : docs/API-ED.md.
   */
  async messages(eleveId: string, aujourdhui = jourLocal()): Promise<Message[]> {
    const annee = anneeScolaire(aujourdhui);
    const q = 'force=false&typeRecuperation=received&idClasseur=0&orderBy=date&order=desc&query=&onlyRead=&page=0&itemsPerPage=100&getAll=0';
    const data = await this.post(`/eleves/${eleveId}/messages.awp?${q}`, { anneeMessages: annee });
    return versMessages(valider(messagesRecus, data, 'messages'), annee);
  }

  /** Un message avec son contenu. ED le marque comme lu, comme sur son site. */
  async message(eleveId: string, id: string, aujourdhui = jourLocal()): Promise<Message> {
    const annee = anneeScolaire(aujourdhui);
    const data = await this.post(`/eleves/${eleveId}/messages/${encodeURIComponent(id)}.awp?mode=destinataire`, { anneeMessages: annee });
    return versMessage(valider(messageED, data, 'messages/id'), annee);
  }

  /**
   * Documents de l'élève (bulletins, certificats…), de cette année puis des années passées, en remontant tant qu'ED
   * en donne de nouveaux. Pour un compte parent, filtrés sur l'enfant. Format des années : hypothèse, docs/API-ED.md.
   */
  async documents(eleveId?: string, aujourdhui = jourLocal(), archives = ANNEES_ARCHIVES): Promise<DocumentEleve[]> {
    const lire = async (archive?: string) =>
      versDocuments(valider(documentsED, (await this.post(`/elevesDocuments.awp?archive=${archive ?? ''}`, {})) ?? {}, 'elevesDocuments'), eleveId, archive);
    const tous = await lire();
    const vus = new Set(tous.map((d) => `${d.type}-${d.id}`));
    let a = Number(anneeScolaire(aujourdhui).slice(0, 4));
    // ponytail: on s'arrête à la première année vide ; une année sans document au milieu cacherait les plus anciennes.
    for (let i = 0; i < archives; i++) {
      a -= 1;
      let liste: DocumentEleve[];
      try {
        liste = await lire(`${a}-${a + 1}`);
      } catch {
        break; // année refusée par ED : on garde ce qu'on a
      }
      // Rien de neuf : année vide, ou ED ignore le paramètre et renvoie l'année en cours.
      const nouveaux = liste.filter((d) => !vus.has(`${d.type}-${d.id}`));
      if (nouveaux.length === 0) break;
      for (const d of nouveaux) vus.add(`${d.type}-${d.id}`);
      tous.push(...nouveaux);
    }
    return tous;
  }

  /**
   * Contenu d'un fichier (pièce jointe, document). ED répond par le fichier lui-même, ou par du JSON en cas
   * d'erreur (session expirée : une reconnexion puis un nouvel essai). Paramètres supposés : docs/API-ED.md.
   */
  async telecharger(f: Fichier): Promise<{ octets: Uint8Array; typeMime?: string }> {
    const q = new URLSearchParams({ verbe: 'get', fichierId: f.id, leTypeDeFichier: f.type, ...(f.annee ? { anneeMessages: f.annee } : {}), ...(f.archive ? { archive: 'true', anneeArchive: f.archive } : {}), v: VERSION_API });
    const essai = async () => {
      let rep: Response;
      try {
        rep = await requete(`${API}/telechargement.awp?${q}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': USER_AGENT, ...enteteGTK, 'X-Token': this.session.token },
          body: `data=${encodeURIComponent(JSON.stringify({ forceDownload: 0 }))}`,
        });
      } catch (e) {
        if (e instanceof ErreurReseau) throw new ErreurED('reseau');
        throw e;
      }
      if (rep.status >= 400) throw new ErreurED('serveur', `HTTP ${rep.status}`);
      const typeMime = rep.headers.get('content-type')?.split(';')[0]?.trim();
      if (typeMime === 'application/json') {
        const env = enveloppe.safeParse(await rep.json().catch(() => undefined));
        return { code: env.success ? env.data.code : -1 };
      }
      const octets = new Uint8Array(await rep.arrayBuffer());
      if (octets.length === 0) throw new ErreurED('reponse-inattendue', 'telechargement : fichier vide');
      return { code: CODE.OK, octets, typeMime };
    };
    let r = await essai();
    if (r.code === CODE.JETON_INVALIDE || r.code === CODE.JETON_EXPIRE) {
      await this.renouveler();
      r = await essai();
    }
    if (!r.octets) {
      verifierCode(r.code === CODE.OK ? -1 : r.code);
      throw new ErreurED('reponse-inattendue', 'telechargement : pas de fichier');
    }
    return { octets: r.octets, typeMime: r.typeMime };
  }

  /** Absences, retards, sanctions, encouragements, dispenses. Chemin et format supposés : docs/API-ED.md. */
  async vieScolaire(eleveId: string): Promise<EvenementVieScolaire[]> {
    return versVieScolaire(valider(vieScolaire, await this.post(`/eleves/${eleveId}/viescolaire.awp`, {}), 'viescolaire'));
  }

  /** Notes, périodes et paramétrage d'un élève, validés puis traduits vers le domaine. */
  async notes(eleveId: string): Promise<DonneesNotes> {
    const data = await this.post(`/eleves/${eleveId}/notes.awp`, { anneeScolaire: '' });
    return versDonneesNotes(valider(donneesNotes, data, 'notes'));
  }
}

/** Date du jour (AAAA-MM-JJ) dans le fuseau du téléphone. */
function jourLocal(): string {
  const d = new Date();
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
}
