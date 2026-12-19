import type { Cours } from './types';

/**
 * Journée de congé posée par l'établissement dans l'emploi du temps (typeCours « CONGE », 00:00 à 23:59, sans
 * matière). Ce n'est pas un cours : ni dans la frise, ni « prochain cours ». Valeur vue le 19/12/2026 ; « CONGES »
 * couvert par prudence.
 */
export const estConge = (c: Cours) => /^CONG/i.test(c.type ?? '');
