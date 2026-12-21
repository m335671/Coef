// Journal des derniers appels à ED, pour le diagnostic (historique des vérifications, export).
// Ni corps, ni jeton, ni identifiant : le chemin (numéros masqués), le statut HTTP, le code ED et la durée.

const MAX = 30;
let entrees: string[] = [];

/** Chemin sans paramètres ni numéros (identifiants d'élève, de message…). */
export const masquer = (chemin: string) => chemin.split('?')[0]!.replace(/\d{3,}/g, '#');

/** « 15:16:02 /eleves/#/notes.awp → HTTP 500 (412 ms) ». */
export function noter(chemin: string, resultat: string, debut: number, maintenant = new Date()): void {
  const h = maintenant.toTimeString().slice(0, 8);
  entrees = [...entrees, `${h} ${masquer(chemin)} → ${resultat} (${maintenant.getTime() - debut} ms)`].slice(-MAX);
}

/** Rend le journal et le vide (une vérification de fond = un journal). */
export function viderJournal(): string[] {
  const j = entrees;
  entrees = [];
  return j;
}

/** Lecture sans vider (menu développeur). */
export const lireJournal = (): readonly string[] => entrees;
