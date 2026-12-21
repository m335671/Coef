import { annoncerReconnexion, signalerReconnexion, useBandeau } from '../annonces';

const mockPrefs = new Map<string, unknown>();
jest.mock('@/storage/base', () => ({
  lirePreference: async (k: string, d: unknown) => (mockPrefs.has(k) ? mockPrefs.get(k) : d),
  ecrirePreference: async (k: string, v: unknown) => void mockPrefs.set(k, v),
}));

test('reconnexion en arrière-plan : annoncée une seule fois au retour, compteur incrémenté', async () => {
  await signalerReconnexion();
  await signalerReconnexion();
  expect(mockPrefs.get('dev.reconnexionsMotDePasse')).toBe(2);
  await annoncerReconnexion();
  expect(useBandeau.getState().message).toMatch(/reconnectée/);
  useBandeau.setState({ message: undefined });
  await annoncerReconnexion();
  expect(useBandeau.getState().message).toBeUndefined();
});
