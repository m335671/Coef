// Reconnexion partagée : une à la fois, avec le dernier accès ; oubli du compte seulement si ED refuse le plus récent.
import { ErreurED } from '@/api/ecoledirecte/erreurs';

import { reconnecter } from '../acces';

let mockStocke: { accessToken: string } | null;
const mockReconnexion = jest.fn();
const mockOublier = jest.fn();

jest.mock('@/api/ecoledirecte/client', () => ({ reconnexion: (...a: unknown[]) => mockReconnexion(...a) }));
jest.mock('@/storage/secrets', () => ({
  lireAcces: async () => mockStocke,
  sauverAcces: async (_id: string, a: { accessToken: string }) => void (mockStocke = a),
  oublierCompte: async () => {
    mockOublier();
    mockStocke = null;
  },
}));

const refus = new ErreurED('session-expiree', 'relogin code 525');
const session = (jeton: string) => ({ token: 't', comptes: [], acces: { accessToken: jeton } });

beforeEach(() => {
  mockStocke = { accessToken: 'a1' };
  mockReconnexion.mockReset();
  mockOublier.mockReset();
});

test('deux reconnexions simultanées : chacune use le jeton laissé par la précédente', async () => {
  let n = 1;
  mockReconnexion.mockImplementation(async (a: { accessToken: string }) => {
    if (a.accessToken !== `a${n}`) throw refus; // jeton déjà consommé
    n++;
    return session(`a${n}`);
  });
  await Promise.all([reconnecter('7'), reconnecter('7')]);
  expect(mockReconnexion.mock.calls.map((c) => c[0].accessToken)).toEqual(['a1', 'a2']);
  expect(mockStocke).toEqual({ accessToken: 'a3' });
  expect(mockOublier).not.toHaveBeenCalled();
});

test('refus avec un accès remplacé entre-temps : nouvel essai avec le plus récent', async () => {
  mockReconnexion.mockImplementationOnce(async () => {
    mockStocke = { accessToken: 'b' };
    throw refus;
  });
  mockReconnexion.mockResolvedValueOnce(session('c'));
  await expect(reconnecter('7')).resolves.toBeTruthy();
  expect(mockReconnexion.mock.calls[1]![0].accessToken).toBe('b');
  expect(mockStocke).toEqual({ accessToken: 'c' });
});

test('refus du dernier accès : compte oublié ; panne : compte gardé', async () => {
  mockReconnexion.mockRejectedValueOnce(new ErreurED('serveur', 'code 999'));
  await expect(reconnecter('7')).rejects.toMatchObject({ type: 'serveur' });
  expect(mockOublier).not.toHaveBeenCalled();
  mockReconnexion.mockRejectedValueOnce(refus);
  await expect(reconnecter('7')).rejects.toBe(refus);
  expect(mockOublier).toHaveBeenCalledTimes(1);
});
