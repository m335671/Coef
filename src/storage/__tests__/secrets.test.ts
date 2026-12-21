import * as SecureStore from 'expo-secure-store';

import {
  cleBase,
  comptesEnregistres,
  lireAcces,
  lireCleAppareil,
  lireMotDePasse,
  migrerSecrets,
  motDePasseGarde,
  oublierCompte,
  oublierMotDePasse,
  renouvelerUuidAppareil,
  sauverAcces,
  sauverCleAppareil,
  sauverMotDePasse,
  toutEffacerSecrets,
  uuidAppareil,
} from '../secrets';

jest.mock('expo-secure-store', () => {
  const m = new Map<string, string>();
  return {
    AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY: 0,
    __memoire: m,
    getItemAsync: jest.fn(async (k: string) => m.get(k) ?? null),
    setItemAsync: jest.fn(async (k: string, v: string) => void m.set(k, v)),
    deleteItemAsync: jest.fn(async (k: string) => void m.delete(k)),
  };
});
jest.mock('expo-crypto', () => ({ randomUUID: () => 'uuid-genere', getRandomBytesAsync: async (n: number) => new Uint8Array(n).fill(171) }));

const memoire = (SecureStore as unknown as { __memoire: Map<string, string> }).__memoire;
const acces = (n: string) => ({ identifiant: n, uuid: 'u', typeCompte: 'E', accessToken: `a-${n}` });

beforeEach(() => memoire.clear());

test('uuid généré une fois puis réutilisé', async () => {
  expect(await uuidAppareil()).toBe('uuid-genere');
  memoire.set('ed.uuid', 'deja-la');
  expect(await uuidAppareil()).toBe('deja-la');
});

test('plusieurs comptes, oubli d’un compte', async () => {
  await sauverAcces('1', acces('a'));
  await sauverAcces('2', acces('b'));
  await sauverAcces('1', { ...acces('a'), accessToken: 'rotation' });
  expect(await comptesEnregistres()).toEqual(['1', '2']);
  expect((await lireAcces('1'))?.accessToken).toBe('rotation');
  await oublierCompte('1');
  expect(await comptesEnregistres()).toEqual(['2']);
  expect(await lireAcces('1')).toBeNull();
});

test('valeur corrompue : ignorée plutôt que plantage', async () => {
  memoire.set('ed.acces.9', '{pas du json');
  memoire.set('ed.acces.8', '{"identifiant":1}');
  expect(await lireAcces('9')).toBeNull();
  expect(await lireAcces('8')).toBeNull();
});

test('tout effacer (la version des secrets reste : ce qui sera sauvé ensuite est à jour)', async () => {
  await uuidAppareil();
  await sauverAcces('1', acces('a'));
  await sauverMotDePasse('1', 'secret');
  await toutEffacerSecrets();
  expect([...memoire.keys()]).toEqual(['ed.version']);
});

test('mot de passe : oublié avec le compte', async () => {
  await sauverAcces('1', acces('a'));
  await sauverMotDePasse('1', 'secret');
  expect(await lireMotDePasse('1')).toBe('secret');
  await oublierCompte('1');
  expect(await lireMotDePasse('1')).toBeNull();
});

test('migration : les accès d’avant la version 2 sont fermés une fois, les nouveaux gardés', async () => {
  memoire.set('ed.acces.1', JSON.stringify(acces('a')));
  memoire.set('ed.comptes', '["1"]');
  await migrerSecrets();
  expect(await comptesEnregistres()).toEqual([]);
  expect(await lireAcces('1')).toBeNull();
  await sauverAcces('2', acces('b'));
  await migrerSecrets();
  expect(await comptesEnregistres()).toEqual(['2']);
});

test('clé de base : 256 bits en hexadécimal, stable, effacée avec le reste', async () => {
  const cle = await cleBase();
  expect(cle).toBe('ab'.repeat(32));
  expect(await cleBase()).toBe(cle);
  await toutEffacerSecrets();
  expect(memoire.size).toBe(0);
});

test('mot de passe : désactivé sans toucher au compte', async () => {
  await sauverAcces('1', acces('a'));
  await sauverMotDePasse('1', 'secret');
  expect(await motDePasseGarde('1')).toBe(true);
  await oublierMotDePasse('1');
  expect(await motDePasseGarde('1')).toBe(false);
  expect(await lireAcces('1')).not.toBeNull();
});

test('clé d’appareil : gardée par identifiant après déconnexion, effacée avec un nouvel uuid ou « Tout effacer »', async () => {
  await sauverCleAppareil('eleve', { cn: 'n', cv: 'v' });
  await sauverCleAppareil('parent', { cn: 'n2', cv: 'v2' });
  await sauverAcces('1', acces('eleve'));
  await oublierCompte('1');
  expect(await lireCleAppareil('eleve')).toEqual({ cn: 'n', cv: 'v' });
  expect(await lireCleAppareil('inconnu')).toBeUndefined();
  await renouvelerUuidAppareil();
  expect(await lireCleAppareil('parent')).toBeUndefined();
  await sauverCleAppareil('eleve', { cn: 'n', cv: 'v' });
  await toutEffacerSecrets();
  expect(await lireCleAppareil('eleve')).toBeUndefined();
});
