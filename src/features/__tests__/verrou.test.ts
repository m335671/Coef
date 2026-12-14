// Verrouillage : activé seulement après identification, et seulement si le téléphone a un code ou une biométrie.
import { changerVerrou, chargerVerrou, DELAI_VERROU_MS, useVerrou, verrouillerSiAbsent } from '../verrou';

const mockIdentifie = jest.fn();
const mockNiveau = jest.fn();
let mockPref: unknown = false;

jest.mock('expo-local-authentication', () => ({
  SecurityLevel: { NONE: 0, SECRET: 1, BIOMETRIC_WEAK: 2, BIOMETRIC_STRONG: 3 },
  authenticateAsync: () => mockIdentifie(),
  getEnrolledLevelAsync: () => mockNiveau(),
}));
jest.mock('@/ui/composants', () => ({}));
jest.mock('@/storage/base', () => ({
  lirePreference: async () => mockPref,
  ecrirePreference: async (_c: string, v: unknown) => void (mockPref = v),
}));

beforeEach(() => {
  mockPref = false;
  mockNiveau.mockResolvedValue(1);
  mockIdentifie.mockResolvedValue({ success: true });
});

test('activation : identification exigée, refusée sans code ni biométrie', async () => {
  mockNiveau.mockResolvedValueOnce(0);
  expect(await changerVerrou(true)).toMatch(/Aucun code/);
  mockIdentifie.mockResolvedValueOnce({ success: false });
  expect(await changerVerrou(true)).toMatch(/annulée/);
  expect(mockPref).toBe(false);
  expect(await changerVerrou(true)).toBeUndefined();
  expect(mockPref).toBe(true);
});

test('verrouillé au lancement, et au retour après le délai seulement', async () => {
  mockPref = true;
  await chargerVerrou();
  expect(useVerrou.getState()).toMatchObject({ charge: true, actif: true, verrouille: true });
  useVerrou.setState({ verrouille: false });
  verrouillerSiAbsent(DELAI_VERROU_MS - 1);
  expect(useVerrou.getState().verrouille).toBe(false);
  verrouillerSiAbsent(DELAI_VERROU_MS);
  expect(useVerrou.getState().verrouille).toBe(true);
});
