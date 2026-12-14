// Verrouillage : activé seulement après identification, et seulement si le téléphone a un code ou une biométrie.
import { changerDelaiVerrou, changerVerrou, chargerVerrou, DELAI_VERROU_MS, useVerrou, verrouillerSiAbsent } from '../verrou';

const mockIdentifie = jest.fn();
const mockNiveau = jest.fn();
let mockPref: unknown = false;
const mockPrefs: Record<string, unknown> = {};

jest.mock('expo-local-authentication', () => ({
  SecurityLevel: { NONE: 0, SECRET: 1, BIOMETRIC_WEAK: 2, BIOMETRIC_STRONG: 3 },
  authenticateAsync: () => mockIdentifie(),
  getEnrolledLevelAsync: () => mockNiveau(),
}));
jest.mock('@/ui/composants', () => ({}));
jest.mock('@/storage/base', () => ({
  lirePreference: async (c: string, defaut: unknown) => (c === 'securite.verrou' ? mockPref : (mockPrefs[c] ?? defaut)),
  ecrirePreference: async (c: string, v: unknown) => void (c === 'securite.verrou' ? (mockPref = v) : (mockPrefs[c] = v)),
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

test('délai réglable : immédiat, ou plus long, gardé dans les préférences', async () => {
  useVerrou.setState({ actif: true, verrouille: false });
  await changerDelaiVerrou(0);
  verrouillerSiAbsent(1);
  expect(useVerrou.getState().verrouille).toBe(true);
  useVerrou.setState({ verrouille: false });
  await changerDelaiVerrou(5 * 60_000);
  verrouillerSiAbsent(60_000);
  expect(useVerrou.getState().verrouille).toBe(false);
  await chargerVerrou();
  expect(useVerrou.getState().delai).toBe(5 * 60_000);
});
