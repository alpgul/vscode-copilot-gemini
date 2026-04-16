// Gemini Types
export interface GeminiAuthSession {
  accessToken: string;
  refreshToken: string;
  email?: string;
}

export interface GeminiCredentials {
  accessToken: string;
  refreshToken: string;
  expiry?: number;
  email?: string;
}

export type GeminiModelId = 
  | 'gemini-3-pro-preview' 
  | 'gemini-3.1-pro-preview' 
  | 'gemini-3.1-pro-preview-customtools'
  | 'gemini-3-flash-preview'
  | 'gemini-3.1-flash-lite-preview'
  | 'gemini-2.5-pro'
  | 'gemini-2.5-flash'
  | 'gemini-2.5-flash-lite'
  | 'gemini-1.5-pro'
  | 'gemini-1.5-flash'
  | string;


export interface GeminiToolCall {
  name: string;
  args: Record<string, unknown>;
  id: string;
}

export type GeminiStreamEvent = 
  | { type: 'text'; text: string }
  | { type: 'tool_call'; toolCall: GeminiToolCall };
