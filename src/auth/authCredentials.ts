import * as vscode from 'vscode';
import {CREDENTIALS_SECRET_KEY} from './authConstants';
import type {GeminiCredentials} from './authGemini';

export async function loadCredentials(
  storage: vscode.SecretStorage | undefined,
): Promise<GeminiCredentials | null> {
  const raw = await storage?.get(CREDENTIALS_SECRET_KEY);
  return parseCredentials(raw);
}

export async function saveCredentials(
  storage: vscode.SecretStorage | undefined,
  credentials: GeminiCredentials,
): Promise<void> {
  if (!storage) {
    throw new Error('Secret storage not available');
  }
  await storage.store(CREDENTIALS_SECRET_KEY, JSON.stringify(credentials));
}

export async function clearCredentials(
  storage: vscode.SecretStorage | undefined,
): Promise<void> {
  if (storage) {
    await storage.delete(CREDENTIALS_SECRET_KEY);
  }
}

export function parseCredentials(raw: string | undefined): GeminiCredentials | null {
  if (!raw) {
    return null;
  }

  try {
    const parsed = JSON.parse(raw) as Partial<GeminiCredentials>;

    if (typeof parsed.accessToken !== 'string' || typeof parsed.refreshToken !== 'string') {
      return null;
    }

    return {
      accessToken: parsed.accessToken.trim(),
      refreshToken: parsed.refreshToken.trim(),
      expiry: parsed.expiry,
      email: parsed.email,
    };
  } catch {
    return null;
  }
}