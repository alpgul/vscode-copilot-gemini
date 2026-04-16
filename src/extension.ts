import * as vscode from 'vscode';
import {GeminiAuthManager} from './auth/authGemini';
import {GeminiLanguageModelChatProvider} from './provider/provider';
import {geminiClient} from './client/geminiClient';
import {runWithUiError} from './extension/uiError';

const authManager = new GeminiAuthManager();

export async function activate(context: vscode.ExtensionContext): Promise<void> {
  try {
    console.log('[Gemini Copilot] Activating extension...');
    
    authManager.setSecretStorage(context.secrets);
    await authManager.loadSession();

    const cliProvider = new GeminiLanguageModelChatProvider(authManager, 'gemini-cli');
    const apiProvider = new GeminiLanguageModelChatProvider(authManager, 'gemini-api');
    
    // Register both providers
    context.subscriptions.push(
      vscode.lm.registerLanguageModelChatProvider('gemini-cli', cliProvider),
      vscode.lm.registerLanguageModelChatProvider('gemini-api', apiProvider),
    );

    const commands: Array<[string, (...args: unknown[]) => Promise<void>]> = [
      ['gemini-copilot.login', login],
      ['gemini-copilot.authenticate', setApiKey],
      ['gemini-copilot.logout', logout],
      ['gemini-copilot.manage', manage],
    ];

    for (const [command, handler] of commands) {
      context.subscriptions.push(vscode.commands.registerCommand(command, handler));
    }

    console.log('[Gemini Copilot] Extension activated successfully');
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error('[Gemini Copilot] Activation failed:', message);
    vscode.window.showErrorMessage(`Gemini Copilot activation failed: ${message}`);
    throw error;
  }
}

export function deactivate(): void {
  geminiClient.reset();
}

async function login(): Promise<void> {
  return runWithUiError('Login', async () => {
    if (authManager.isLoggedIn()) {
      const action = await vscode.window.showInformationMessage('ℹ️ Already logged in to Gemini CLI!', 'Relogin');
      if (action !== 'Relogin') {
        return;
      }
    }
    
    try {
      await authManager.loginInteractive();
      geminiClient.reset();
      vscode.window.showInformationMessage('✅ Successfully logged in to Gemini CLI!');
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      vscode.window.showErrorMessage(`❌ Login failed: ${message}`);
      throw error;
    }
  });
}

async function setApiKey(): Promise<void> {
  return runWithUiError('Set API Key', async () => {
    const currentKey = authManager.getApiKey();
    const apiKey = await vscode.window.showInputBox({
      title: 'Gemini API Key',
      prompt: 'Enter your Google AI Studio SDK Key',
      value: currentKey,
      ignoreFocusOut: true,
      password: true,
    });

    if (apiKey !== undefined) {
      const config = vscode.workspace.getConfiguration('gemini');
      await config.update('apiKey', apiKey, vscode.ConfigurationTarget.Global);
      vscode.window.showInformationMessage('✅ Gemini API Key updated.');
    }
  });
}

async function logout(): Promise<void> {
  return runWithUiError('Logout', async () => {
    const provider = authManager.getProviderType();
    if (provider === 'gemini-cli') {
      await authManager.logout();
    } else {
      const config = vscode.workspace.getConfiguration('gemini');
      await config.update('apiKey', '', vscode.ConfigurationTarget.Global);
    }
    geminiClient.reset();
    vscode.window.showInformationMessage(`Logged out from ${provider}.`);
  });
}

async function manage(): Promise<void> {
  const provider = authManager.getProviderType();
  const isLoggedIn = authManager.isLoggedIn();
  const hasApiKey = !!authManager.getApiKey();

  const selection = await vscode.window.showQuickPick(
    [
      {
        label: 'Switch Provider',
        description: `Current: ${provider}`,
      },
      {
        label: 'Login (CLI)',
        description: isLoggedIn ? 'Active' : 'OAuth flow',
      },
      {
        label: 'Set API Key (API)',
        description: hasApiKey ? 'Key is set' : 'Not set',
      },
      {
        label: 'Logout / Clear',
        description: 'Clear current credentials',
      },
    ],
    {
      placeHolder: 'Manage Gemini Copilot',
    },
  );

  if (!selection) {
    return;
  }

  switch (selection.label) {
    case 'Switch Provider': {
      const newProvider = await vscode.window.showQuickPick(['gemini-cli', 'gemini-api'], { title: 'Select Gemini Provider' });
      if (newProvider) {
        const config = vscode.workspace.getConfiguration('gemini');
        await config.update('provider', newProvider, vscode.ConfigurationTarget.Global);
        vscode.window.showInformationMessage(`✅ Provider switched to ${newProvider}`);
      }
      break;
    }
    case 'Login (CLI)':
      await login();
      break;
    case 'Set API Key (API)':
      await setApiKey();
      break;
    case 'Logout / Clear':
      await logout();
      break;
  }
}

