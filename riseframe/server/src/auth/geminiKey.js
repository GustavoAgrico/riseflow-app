// Chave do Gemini de cada conta. A do ambiente (GEMINI_API_KEY) vale só no app de computador, onde é da
// própria pessoa: no site ela pagaria as imagens de todo mundo.
import { config } from '../config.js';
import { cleanGeminiKey } from '../pipeline/geminiImage.js';
import { getSettings } from './settings.js';

export { cleanGeminiKey };
export const geminiKeyFor = (userId) => cleanGeminiKey(getSettings(userId).geminiKey) || (config.desktop ? cleanGeminiKey(process.env.GEMINI_API_KEY) : '');
