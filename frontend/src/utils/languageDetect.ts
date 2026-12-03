export type DetectedLanguage = 'es' | 'en' | 'other' | 'unknown';

export function detectLikelyLanguage(text: string): DetectedLanguage {
  if (!text || !text.trim()) return 'unknown';

  const trimmed = text.trim();

  // Ignore pure emojis, numbers, punctuation, mentions or universal slang
  const alphaOnly = trimmed.replace(/@[\w.-]+/g, '').replace(/[^a-zA-ZáéíóúüñÁÉÍÓÚÜÑçãõêôàèùäöüß\u0400-\u04FF\u0600-\u06FF\u3040-\u30FF\u4E00-\u9FFF\uAC00-\uD7AF]/g, '');
  if (alphaOnly.length < 3) return 'unknown';

  // Non-Latin scripts (Cyrillic, Arabic, Japanese, Chinese, Korean, etc.)
  if (/[\u0400-\u04FF\u0600-\u06FF\u3040-\u30FF\u4E00-\u9FFF\uAC00-\uD7AF]/.test(trimmed)) {
    return 'other';
  }

  const lower = trimmed.toLowerCase();

  // Universal short exclamations that don't need translation
  if (/^(lol+|lmao+|rofl+|xd+|haha+|jaja+|ok+|wow+|omg+|wtf+|peak|mid|goated|rip|gg+)[!?.]*$/i.test(lower)) {
    return 'unknown';
  }

  // Strong indicators of other Latin-script languages (Portuguese, French, German, Italian)
  const otherCharMatches = (lower.match(/[çãõêôàèùäöüß]/g) || []).length;
  const otherWordMatches = (
    lower.match(/\b(não|você|vocês|são|uma|mais|também|muito|bom|filme|est|les|des|dans|pour|avec|une|très|der|die|das|und|ist|nicht|ich|che|non|sono|della|bello)\b/g) || []
  ).length;
  if (otherCharMatches >= 1 || otherWordMatches >= 2) {
    return 'other';
  }

  const esAccentMatches = (lower.match(/[áéíóúñ¿¡]/g) || []).length;
  const esWordMatches = (
    lower.match(
      /\b(el|la|los|las|de|del|en|para|con|por|una|un|que|es|son|como|más|pero|guía|orden|lectura|película|películas|peli|cómic|cómics|serie|series|temporada|episodio|capítulo|historia|esta|este|esto|sobre|sin|también|muy|todo|todos|todas|reseña|mejor|buena|bueno|buenísima|excelente|increíble|genial|divertida|divertido|graciosa|gracioso|aburrida|aburrido|horrible|mala|malo|obra|maestra|final|personaje|personajes|trama|encantó|encanta|gusta|gustó|amo|amé|hermosa|hermoso|épico|épica|tremenda|tremendo|donde|cuando|porque|hay|fue|ser|ver|leer|jugar|nada|algo|poco|mucho|siempre|nunca|ahora|después|antes|entre|hasta|desde|aquí|ahí|bien|mal)\b/g
    ) || []
  ).length;
  const esScore = esWordMatches + esAccentMatches * 1.5;

  const enWordMatches = (
    lower.match(
      /\b(the|and|for|with|from|this|that|these|those|are|was|were|have|has|had|not|but|you|your|they|them|their|she|his|her|its|our|guide|reading|order|movie|movies|film|comic|comics|series|show|book|books|game|games|season|episode|chapter|story|plot|ending|character|characters|about|without|also|very|really|just|only|all|watch|watched|watching|read|reading|play|played|great|good|best|better|bad|worst|funny|hilarious|amazing|awesome|incredible|love|loved|loving|like|liked|nice|cool|boring|sad|scary|fun|worth|masterpiece|review|where|when|why|what|how|because|there|here|been|being|into|which|would|could|should|must|can|will|still|much|more|most|so|too|it|is|my|me)\b/g
    ) || []
  ).length;
  const enScore = enWordMatches;

  const wordCount = lower.split(/\s+/).filter(Boolean).length;
  const minThreshold = wordCount <= 4 ? 1 : 2;

  if (esScore >= minThreshold && esScore > enScore * 1.3) return 'es';
  if (enScore >= minThreshold && enScore > esScore * 1.3) return 'en';
  return 'unknown';
}

export function shouldShowTranslateButton(text: string | null | undefined, targetLang: string): boolean {
  if (!text || !text.trim()) return false;
  const detected = detectLikelyLanguage(text);
  // Only show Translate when we confidently detect a language different from the UI language
  if (detected === 'unknown') return false;
  return detected !== targetLang;
}
