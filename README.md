# Cosmo Studio

[![Total GitHub release downloads](https://img.shields.io/github/downloads/cosmo-cp/cosmo-studio/total)](https://github.com/cosmo-cp/cosmo-studio/releases)

Cosmo Studio is a local-first AI workspace and chat application for Windows, macOS, and Linux. Bring your own AI providers or run local models, organize your projects, and keep your conversations and data on your own device.

## What You Can Do

- **Use Your Favorite AI Models:** Connect API keys from OpenAI, Anthropic, Amazon Bedrock, Google (Gemini), xAI, Groq, Mistral AI, DeepSeek, Moonshot, Perplexity, Cohere, HuggingFace, Together AI, Fireworks AI, Baseten, or any custom OpenAI-compatible endpoint—or run models offline with Ollama and LM Studio.
- **Power Mode:** Open up to four conversations side by side, stacked, or in a grid. Add fresh chats or pick from history, and return to your saved layout.
- **Chat with Rich Formatting:** Enjoy a clean chat interface with Markdown, syntax-highlighted code blocks, math equations, diagrams, and quick slash commands. Your chat history stays saved locally on your device.
- **Work with Your Folders:** Link local workspaces so AI assistants can work alongside your projects and files.
- **Customize Personas & Skills:** Shape how your assistant responds using custom personas and reusable skills.
- **Connect Coding Agents & Tools:** Add coding agents and external tool integrations. Agent turns in Git workspaces show a list of changed files and available line counts below the response.
- **Search the Web:** Enable web search when you want responses backed by up-to-date information.
- **Built-in Guardrails:** Protect your chats with local safeguards that help detect prompt injection, prevent prompt leakage, and redact sensitive details like personal data and secrets.
- **Tasks & Workflows (Optional):** Turn on experimental Tasks and Workflows in Settings to run background tasks and build multi-step visual workflows.
- **Light & Dark Themes:** Switch effortlessly between light and dark appearance modes.

## Development setup

From the repository root, enable Corepack and install the workspace dependencies.

```sh
corepack enable
pnpm install
```

Choose how to run Cosmo Studio locally.

- **Desktop:** Follow the [desktop setup](apps/cosmo-desktop/README.md#run-and-package) to configure the Electron app, then run `pnpm run dev:electron`.
- **HTTP:** Run `pnpm run dev:http`, then open `http://localhost:3000`. See the [HTTP setup](apps/cosmo-http/README.md#run-locally) for optional environment settings.

## Download & Resources

- **Download:** [cosmocp.com/download](https://cosmocp.com/download)
- **Documentation:** [cosmocp.com/docs/home](https://cosmocp.com/docs/home)
- **Privacy & Data:** [cosmocp.com/docs/privacy-and-data](https://cosmocp.com/docs/privacy-and-data)
- **Release Notes:** [cosmocp.com/docs/release-notes](https://cosmocp.com/docs/release-notes)
- **Report an Issue:** [GitHub Issues](https://github.com/cosmo-cp/cosmo-studio/issues)

## License

This project is licensed under the [AGPL license](LICENSE).
