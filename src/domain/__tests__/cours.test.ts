import { estConge } from '../cours';
import type { Cours } from '../types';

const c = (type?: string): Cours => ({ id: '1', matiere: 'Cours', debut: '2026-12-19 00:00', fin: '2026-12-19 23:59', type, annule: false, modifie: false });

test('congé : typeCours CONGE ou CONGES, quelle que soit la casse ; un cours ordinaire n’en est pas un', () => {
  expect(estConge(c('CONGE'))).toBe(true);
  expect(estConge(c('Conges'))).toBe(true);
  expect(estConge(c('COURS'))).toBe(false);
  expect(estConge(c())).toBe(false);
});
