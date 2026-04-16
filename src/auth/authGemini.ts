import * as vscode from 'vscode';
import {OAuth2Client} from 'google-auth-library';
import * as crypto from 'crypto';
import * as http from 'http';
import {
  GEMINI_OAUTH_CLIENT_ID,
  GEMINI_OAUTH_CLIENT_SECRET,
  GEMINI_OAUTH_REDIRECT_URI,
  GEMINI_OAUTH_SCOPE,
} from './authConstants';
import {loadCredentials, saveCredentials, clearCredentials} from './authCredentials';
import type {GeminiCredentials, GeminiAuthSession} from '../types';
import {CodeChallengeMethod} from 'google-auth-library';

// Aktif sunucuları takip et
const activeServers = new Map<string, {server: http.Server; port: number}>();

// PKCE için verifier ve challenge üret
function generatePkcePair(): {verifier: string; challenge: string} {
  const verifier = crypto.randomBytes(64).toString('base64url');
  const challenge = crypto
    .createHash('sha256')
    .update(verifier)
    .digest('base64url');
  return {verifier, challenge};
}

// Rastgele state üret
function generateState(): string {
  return crypto.randomUUID();
}


export class GeminiAuthManager {
  private secretStorage: vscode.SecretStorage | undefined;
  private credentials: GeminiCredentials | null = null;
  private oauthClient: OAuth2Client;

  constructor() {
    this.oauthClient = new OAuth2Client({
      clientId: GEMINI_OAUTH_CLIENT_ID,
      clientSecret: GEMINI_OAUTH_CLIENT_SECRET,
    });
  }

  setSecretStorage(storage: vscode.SecretStorage): void {
    this.secretStorage = storage;
  }

  async loadSession(): Promise<void> {
    this.credentials = await loadCredentials(this.secretStorage);
  }

  isLoggedIn(): boolean {
    if (!this.credentials?.accessToken) {
      return false;
    }
    // Expiry kontrolü
    if (this.credentials.expiry && this.credentials.expiry < Date.now()) {
      return false;
    }
    return true;
  }

  async getSession(): Promise<GeminiAuthSession> {
    if (!this.isLoggedIn()) {
      throw new Error('Not logged in. Use Gemini Copilot: Login.');
    }

    return {
      accessToken: this.credentials!.accessToken,
      refreshToken: this.credentials!.refreshToken,
      email: this.credentials!.email,
    };
  }

  getApiKey(): string | undefined {
    const config = vscode.workspace.getConfiguration('gemini');
    return config.get<string>('apiKey');
  }

  getProviderType(): 'gemini-cli' | 'gemini-api' {
    const config = vscode.workspace.getConfiguration('gemini');
    return config.get<'gemini-cli' | 'gemini-api'>('provider') || 'gemini-cli';
  }


  async loginInteractive(): Promise<void> {
    this.getSecretStorage();

    // Credentials'ı yeniden yükle (güncel durumu kontrol et)
    await this.loadSession();
    
    // Önceden logged in mi kontrol et
    if (this.isLoggedIn()) {
      vscode.window.showInformationMessage('✅ Zaten Gemini ile giriş yapılmış!');
    }

    // Credentials'ı sıfırla - fresh login başlıyor
    this.credentials = null;

    // Port kontrolü ve sunucu başlatma
    const port = 44163;
    const redirectUri = GEMINI_OAUTH_REDIRECT_URI;

    // PKCE çifti oluştur
    const {verifier, challenge} = generatePkcePair();
    const state = generateState();
    this.oauthClient.redirectUri = redirectUri;
    // Auth URL oluştur
    const authUrl = this.oauthClient.generateAuthUrl({
      access_type: 'offline',
      scope: GEMINI_OAUTH_SCOPE,
      code_challenge_method: CodeChallengeMethod.S256,
      code_challenge: challenge,
      state: state,
    });

    // Callback sunucusunu başlat (await etme - sadece başlat)
    this.startCallbackServer(port, redirectUri, verifier).catch(err => {
      console.error('OAuth callback server error:', err);
    });

    // Tarayıcıda auth URL'i aç
    await vscode.env.openExternal(vscode.Uri.parse(authUrl));

    // Kullanıcıdan tamamlamasını bekle
    await vscode.window.withProgress(
      {
        location: vscode.ProgressLocation.Notification,
        title: 'Gemini Copilot login in progress',
        cancellable: true,
      },
      async (progress, token) => {
        // Timeout ile bekle (5 dakika)
        const timeoutMs = 5 * 60 * 1000;
        const startTime = Date.now();
        
        while (!this.isLoggedIn() && !token.isCancellationRequested && Date.now() - startTime < timeoutMs) {
          progress.report({message: 'Tarayıcıda Google ile giriş yapın... (kalan süre: ' + Math.max(0, Math.ceil((timeoutMs - (Date.now() - startTime)) / 1000)) + 's)'});
          await new Promise(resolve => setTimeout(resolve, 1000));
        }
        
        if (!this.isLoggedIn()) {
          throw new Error('Login timeout or cancelled');
        }
      },
    );

  }

