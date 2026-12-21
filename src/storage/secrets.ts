// Seul endroit où vivent les secrets (jetons, clés d'appareil). Jamais dans SQLite, AsyncStorage ni les logs.
import { getRandomBytesAsync, randomUUID } from 'expo-crypto';
import * as SecureStore from 'expo-secure-store';
import { z } from 'zod';

import type { Acces, CleAppareil } from '@/api/ecoledirecte/client';

// Lisible après le premier déverrouillage (synchro en arrière-plan), jamais sauvegardé hors de l'appareil.
const OPTIONS: SecureStore.SecureStoreOptions = { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY };
const CLE_UUID = 'ed.uuid';
const CLE_INDEX = 'ed.comptes';
const CLE_BASE = 'base.cle';
const CLE_VERSION = 'ed.version';
const CLE_APPAREILS = 'ed.appareils';
const cleAcces = (id: string) => `ed.acces.${id}`;
const cleMotDePasse = (id: string) => `ed.mdp.${id}`;
/** 2 : mot de passe gardé avec « rester connecté » ; les sessions d'avant sont fermées pour que tous le saisissent. */
const VERSION_SECRETS = '2';

const schemaAcces = z.object({
  identifiant: z.string(),
  uuid: z.string(),
  typeCompte: z.string(),
  accessToken: z.string(),
  appareil: z.object({ cn: z.string(), cv: z.string() }).optional(),
});

async function lireJSON<T>(cle: string, schema: z.ZodType<T>): Promise<T | null> {
  const brut = await SecureStore.getItemAsync(cle, OPTIONS);
  if (brut === null) return null;
  try {
    const r = schema.safeParse(JSON.parse(brut));
    return r.success ? r.data : null;
  } catch {
    return null;
  }
}

/** Identifiant d'appareil envoyé à ED (champ uuid), généré une fois sur l'appareil. */
export async function uuidAppareil(): Promise<string> {
  const existant = await SecureStore.getItemAsync(CLE_UUID, OPTIONS);
  if (existant) return existant;
  const uuid = randomUUID();
  await SecureStore.setItemAsync(CLE_UUID, uuid, OPTIONS);
  return uuid;
}

/** Nouvel identifiant d'appareil : comme une réinstallation pour ED (la question de sécurité sera reposée). */
export async function renouvelerUuidAppareil(): Promise<string> {
  await SecureStore.deleteItemAsync(CLE_UUID, OPTIONS);
  await SecureStore.deleteItemAsync(CLE_APPAREILS, OPTIONS); // liées à l'ancien uuid
  return uuidAppareil();
}

const schemaAppareils = z.record(z.string(), z.object({ cn: z.string(), cv: z.string() }));

/**
 * Clé d'appareil (cn/cv) rendue par le QCM, par identifiant ED. Gardée après une déconnexion, comme l'app officielle
 * garde l'appareil reconnu : sans elle, ED repose la question de sécurité à chaque connexion. Effacée par « Tout effacer ».
 */
export async function lireCleAppareil(identifiant: string): Promise<CleAppareil | undefined> {
  return (await lireJSON(CLE_APPAREILS, schemaAppareils))?.[identifiant];
}

export async function sauverCleAppareil(identifiant: string, cle: CleAppareil): Promise<void> {
  const toutes = (await lireJSON(CLE_APPAREILS, schemaAppareils)) ?? {};
  await SecureStore.setItemAsync(CLE_APPAREILS, JSON.stringify({ ...toutes, [identifiant]: cle }), OPTIONS);
}

export async function comptesEnregistres(): Promise<string[]> {
  return (await lireJSON(CLE_INDEX, z.array(z.string()))) ?? [];
}

export async function sauverAcces(idCompte: string, acces: Acces): Promise<void> {
  await SecureStore.setItemAsync(cleAcces(idCompte), JSON.stringify(acces), OPTIONS);
  await SecureStore.setItemAsync(CLE_VERSION, VERSION_SECRETS, OPTIONS); // accès d'aujourd'hui : pas à fermer
  const ids = await comptesEnregistres();
  if (!ids.includes(idCompte)) await SecureStore.setItemAsync(CLE_INDEX, JSON.stringify([...ids, idCompte]), OPTIONS);
}

export function lireAcces(idCompte: string): Promise<Acces | null> {
  return lireJSON(cleAcces(idCompte), schemaAcces);
}

/**
 * Mot de passe gardé avec « rester connecté », pour se reconnecter si ED refuse l'accessToken. SecureStore le chiffre
 * en AES-256 (Android : clé du Keystore, matérielle quand l'appareil le permet ; iOS : Trousseau). Lu seulement par
 * features/compte/acces, juste avant de l'envoyer à ED ; jamais affiché, journalisé ni mis dans une erreur.
 */
export async function sauverMotDePasse(idCompte: string, motDePasse: string): Promise<void> {
  await SecureStore.setItemAsync(cleMotDePasse(idCompte), motDePasse, OPTIONS);
}

/** Seulement savoir s'il est gardé (Réglages) : la valeur ne sort pas d'ici. */
export async function motDePasseGarde(idCompte: string): Promise<boolean> {
  return (await SecureStore.getItemAsync(cleMotDePasse(idCompte), OPTIONS)) !== null;
}

export function lireMotDePasse(idCompte: string): Promise<string | null> {
  return SecureStore.getItemAsync(cleMotDePasse(idCompte), OPTIONS);
}

export async function oublierMotDePasse(idCompte: string): Promise<void> {
  await SecureStore.deleteItemAsync(cleMotDePasse(idCompte), OPTIONS);
}

/** Ferme une fois les sessions enregistrées avant la version 2 des secrets (nouvelle connexion pour tous). */
export async function migrerSecrets(): Promise<void> {
  if ((await SecureStore.getItemAsync(CLE_VERSION, OPTIONS)) === VERSION_SECRETS) return;
  for (const id of await comptesEnregistres()) await oublierCompte(id);
  await SecureStore.setItemAsync(CLE_VERSION, VERSION_SECRETS, OPTIONS);
}

export async function oublierCompte(idCompte: string): Promise<void> {
  await SecureStore.deleteItemAsync(cleAcces(idCompte), OPTIONS);
  await oublierMotDePasse(idCompte);
  const ids = (await comptesEnregistres()).filter((i) => i !== idCompte);
  await SecureStore.setItemAsync(CLE_INDEX, JSON.stringify(ids), OPTIONS);
}

/** Clé SQLCipher (256 bits, hexadécimal), générée sur l'appareil au premier besoin. */
export async function cleBase(): Promise<string> {
  const existante = await SecureStore.getItemAsync(CLE_BASE, OPTIONS);
  if (existante) return existante;
  const cle = Array.from(await getRandomBytesAsync(32), (o) => o.toString(16).padStart(2, '0')).join('');
  await SecureStore.setItemAsync(CLE_BASE, cle, OPTIONS);
  return cle;
}

/** « Tout effacer » : jetons, mots de passe, identifiant d'appareil et clé de la base (la base elle-même : storage/base). */
export async function toutEffacerSecrets(): Promise<void> {
  await SecureStore.deleteItemAsync(CLE_BASE, OPTIONS);
  for (const id of await comptesEnregistres()) {
    await SecureStore.deleteItemAsync(cleAcces(id), OPTIONS);
    await oublierMotDePasse(id);
  }
  await SecureStore.deleteItemAsync(CLE_INDEX, OPTIONS);
  await SecureStore.deleteItemAsync(CLE_UUID, OPTIONS);
  await SecureStore.deleteItemAsync(CLE_APPAREILS, OPTIONS);
}
