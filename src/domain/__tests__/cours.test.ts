import { estConge } from '../cours';
import type { Cours } from '../types';

const c = (type?: string, x: Partial<Cours> = {}): Cours => ({ id: '1', matiere: 'Maths', codeMatiere: 'MATHS', debut: '2026-12-19 08:00', fin: '2026-12-19 09:00', type, annule: false, modifie: false, ...x });

test('congé : typeCours CONGE ou CONGES, quelle que soit la casse ; un cours ordinaire n’en est pas un', () => {
  expect(estConge(c('CONGE'))).toBe(true);
  expect(estConge(c('Conges'))).toBe(true);
  expect(estConge(c('COURS'))).toBe(false);
  expect(estConge(c())).toBe(false);
});

test('congé reconnu aussi par son libellé, ou par sa forme : journée entière sans matière', () => {
  expect(estConge(c(undefined, { matiere: 'CONGÉS', codeMatiere: undefined }))).toBe(true);
  expect(estConge(c(undefined, { matiere: 'Cours', codeMatiere: undefined, debut: '2026-12-20 00:00', fin: '2026-12-20 23:59' }))).toBe(true);
  // Journée entière, mais avec une matière (sortie, examen) : un vrai cours.
  expect(estConge(c('COURS', { debut: '2026-12-20 00:00', fin: '2026-12-20 23:59' }))).toBe(false);
});
