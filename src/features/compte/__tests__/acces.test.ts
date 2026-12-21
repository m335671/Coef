// Reconnexion partagée : une à la fois, avec le dernier accès ; oubli du compte seulement si ED refuse le plus récent.
import { ErreurED } from '@/api/ecoledirecte/erreurs';

import { reconnecter } from '../acces';

let mockStocke: { accessToken: string } | null;
const mockReconnexion = jest.fn();
const mockOublier = jest.fn();
const mockCookies = jest.fn();
const mockConnexion = jest.fn();
let mockMdp: string | null;

jest.mock('@/features/annonces', () => ({ signalerReconnexion: async () => undefined }));
jest.mock('@/api/ecoledirecte/client', () => ({
  reconnexion: (...a: unknown[]) => mockReconnexion(...a),
  connexion: (...a: unknown[]) => mockConnexion(...a),
}));
jest.mock('../../../../modules/notifications-locales', () => ({ effacerCookies: () => mockCookies() }));
jest.mock('@/storage/secrets', () => ({
  lireAcces: async () => mockStocke,
  lireMotDePasse: async () => mockMdp,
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
  mockCookies.mockReset();
  mockConnexion.mockReset();
  mockMdp = null;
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

test('HTTP 500 sur login.awp : cookies effacés, un second essai ; ailleurs, pas de second essai', async () => {
  mockReconnexion.mockRejectedValueOnce(new ErreurED('serveur', '/login.awp : HTTP 500')).mockResolvedValueOnce(session('a2'));
  await expect(reconnecter('7')).resolves.toBeTruthy();
  expect(mockCookies).toHaveBeenCalledTimes(1);
  expect(mockReconnexion).toHaveBeenCalledTimes(2);
  mockReconnexion.mockReset().mockRejectedValueOnce(new ErreurED('reseau'));
  await expect(reconnecter('7')).rejects.toMatchObject({ type: 'reseau' });
  expect(mockReconnexion).toHaveBeenCalledTimes(1);
  expect(mockCookies).toHaveBeenCalledTimes(1);
});

test('accès refusé, mot de passe gardé : reconnexion par mot de passe, nouvel accès sauvé', async () => {
  mockStocke = { accessToken: 'a1', identifiant: 'id', uuid: 'u' } as never;
  mockMdp = 'secret';
  mockReconnexion.mockRejectedValueOnce(refus);
  mockConnexion.mockResolvedValueOnce({ etape: 'connecte', session: session('neuf') });
  await expect(reconnecter('7')).resolves.toBeTruthy();
  expect(mockConnexion).toHaveBeenCalledWith({ identifiant: 'id', motDePasse: 'secret', uuid: 'u', appareil: undefined });
  expect(mockStocke).toEqual({ accessToken: 'neuf' });
  expect(mockOublier).not.toHaveBeenCalled();
});

test('mot de passe refusé ou question de sécurité : compte oublié ; panne : gardé', async () => {
  mockMdp = 'secret';
  mockReconnexion.mockRejectedValue(refus);
  mockConnexion.mockRejectedValueOnce(new ErreurED('identifiants'));
  await expect(reconnecter('7')).rejects.toBe(refus);
  expect(mockOublier).toHaveBeenCalledTimes(1);

  mockStocke = { accessToken: 'a1' };
  mockConnexion.mockResolvedValueOnce({ etape: 'qcm', jeton2fa: 'j', question: 'q', propositions: [] });
  await expect(reconnecter('7')).rejects.toBe(refus);
  expect(mockOublier).toHaveBeenCalledTimes(2);

  mockStocke = { accessToken: 'a1' };
  mockConnexion.mockRejectedValueOnce(new ErreurED('serveur', 'code 999'));
  await expect(reconnecter('7')).rejects.toMatchObject({ type: 'serveur' });
  expect(mockOublier).toHaveBeenCalledTimes(2);
});
