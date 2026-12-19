import type { Cours } from './types';

/**
 * Journée de congé posée par l'établissement dans l'emploi du temps : ce n'est pas un cours (ni dans la frise, ni
 * « prochain cours »). Vu le 19/12/2026 : typeCours « CONGE », 00:00 à 23:59, sans matière, libellé « CONGÉS » côté
 * app officielle. Reconnue par son type, son libellé, ou à défaut par sa forme (journée entière sans matière).
 */
export function estConge(c: Cours): boolean {
  if (/^cong/i.test(c.type ?? '') || /^cong[ée]s?$/i.test(c.matiere.trim())) return true;
  const journeeEntiere = c.debut.endsWith('00:00') && c.fin.slice(11) >= '23:59';
  return journeeEntiere && !c.codeMatiere && !c.salle && !c.prof;
}
