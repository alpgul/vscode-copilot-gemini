# vscode-copilot-gemini

Integrate Google Gemini AI models into VS Code Copilot chat with OAuth authentication.

## Features

- **Gemini CLI Integration**: Use Gemini CLI with OAuth authentication.
- **Gemini API (AI Studio) Integration**: Use Gemini API (AI Studio) with API Key.
- **Configurable Provider**: Easily switch between Gemini CLI and Gemini API.
- **API Key Management**: Securely set and manage your Gemini API Key.
- **Project ID Support**: Optionally configure a GCP Project ID for Gemini CLI.

## Installation

1. **Install from VS Code Marketplace**: (Once published)
   Search for "Gemini Copilot" in the VS Code Extensions view and install it.

2. **Manual Installation**:
   - Clone the repository: `git clone https://github.com/alpgul/vscode-copilot-gemini.git`
   - Navigate to the project directory: `cd vscode-copilot-gemini`
   - Install dependencies: `npm install`
   - Build the extension: `npm run build`
   - Package the extension: `vsce package`
   - Install the `.vsix` file in VS Code.

## Usage

### Setting up Gemini Provider

You can choose between "Gemini CLI" (OAuth authentication) or "Gemini API (AI Studio)" (API Key authentication).

1. Open VS Code Settings (`Ctrl+,` or `Cmd+,`).
2. Search for "Gemini Copilot".
3. Select your preferred `Gemini provider`.

### Authenticating with Gemini CLI (OAuth)

1. Set `Gemini provider` to `gemini-cli` in VS Code Settings.
2. Open the Command Palette (`Ctrl+Shift+P` or `Cmd+Shift+P`).
3. Search for "Gemini Copilot: Login (CLI)" and execute it.
4. Follow the instructions to authenticate via OAuth.
5. Optionally, set your `GCP Project ID` in VS Code Settings for Gemini CLI.

### Authenticating with Gemini API (AI Studio)

1. Set `Gemini provider` to `gemini-api` in VS Code Settings.
2. Open the Command Palette (`Ctrl+Shift+P` or `Cmd+Shift+P`).
3. Search for "Gemini Copilot: Set API Key (API)" and execute it.
4. Enter your Gemini API Key when prompted.

## Development

- **Linting**: `npm run lint`
- **Formatting**: `npm run format`
- **Building**: `npm run build`
- **Watching for changes**: `npm run watch`
- **Packaging**: `npm run package`

## Contributing

Please read [CONTRIBUTING.md](CONTRIBUTING.md) for details on our code of conduct, and the process for submitting pull requests to us. (Note: This file does not exist yet, but it's good practice to mention it.)

## License

This project is licensed under the MIT License - see the [LICENSE](LICENSE) file for details.

## Acknowledgments

- [VS Code Extension API](https://code.visualstudio.com/api)
- [Google Gemini API](https://ai.google.dev/models/gemini)
