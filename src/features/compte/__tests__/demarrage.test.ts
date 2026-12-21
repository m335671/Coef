import { ErreurED } from '@/api/ecoledirecte/erreurs';
import { useCompte } from '../store';

const mockReconnexion = jest.fn();
const mockOublier = jest.fn(async () => undefined);
let mockProfils: unknown[] = [];

jest.mock('@/features/annonces', () => ({ signalerReconnexion: async () => undefined }));
jest.mock('@/api/ecoledirecte/client', () => ({ ClientED: jest.fn(), reconnexion: (...a: unknown[]) => mockReconnexion(...a) }));
jest.mock('@/api/ecoledirecte/mapping', () => ({ versProfil: (x: unknown) => x }));
jest.mock('@/storage/secrets', () => ({
  comptesEnregistres: async () => ['7'],
  lireAcces: async () => ({ jeton: 'x' }),
  sauverAcces: async () => undefined,
  oublierCompte: (...a: unknown[]) => mockOublier(...(a as [])),
  toutEffacerSecrets: async () => undefined,
  migrerSecrets: async () => undefined,
  sauverMotDePasse: async () => undefined,
  lireMotDePasse: async () => null,
}));
jest.mock('@/storage/base', () => ({
  lirePreference: async () => mockProfils,
  ecrirePreference: async () => undefined,
  effacerBase: async () => undefined,
}));
jest.mock('@/sync/tache', () => ({ activerSynchroAuto: async () => undefined, desactiverSynchroAuto: async () => undefined }));
jest.mock('../../../../modules/notifications-locales', () => ({ demanderAutorisation: async () => undefined }));
jest.mock('../../vie/fichiers', () => ({ effacerFichiers: () => undefined }));

let horloge = 0;
beforeEach(() => {
  horloge += 3_600_000; // la pause après un échec ne déborde pas d'un test à l'autre
  jest.spyOn(Date, 'now').mockImplementation(() => horloge);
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

test.each([new ErreurED('reseau'), new ErreurED('bloque', 'HTTP 403')])('%s : accès gardé, ouvert sur le cache, sans reprise en boucle', async (e) => {
  mockProfils = [{ id: '7', prenom: 'A' }];
  mockReconnexion.mockRejectedValue(e);
  await expect(useCompte.getState().restaurer()).rejects.toBe(e);
  expect(mockOublier).not.toHaveBeenCalled();
  expect(useCompte.getState().horsLigne).toBe(true);
  const profils = useCompte.getState().profils;
  // Un écran qui recharge aussitôt : ni nouvel appel à ED, ni nouveaux profils (qui relançaient les écrans).
  await expect(useCompte.getState().restaurer()).rejects.toBe(e);
  expect(mockReconnexion).toHaveBeenCalledTimes(1);
  expect(useCompte.getState().profils).toBe(profils);
  // Après la pause, nouvel essai, toujours sans remplacer les profils.
  horloge += 61_000;
  await expect(useCompte.getState().restaurer()).rejects.toBe(e);
  expect(mockReconnexion).toHaveBeenCalledTimes(2);
  expect(useCompte.getState().profils).toBe(profils);
});
