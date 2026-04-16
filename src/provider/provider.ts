import * as vscode from 'vscode';
import {GeminiAuthManager} from '../auth/authGemini';
import {convertMessages} from './providerMessageConverter';
import {resolveModelId} from './providerModels';
import {
  isAbortError,
  resolveMaxTokens,
  resolveTemperature,
} from './providerOptions';
import {geminiClient, GeminiProviderType} from '../client/geminiClient';

export class GeminiLanguageModelChatProvider
  implements vscode.LanguageModelChatProvider
{
  constructor(
    private readonly auth: GeminiAuthManager,
    private readonly providerType: GeminiProviderType,
  ) {}

  async provideLanguageModelChatInformation(
    options: vscode.PrepareLanguageModelChatModelOptions,
    token: vscode.CancellationToken,
  ): Promise<vscode.LanguageModelChatInformation[]> {
    if (token.isCancellationRequested) {
      return [];
    }

    try {
      const apiKey = this.auth.getApiKey();
      const models = await geminiClient.listModels({ provider: this.providerType, apiKey });
      
      return models.map(model => ({
        // Use a unique ID by prefixing it with the provider type to prevent collisions in VS Code
        id: `${this.providerType}:${model.id}`,
        name: model.name,
        family: 'Gemini',
        vendor: this.providerType === 'gemini-cli' ? 'Google Gemini (CLI)' : 'Google Gemini (API Studio)', 
        version: 'latest',
        detail: this.providerType === 'gemini-cli' 
          ? 'Google Gemini Model (via CLI/OAuth)'
          : 'Google Gemini Model (via AI Studio/API Key)',
        maxInputTokens: model.maxInputTokens,
        maxOutputTokens: model.maxOutputTokens,
        capabilities: {
          toolCalling: true,
          imageInput: true,
        },
      }));
    } catch (error) {
      console.error('Error fetching models:', error);
      return [];
    }
  }

  async provideLanguageModelChatResponse(
    model: vscode.LanguageModelChatInformation,
    messages: readonly vscode.LanguageModelChatRequestMessage[],
    options: vscode.ProvideLanguageModelChatResponseOptions,
    progress: vscode.Progress<vscode.LanguageModelResponsePart>,
    token: vscode.CancellationToken,
  ): Promise<void> {
    try {
      await this.doProvideLanguageModelChatResponse(
        model, messages, options, progress, token,
      );
    } catch (error) {
      if (isAbortError(error, token)) {
        return;
      }
      const message = error instanceof Error ? error.message : String(error);
      progress.report(new vscode.LanguageModelTextPart(
        `**Gemini Copilot error:** ${message}`,
      ));
    }
  }

  private async doProvideLanguageModelChatResponse(
    model: vscode.LanguageModelChatInformation,
    messages: readonly vscode.LanguageModelChatRequestMessage[],
    options: vscode.ProvideLanguageModelChatResponseOptions,
    progress: vscode.Progress<vscode.LanguageModelResponsePart>,
    token: vscode.CancellationToken,
  ): Promise<void> {
    const provider = this.providerType;
    
    if (provider === 'gemini-cli') {
      await this.ensureLoggedIn();
    } else if (provider === 'gemini-api') {
      await this.ensureApiKeySet();
    }

    const session = provider === 'gemini-cli' ? await this.auth.getSession() : undefined;
    const apiKey = provider === 'gemini-api' ? this.auth.getApiKey() : undefined;

    // Remove the provider prefix from the model ID before passing it to the client
    const cleanModelId = model.id.includes(':') ? model.id.split(':')[1] : model.id;
    const modelId = resolveModelId(cleanModelId);
    const convertedMessages = convertMessages(messages);

    const abortController = new AbortController();
    const cancellationSubscription = token.onCancellationRequested(() =>
      abortController.abort(),
    );

    const tools = this.convertTools(options.tools);
    const toolConfig = this.buildFunctionCallingConfig(options.toolMode ?? vscode.LanguageModelChatToolMode.Auto, options.tools);

    try {
      const stream = geminiClient.streamChatCompletion({
        provider,
        model: modelId,
        messages: convertedMessages,
        maxTokens: resolveMaxTokens(model, options.modelOptions),
        temperature: resolveTemperature(options.modelOptions),
        tools,
        toolConfig,
        apiKey,
        session,
        abortSignal: abortController.signal,
      });

      for await (const chunk of stream) {
        if (token.isCancellationRequested) {
          break;
        }

        if (chunk.type === 'text') {
          progress.report(new vscode.LanguageModelTextPart(chunk.text));
        } else if (chunk.type === 'tool_call') {
          progress.report(new vscode.LanguageModelToolCallPart(
            chunk.toolCall.id, 
            chunk.toolCall.name, 
            chunk.toolCall.args
          ));
        }
      }
    } catch (error) {
      if (!isAbortError(error, token)) {
        throw error;
      }
    } finally {
      cancellationSubscription.dispose();
    }
  }

  provideTokenCount(
    model: vscode.LanguageModelChatInformation,
    text: string | vscode.LanguageModelChatRequestMessage,
    token: vscode.CancellationToken,
  ): Promise<number> {
    if (token.isCancellationRequested) {
      return Promise.resolve(0);
    }

    if (typeof text === 'string') {
      return Promise.resolve(Math.min(Math.ceil(text.length / 4), model.maxInputTokens));
    }

    return Promise.resolve(0);
  }

  private convertTools(tools: readonly vscode.LanguageModelChatTool[] | undefined): any[] | undefined {
    if (!tools || tools.length === 0) {
      return undefined;
    }

    return [{
      functionDeclarations: tools.map(tool => ({
        name: this.sanitizeToolName(tool.name),
        description: tool.description,
        parametersJsonSchema: tool.inputSchema,
      }))
    }];
  }

  private buildFunctionCallingConfig(mode: vscode.LanguageModelChatToolMode, tools: readonly vscode.LanguageModelChatTool[] | undefined): any | undefined {
    if (!tools || tools.length === 0) {
      return undefined;
    }

    if (mode === vscode.LanguageModelChatToolMode.Required) {
      return {
        mode: 'ANY', // Maps to FunctionCallingConfigMode.ANY in Gemini
        allowedFunctionNames: tools.map(t => this.sanitizeToolName(t.name))
      };
    }

    // Default is AUTO
    return undefined;
  }

  private sanitizeToolName(name: string | undefined | null): string {
    if (!name || typeof name !== 'string') {
      return 'unknown_tool';
    }
    // Gemini tool names must match [a-zA-Z0-9_.-]+ and be <= 64 chars
    return name.replace(/[^a-zA-Z0-9_.-]/g, '_').slice(0, 64);
  }

  private async ensureLoggedIn(): Promise<void> {
    if (this.auth.isLoggedIn()) {
      return;
    }

    const action = await vscode.window.showInformationMessage(
      'Gemini CLI provider needs login before it can respond.',
      'Login now',
      'Manage',
    );

    if (action === 'Login now') {
      await vscode.commands.executeCommand('gemini-copilot.login');
    }

    if (action === 'Manage') {
      await vscode.commands.executeCommand('gemini-copilot.manage');
    }

    if (!this.auth.isLoggedIn()) {
      throw new Error('Not logged in. Use Gemini Copilot: Login.');
    }
  }

  private async ensureApiKeySet(): Promise<void> {
    const apiKey = this.auth.getApiKey();
    if (apiKey) {
      return;
    }

    const action = await vscode.window.showInformationMessage(
      'Gemini API provider needs an API Key. Please set it in settings.',
      'Set API Key',
      'Manage',
    );

    if (action === 'Set API Key') {
      await vscode.commands.executeCommand('gemini-copilot.authenticate');
    }

    if (action === 'Manage') {
      await vscode.commands.executeCommand('gemini-copilot.manage');
    }

    if (!this.auth.getApiKey()) {
      throw new Error('API Key not set. Use Gemini Copilot: Set API Key.');
    }
  }
}

