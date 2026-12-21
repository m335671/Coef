// Chemin de la tâche de fond qui oublie un compte : seulement sur un accès refusé, jamais sur une panne.
import { ErreurED } from '@/api/ecoledirecte/erreurs';

import { synchroniserComptes } from '../tache';

const mockReconnexion = jest.fn();
const mockOublier = jest.fn(async (_id: string) => undefined);
const mockAfficher = jest.fn(async (..._a: unknown[]) => true);

jest.mock('@/features/annonces', () => ({ signalerReconnexion: async () => undefined }));
jest.mock('expo-task-manager', () => ({ defineTask: jest.fn(), isTaskRegisteredAsync: jest.fn() }));
jest.mock('expo-background-task', () => ({ BackgroundTaskResult: { Success: 1, Failed: 2 }, BackgroundTaskStatus: { Available: 2 } }));
jest.mock('@/api/ecoledirecte/client', () => ({ ClientED: jest.fn(), reconnexion: (...a: unknown[]) => mockReconnexion(...a) }));
jest.mock('@/storage/secrets', () => ({
  comptesEnregistres: async () => ['7'],
  lireAcces: async () => ({ identifiant: 'x', uuid: 'u', typeCompte: 'E', accessToken: 'mort' }),
  sauverAcces: async () => undefined,
  oublierCompte: (id: string) => mockOublier(id),
  lireMotDePasse: async () => null,
  migrerSecrets: async () => undefined,
}));
jest.mock('@/storage/base', () => ({
  depot: {},
  lirePreference: async (_c: string, defaut: unknown) => defaut,
  ecrirePreference: async () => undefined,
  lireCache: async () => undefined,
  ecrireCache: async () => undefined,
}));
jest.mock('@/features/notes/simulation', () => ({ remplacerEnBase: async () => [] }));
jest.mock('../../../modules/notifications-locales', () => ({ afficher: (...a: unknown[]) => mockAfficher(...a), lancerTestFond: () => false }));

beforeEach(() => {
  mockReconnexion.mockReset();
  mockOublier.mockClear();
  mockAfficher.mockClear();
});

test('accès refusé par ED : compte oublié et élève prévenu une fois, sans échec de la tâche', async () => {
  mockReconnexion.mockRejectedValue(new ErreurED('session-expiree', 'relogin code 525'));
  await expect(synchroniserComptes()).resolves.toBe(0);
  expect(mockOublier).toHaveBeenCalledWith('7');
  expect(mockAfficher).toHaveBeenCalledTimes(1);
  expect(mockAfficher.mock.calls[0]![1]).toMatch(/reconnexion nécessaire/);
});

test.each([new ErreurED('reseau'), new ErreurED('version-api'), new ErreurED('serveur', 'code 999')])('%s : compte gardé, erreur remontée au bilan', async (e) => {
  mockReconnexion.mockRejectedValue(e);
  await expect(synchroniserComptes()).rejects.toBe(e);
  expect(mockOublier).not.toHaveBeenCalled();
  expect(mockAfficher).not.toHaveBeenCalled();
});
