import { GoogleGenAI } from '@google/genai';
import type { GeminiAuthSession, GeminiStreamEvent } from '../types';
import { ConvertedGeminiMessages } from '../provider/providerMessageConverter';

const MAX_STREAM_RETRIES = 3;
const INITIAL_RETRY_DELAY_MS = 1000;
const ONBOARD_MAX_ATTEMPTS = 10;
const ONBOARD_POLL_DELAY_MS = 5000;

const GEMINI_CLI_BASE = 'https://cloudcode-pa.googleapis.com';

const CODE_ASSIST_LOAD_ENDPOINTS = [
  'https://cloudcode-pa.googleapis.com',
  'https://daily-cloudcode-pa.sandbox.googleapis.com',
  'https://autopush-cloudcode-pa.sandbox.googleapis.com',
  'https://daily-cloudcode-pa.googleapis.com',
];

const PROVISIONING_HEADERS = {
  'X-Goog-Api-Client': 'google-cloud-sdk vscode_cloudshelleditor/0.1',
  'Client-Metadata': JSON.stringify({
    ideType: 'IDE_UNSPECIFIED',
    platform: 'PLATFORM_UNSPECIFIED',
    pluginType: 'GEMINI',
  }),
};

export interface GeminiModelInfo {
  id: string;
  name: string;
  displayName?: string;
  description?: string;
  maxInputTokens: number;
  maxOutputTokens: number;
}

interface GeminiModelListResponse {
  models?: Array<{
    name: string;
    supportedGenerationMethods: string[];
    displayName?: string;
    description?: string;
    inputTokenLimit?: number;
    outputTokenLimit?: number;
  }>;
}

export type GeminiProviderType = 'gemini-cli' | 'gemini-api';

export class GeminiClient {
  private aiStudioClient: GoogleGenAI | null = null;
  private currentApiKey: string | null = null;
  private managedProjectId: string | null = null;

  private getAIStudioClient(apiKey: string): GoogleGenAI {
    if (this.aiStudioClient && this.currentApiKey === apiKey) {
      return this.aiStudioClient;
    }
    this.currentApiKey = apiKey;
    this.aiStudioClient = new GoogleGenAI({ apiKey });
    return this.aiStudioClient;
  }

  reset(): void {
    this.aiStudioClient = null;
    this.currentApiKey = null;
    this.managedProjectId = null;
  }

  private async getManagedProjectId(session: GeminiAuthSession): Promise<string> {
    if (this.managedProjectId) {
      return this.managedProjectId;
    }

    const headers = {
      'Authorization': `Bearer ${session.accessToken}`,
      'Content-Type': 'application/json',
      ...PROVISIONING_HEADERS,
    };

    const metadata = {
      ideType: 'IDE_UNSPECIFIED',
      platform: 'PLATFORM_UNSPECIFIED',
      pluginType: 'GEMINI',
    };

    const extractId = (data: { 
      cloudaicompanionProject?: string | { id: string }; 
      response?: { cloudaicompanionProject?: string | { id: string } } 
    }) => {
      const direct = data.cloudaicompanionProject;
      if (typeof direct === 'string' && direct.trim()) {
        return direct.trim();
      }
      const nested = data.response?.cloudaicompanionProject;
      if (typeof nested === 'string' && nested.trim()) {
        return nested.trim();
      }
      if (typeof direct === 'object' && direct?.id) {
        return direct.id.trim();
      }
      const nestedObj = nested as { id?: string } | undefined;
      if (typeof nestedObj === 'object' && typeof nestedObj?.id === 'string') {
        return nestedObj.id.trim();
      }
      return undefined;
    };

    for (const baseEndpoint of CODE_ASSIST_LOAD_ENDPOINTS) {
      try {
        // 1. Try loadCodeAssist
        const loadResp = await fetch(`${baseEndpoint}/v1internal:loadCodeAssist`, {
          method: 'POST',
          headers,
          body: JSON.stringify({ metadata }),
        });

        if (loadResp.ok) {
          const data = (await loadResp.json()) as Parameters<typeof extractId>[0];
          const projectId = extractId(data);
          if (projectId) {
            this.managedProjectId = projectId;
            return this.managedProjectId!;
          }
        }

        // 2. If no project, attempt onboardUser and poll
        const onboardResp = await fetch(`${baseEndpoint}/v1internal:onboardUser`, {
          method: 'POST',
          headers,
          body: JSON.stringify({ metadata }),
        });

        if (onboardResp.ok) {
          for (let attempt = 1; attempt <= ONBOARD_MAX_ATTEMPTS; attempt++) {
            const pollResp = await fetch(`${baseEndpoint}/v1internal:loadCodeAssist`, {
              method: 'POST',
              headers,
              body: JSON.stringify({ metadata }),
            });

            if (pollResp.ok) {
              const data = (await pollResp.json()) as Parameters<typeof extractId>[0];
              const projectId = extractId(data);
              if (projectId) {
                this.managedProjectId = projectId;
                return this.managedProjectId!;
              }
            }
            await new Promise(resolve => setTimeout(resolve, ONBOARD_POLL_DELAY_MS));
          }
        }
      } catch (error) {
        console.error(`Provisioning failed on ${baseEndpoint}:`, error);
      }
    }

    // Ultimate fallback
    return 'gemini-cli-project';
  }

