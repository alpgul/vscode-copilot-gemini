import * as vscode from 'vscode';
import {DEFAULT_SYSTEM_PROMPT} from './providerModels';

export interface GeminiPart {
  text?: string;
  inlineData?: {
    mimeType: string;
    data: string;
  };
  functionCall?: {
    name: string;
    args: Record<string, unknown>;
  };
  functionResponse?: {
    name: string;
    response: Record<string, unknown>;
  };
  thought?: boolean;
}

export interface GeminiContent {
  role: 'user' | 'model';
  parts: GeminiPart[];
}

export interface ConvertedGeminiMessages {
  systemInstruction?: GeminiContent;
  contents: GeminiContent[];
}

export function convertMessages(
  messages: readonly vscode.LanguageModelChatRequestMessage[],
): ConvertedGeminiMessages {
  const result: ConvertedGeminiMessages = {
    contents: [],
  };

  const systemParts: GeminiPart[] = [];

  for (const message of messages) {
    const roleText = String(message.role).toLowerCase();
    
    if (message.role === vscode.LanguageModelChatMessageRole.System || roleText === 'system') {
      for (const part of message.content) {
        const converted = convertPart(part); // System parts are essentially text
        if (converted) {
          systemParts.push(converted);
        }
      }
      continue;
    }

    const role: 'user' | 'model' = (message.role === vscode.LanguageModelChatMessageRole.Assistant || roleText === 'assistant' || roleText === 'model') ? 'model' : 'user';
    const parts: GeminiPart[] = [];

    for (const part of message.content) {
      const converted = convertPart(part);
      if (converted) {
        parts.push(converted);
      }
    }

    if (parts.length > 0) {
      result.contents.push({ role, parts });
    }
  }

  if (systemParts.length > 0) {
    result.systemInstruction = { role: 'user', parts: systemParts };
  } else {
    // Fallback to default system prompt if none provided
    result.systemInstruction = { 
      role: 'user', 
      parts: [{ text: DEFAULT_SYSTEM_PROMPT }] 
    };
  }

  return result;
}

function convertPart(part: vscode.LanguageModelChatRequestMessagePart): GeminiPart | undefined {
  if (part instanceof vscode.LanguageModelTextPart) {
    return { text: part.value };
  }
  
  if (part instanceof vscode.LanguageModelThinkingPart) {
    return { text: Array.isArray(part.value) ? part.value.join('') : part.value, thought: true };
  }

  if (part instanceof vscode.LanguageModelDataPart) {
    const mimeType = normalizeMimeType(part.mimeType);
    if (mimeType.startsWith('image/')) {
       return {
        inlineData: {
          mimeType,
          data: Buffer.from(part.data).toString('base64'),
        }
      };
    }
    // For non-image data, we try to treat it as text if it's text-like
    if (mimeType.startsWith('text/') || mimeType === 'application/json') {
      return { text: Buffer.from(part.data).toString('utf-8') };
    }
  }

  if (part instanceof vscode.LanguageModelToolCallPart) {
    return {
      functionCall: {
        name: sanitizeToolName(part.name),
        args: part.input as Record<string, unknown>,
      }
    };
  }

  // Handle both standard and proposed tool result parts
  const isResultPart = part instanceof vscode.LanguageModelToolResultPart || 
    (part.constructor && part.constructor.name === 'LanguageModelToolResultPart2');

  if (isResultPart) {
    const resultPart = part as vscode.LanguageModelToolResultPart;
    // Tool result is complex in VS Code, but for Gemini we usually just need the result payload.
    // VS Code allows multiple parts in content, but we'll simplified it.
    let resultValue = '';
    if (Array.isArray(resultPart.content)) {
      for (const subPart of resultPart.content) {
        if (subPart instanceof vscode.LanguageModelTextPart) {
          resultValue += subPart.value;
        }
      }
    }
    
    let response: Record<string, unknown>;
    try {
      response = JSON.parse(resultValue);
    } catch {
      response = { result: resultValue };
    }

    // Recover name from callId if direct name is missing
    let name = (resultPart as any).name;
    if (!name && resultPart.callId) {
      name = parseToolNameFromCallId(resultPart.callId);
    }

    return {
      functionResponse: {
        name: sanitizeToolName(name),
        response
      }
    };
  }

  return undefined;
}

function normalizeMimeType(mimeType: string): string {
  if (!mimeType) {
    return 'application/octet-stream';
  }
  const lowered = mimeType.toLowerCase();
  
  // Basic normalization
  if (lowered === 'image/jpg') {
    return 'image/jpeg';
  }
  
  return lowered;
}

function sanitizeToolName(name: string | undefined | null): string {
  if (!name || typeof name !== 'string') {
    return 'unknown_tool';
  }
  // Gemini tool names must match [a-zA-Z0-9_.-]+ and be <= 64 chars
  return name.replace(/[^a-zA-Z0-9_.-]/g, '_').slice(0, 64);
}

function parseToolNameFromCallId(callId: string): string | undefined {
  if (callId.startsWith('tool:')) {
    const parts = callId.split(':');
    if (parts.length >= 2) {
      return parts[1];
    }
  }
  return undefined;
}