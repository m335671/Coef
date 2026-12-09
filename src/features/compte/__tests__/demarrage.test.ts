import { ErreurED } from '@/api/ecoledirecte/erreurs';
import { useCompte } from '../store';

const mockReconnexion = jest.fn();
const mockOublier = jest.fn(async () => undefined);
let mockProfils: unknown[] = [];

jest.mock('@/api/ecoledirecte/client', () => ({ ClientED: jest.fn(), reconnexion: (...a: unknown[]) => mockReconnexion(...a) }));
jest.mock('@/api/ecoledirecte/mapping', () => ({ versProfil: (x: unknown) => x }));
jest.mock('@/storage/secrets', () => ({
  comptesEnregistres: async () => ['7'],
  lireAcces: async () => ({ jeton: 'x' }),
  sauverAcces: async () => undefined,
  oublierCompte: (...a: unknown[]) => mockOublier(...(a as [])),
  toutEffacerSecrets: async () => undefined,
}));
jest.mock('@/storage/base', () => ({
  lirePreference: async () => mockProfils,
  ecrirePreference: async () => undefined,
  effacerBase: async () => undefined,
}));
jest.mock('@/sync/tache', () => ({ activerSynchroAuto: async () => undefined, desactiverSynchroAuto: async () => undefined }));
jest.mock('../../../../modules/notifications-locales', () => ({ demanderAutorisation: async () => undefined }));
jest.mock('../../vie/fichiers', () => ({ effacerFichiers: () => undefined }));

beforeEach(() => {
  mockReconnexion.mockReset();
  mockOublier.mockClear();
  useCompte.setState({ client: undefined, idCompte: undefined, profils: [], horsLigne: false, expiree: false });
});

test('avec un cache : ouvre sans attendre ED, une seule reconnexion de fond même si d’autres la demandent', async () => {
  mockProfils = [{ id: '7', prenom: 'A' }];
  let finir!: (v: unknown) => void;
  mockReconnexion.mockReturnValue(new Promise((r) => (finir = r)));
  await expect(useCompte.getState().demarrer()).resolves.toBe(true);
  expect(useCompte.getState().horsLigne).toBe(true);
  void useCompte.getState().restaurer();
  await new Promise((r) => setTimeout(r, 0));
  expect(mockReconnexion).toHaveBeenCalledTimes(1);
  finir({ acces: {}, comptes: [{ idLogin: 7, main: true }] });
  await new Promise((r) => setTimeout(r, 0));
  expect(useCompte.getState().horsLigne).toBe(false);
});

test('accès refusé pendant la reconnexion de fond : retour à la connexion', async () => {
  mockProfils = [{ id: '7', prenom: 'A' }];
  mockReconnexion.mockRejectedValue(new ErreurED('session-expiree', 'relogin code 505'));
  await useCompte.getState().demarrer();
  await new Promise((r) => setTimeout(r, 0));
  expect(useCompte.getState().expiree).toBe(true);
});

test('accès refusé par ED (session expirée) : oublié, pour ne plus le retenter en boucle', async () => {
  mockProfils = [];
  mockReconnexion.mockRejectedValue(new ErreurED('session-expiree', 'relogin code 525'));
  await expect(useCompte.getState().restaurer()).rejects.toBeInstanceOf(ErreurED);
  expect(mockOublier).toHaveBeenCalledWith('7');
  expect(useCompte.getState().expiree).toBe(true);
});

test.each([new ErreurED('reseau'), new ErreurED('serveur', 'code 999')])('%s : l’accès est gardé, ouvert sur le cache', async (e) => {
  mockProfils = [{ id: '7', prenom: 'A' }];
  mockReconnexion.mockRejectedValue(e);
  await expect(useCompte.getState().restaurer()).resolves.toBe(true);
  expect(mockOublier).not.toHaveBeenCalled();
  expect(useCompte.getState().horsLigne).toBe(true);
});
