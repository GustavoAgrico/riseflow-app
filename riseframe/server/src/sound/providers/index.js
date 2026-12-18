// Registro dos provedores de áudio do Sound Design. Todos expõem a mesma interface:
// search(), getMetadata(), getDownloadUrl(), validateLicense(), getAttribution() e status().
import { openverse } from './openverse.js';
import { freesound } from './freesound.js';
import { pixabay, mixkit } from './ingested.js';

export const PROVIDERS = { openverse, freesound, pixabay, mixkit };
export const NETWORK_PROVIDERS = ['openverse', 'freesound'];
export const providerStatus = () => Object.fromEntries(Object.entries(PROVIDERS).map(([id, p]) => [id, { label: p.label, ...p.status() }]));
export { ProviderError } from './http.js';