  private *extractEventsFromResponse(obj: object): Generator<GeminiStreamEvent> {
    if (!obj) {
      return;
    }

    const payload = (obj as { response?: { candidates?: unknown[] }; candidates?: unknown[] });
    const candidates = payload.response?.candidates || payload.candidates;

    if (Array.isArray(candidates) && candidates.length > 0) {
      const firstCandidate = candidates[0] as {
        content?: {
          parts?: Array<{
            text?: string;
            // Native Gemini (GenAI SDK) often uses functionCall
            functionCall?: { name: string; args: Record<string, unknown> };
            // Some internal APIs use snake_case
            function_call?: { name: string; args: Record<string, unknown> };
          }>
        }
      };
      
      const parts = firstCandidate.content?.parts;

      if (Array.isArray(parts) && parts.length > 0) {
        for (const part of parts) {
          if (typeof part.text === 'string' && part.text.length > 0) {
            yield { type: 'text', text: part.text };
          }
          
          const fnCall = part.functionCall || part.function_call;
          if (fnCall && fnCall.name) {
            yield {
              type: 'tool_call',
              toolCall: {
                name: fnCall.name,
                args: fnCall.args || {},
                // Embed name in ID to allow recovery in providers (callId format: name:id)
                id: `tool:${fnCall.name}:${(fnCall as any).id || (fnCall as any).call_id || Math.random().toString(36).substring(7)}`,
              }
            };
          }
        }
      }
    }
  }

  async listModels(params: {
    provider: GeminiProviderType;
    apiKey?: string;
    session?: GeminiAuthSession;
  }): Promise<GeminiModelInfo[]> {
    const { GEMINI_MODELS } = await import('../provider/providerModels');
    const staticModels = Object.values(GEMINI_MODELS) as unknown as GeminiModelInfo[];

    if (params.provider === 'gemini-api' && params.apiKey) {
      try {
        const response = await fetch('https://generativelanguage.googleapis.com/v1beta/models', {
          headers: {
            'x-goog-api-key': params.apiKey,
            'Content-Type': 'application/json',
            'User-Agent': 'google-genai-sdk/1.25.0',
          }
        });

        if (response.ok) {
          const data = (await response.json()) as GeminiModelListResponse;
          if (data.models && Array.isArray(data.models)) {
            return data.models
              .filter((m) => m.supportedGenerationMethods?.includes('generateContent'))
              .map((m) => ({
                id: m.name.replace('models/', ''),
                name: m.displayName || m.name,
                description: m.description,
                maxInputTokens: m.inputTokenLimit || 1000000,
                maxOutputTokens: m.outputTokenLimit || 8192,
              }));
          }
        }
      } catch (error) {
        console.error('Failed to fetch dynamic models:', error);
      }
    }

    // Default or fallback for CLI / Error cases
    return staticModels;
  }

