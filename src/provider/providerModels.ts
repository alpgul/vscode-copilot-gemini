import type {GeminiModelId} from '../types';

export const GEMINI_MODELS = {
  'gemini-3-pro-preview': {
    id: 'gemini-3-pro-preview',
    name: 'Gemini 3 Pro Preview',
    maxInputTokens: 200000,
    maxOutputTokens: 8192,
  },
  'gemini-3.1-pro-preview': {
    id: 'gemini-3.1-pro-preview',
    name: 'Gemini 3.1 Pro Preview',
    maxInputTokens: 200000,
    maxOutputTokens: 8192,
  },
  'gemini-3.1-pro-preview-customtools': {
    id: 'gemini-3.1-pro-preview-customtools',
    name: 'Gemini 3.1 Pro Custom Tools',
    maxInputTokens: 200000,
    maxOutputTokens: 8192,
  },
  'gemini-3-flash-preview': {
    id: 'gemini-3-flash-preview',
    name: 'Gemini 3 Flash Preview',
    maxInputTokens: 200000,
    maxOutputTokens: 8192,
  },
  'gemini-3.1-flash-lite-preview': {
    id: 'gemini-3.1-flash-lite-preview',
    name: 'Gemini 3.1 Flash Lite Preview',
    maxInputTokens: 100000,
    maxOutputTokens: 8192,
  },
  'gemini-2.5-pro': {
    id: 'gemini-2.5-pro',
    name: 'Gemini 2.5 Pro',
    maxInputTokens: 100000,
    maxOutputTokens: 8192,
  },
  'gemini-2.5-flash': {
    id: 'gemini-2.5-flash',
    name: 'Gemini 2.5 Flash',
    maxInputTokens: 100000,
    maxOutputTokens: 8192,
  },
  'gemini-2.5-flash-lite': {
    id: 'gemini-2.5-flash-lite',
    name: 'Gemini 2.5 Flash Lite',
    maxInputTokens: 100000,
    maxOutputTokens: 8192,
  },
  'gemini-1.5-pro': {
    id: 'gemini-1.5-pro',
    name: 'Gemini 1.5 Pro',
    maxInputTokens: 2000000,
    maxOutputTokens: 8192,
  },
  'gemini-1.5-flash': {
    id: 'gemini-1.5-flash',
    name: 'Gemini 1.5 Flash',
    maxInputTokens: 1000000,
    maxOutputTokens: 8192,
  },
} as const;


export const DEFAULT_SYSTEM_PROMPT = 'You are a helpful coding assistant.';

/**
 * Resolves a model ID. 
 * Validation is now handled by the dynamic discovery process, 
 * so any ID passed from the chat picker is accepted.
 */
export function resolveModelId(modelId: string): GeminiModelId {
  return modelId as GeminiModelId;
}