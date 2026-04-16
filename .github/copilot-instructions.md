# Project Guidelines

## Code Style

- **Language**: TypeScript with strict mode enabled
- **Formatting**: Use Prettier (`npm run format`)
- **Linting**: ESLint with `@stylistic/eslint-plugin` (`npm run lint`)
- **Example patterns**: See `src/auth/authGemini.ts` for OAuth flow patterns, `src/provider/provider.ts` for provider implementation

## Architecture

| Component | Files | Purpose |
|-----------|-------|---------|
| **Provider** | `src/provider/*.ts` | Implements `LanguageModelChatProvider` for VS Code Copilot |
| **Auth** | `src/auth/*.ts` | OAuth2 with PKCE for CLI, API key for AI Studio |
| **Client** | `src/client/geminiClient.ts` | Gemini API calls, model fetching |
| **Extension** | `src/extension.ts` | Entry point, registers providers and commands |

Two providers: `gemini-cli` (OAuth) and `gemini-api` (API Key).

## Build and Test

| Command | Purpose |
|---------|---------|
| `npm run build` | Build extension with esbuild |
| `npm run watch` | Watch mode for development |
| `npm run lint` | Run ESLint |
| `npm run format` | Format with Prettier |
| `npm run package` | Create .vsix for installation |

## Conventions

- Error handling: Use `runWithUiError()` from `src/extension/uiError.ts` to wrap async tasks
- Provider cancellation: Handle via `isAbortError()` from VS Code API
- Credentials: Use VS Code `SecretStorage` for secure storage (`src/auth/authCredentials.ts`)
- Two-factor auth: OAuth with PKCE flow for Gemini CLI (`src/auth/authGemini.ts`)