  async *streamChatCompletion(params: {
    provider: GeminiProviderType;
    model: string;
    messages: ConvertedGeminiMessages;
    maxTokens?: number;
    temperature?: number;
    apiKey?: string;
    session?: GeminiAuthSession;
    tools?: any[];
    toolConfig?: any;
    abortSignal?: AbortSignal;
  }): AsyncGenerator<GeminiStreamEvent> {
    if (params.provider === 'gemini-api' && params.apiKey) {
      yield* this.streamAIStudio(params);
    } else if (params.provider === 'gemini-cli' && params.session) {
      yield* this.streamGeminiCLI(params);
    } else {
      throw new Error(`Missing credentials for provider ${params.provider}`);
    }
  }

  private async *streamAIStudio(params: {
    model: string;
    messages: ConvertedGeminiMessages;
    apiKey: string;
    maxTokens?: number;
    temperature?: number;
    tools?: any[];
    toolConfig?: any;
    abortSignal?: AbortSignal;
  }): AsyncGenerator<GeminiStreamEvent> {
    const ai = this.getAIStudioClient(params.apiKey);
    
    const responseStream = await ai.models.generateContentStream({
      model: params.model,
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      contents: params.messages.contents as any,
      config: {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        systemInstruction: params.messages.systemInstruction as any,
        maxOutputTokens: params.maxTokens,
        temperature: params.temperature,
        tools: params.tools,
        toolConfig: params.toolConfig,
        abortSignal: params.abortSignal,
      }
    });

    for await (const chunk of responseStream) {
      // Use the generic extractor for consistency, even for SDK chunks
      yield* this.extractEventsFromResponse(chunk as any);
    }
  }

  private async *streamGeminiCLI(params: {
    model: string;
    messages: ConvertedGeminiMessages;
    session: GeminiAuthSession;
    maxTokens?: number;
    temperature?: number;
    tools?: any[];
    toolConfig?: any;
    abortSignal?: AbortSignal;
  }): AsyncGenerator<GeminiStreamEvent> {
    const projectId = await this.getManagedProjectId(params.session);
    const url = `${GEMINI_CLI_BASE}/v1internal:streamGenerateContent?alt=sse`;
    
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${params.session.accessToken}`,
      'User-Agent': `GeminiCLI/0.38.1/${params.model} (linux; x64; terminal) google-api-nodejs-client/9.15.1`,
      'x-goog-api-client': 'gl-node/24.13.0',
      'Accept': '*/*'
    };

    const payload = {
      contents: params.messages.contents,
      systemInstruction: params.messages.systemInstruction,
      generationConfig: {
        temperature: params.temperature ?? 0.9,
        maxOutputTokens: params.maxTokens ?? 2048,
      },
      tools: params.tools,
      toolConfig: params.toolConfig,
    };

    const body = {
      project: projectId,
      model: params.model,
      request: payload,
    };

    let retryCount = 0;
    while (retryCount < MAX_STREAM_RETRIES) {
      try {
        const response = await fetch(url, {
          method: 'POST',
          headers,
          body: JSON.stringify(body),
          signal: params.abortSignal,
        });

        if (!response.ok) {
          const errorText = await response.text();
          throw new Error(`Gemini CLI API error: ${response.status} ${errorText}`);
        }

        const reader = response.body?.getReader();
        if (!reader) {
          throw new Error('No response body');
        }

        const decoder = new TextDecoder();
        let buffer = '';

        while (true) {
          const { done, value } = await reader.read();
          if (done) {
            break;
          }

          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split('\n');
          buffer = lines.pop() || '';

          for (const line of lines) {
            if (line.trim() === '') {
              continue;
            }
            
            let data = line;
            if (line.startsWith('data: ')) {
              data = line.slice(6).trim();
            }

            if (data === '[DONE]') {
              continue;
            }
            
            try {
              const parsed = JSON.parse(data);
              yield* this.extractEventsFromResponse(parsed);
            } catch {
              // Ignore partial or non-JSON lines
            }
          }
        }
        return;
      } catch (error: unknown) {
        if (params.abortSignal?.aborted) {
          throw error;
        }
        retryCount++;
        if (retryCount >= MAX_STREAM_RETRIES) {
          throw error;
        }
        await new Promise(resolve => setTimeout(resolve, INITIAL_RETRY_DELAY_MS * retryCount));
      }
    }
  }
}

export const geminiClient = new GeminiClient();