  private async startCallbackServer(
    port: number,
    redirectUri: string,
    verifier: string,
  ): Promise<void> {
    const provider = 'gemini-oauth';
    const timeoutMs = 5 * 60 * 1000; // 5 dakika timeout
    
    // Önceki sunucuyu kapat
    if (activeServers.has(provider)) {
      const {server} = activeServers.get(provider)!;
      server.close();
    }

    return new Promise((resolve, reject) => {
      let callbackResolved = false;
      
      // Timeout ile sunucuyu kapat
      const timeout = setTimeout(() => {
        if (!callbackResolved) {
          callbackResolved = true;
          server.close();
          activeServers.delete(provider);
          reject(new Error('OAuth timeout - no callback received'));
        }
      }, timeoutMs);
      
      const server = http.createServer(async (req, res) => {
        try {
          const url = new URL(req.url || '', redirectUri);
          const code = url.searchParams.get('code');
          const errorParam = url.searchParams.get('error');

          if (code) {
            // Token'ları al
            const tokens = await this.oauthClient.getToken({
              code: code,
              codeVerifier: verifier,
            });

            if (tokens.tokens) {
              // Credentials kaydet
              const credentials: GeminiCredentials = {
                accessToken: tokens.tokens.access_token || '',
                refreshToken: tokens.tokens.refresh_token || '',
                expiry: tokens.tokens.expiry_date || undefined,
              };

              await saveCredentials(this.secretStorage, credentials);
              this.credentials = credentials;

              // 302 redirect to Gemini success page
              res.writeHead(302, {
                Location: 'https://developers.google.com/gemini-code-assist/auth/auth_success_gemini?hl=tr'
              });
              res.end();
              
              // Callback başarılı - promise'u çöz
              callbackResolved = true;
              clearTimeout(timeout);
              resolve();
            } else {
              res.writeHead(500);
              res.end('Token not received');
              callbackResolved = true;
              clearTimeout(timeout);
              resolve();
            }
          } else if (errorParam) {
            res.writeHead(400);
            res.end(`Error: ${errorParam}`);
            callbackResolved = true;
            clearTimeout(timeout);
            resolve();
          }
        } catch (error) {
          res.writeHead(500);
          res.end(`Server error: ${error}`);
          callbackResolved = true;
          clearTimeout(timeout);
          resolve();
        } finally {
          server.close();
          activeServers.delete(provider);
        }
      });

      server.on('error', (err: { name: string; message: string; code?: string }) => {
        if (!callbackResolved) {
          clearTimeout(timeout);
          if (err.code === 'EADDRINUSE') {
            reject(new Error(`Port ${port} is already in use`));
          } else {
            reject(err);
          }
        }
      });

      server.listen(port, '0.0.0.0', () => {
        activeServers.set(provider, {server, port});
        vscode.window.showInformationMessage(`OAuth server started on port ${port}`);
      });
    });
  }

  async logout(): Promise<void> {
    await clearCredentials(this.secretStorage);
    this.credentials = null;
  }

  private getSecretStorage(): void {
    if (!this.secretStorage) {
      throw new Error('Secret storage not set. Call setSecretStorage first.');
    }
  }
}
