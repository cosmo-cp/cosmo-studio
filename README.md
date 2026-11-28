# Cosmo Studio

Cosmo Studio is a local-first AI workspace and chat application for Windows, macOS, and Linux. Bring your own AI providers or run local models, organize your projects, and keep your conversations and data on your own device.

## What You Can Do

- **Use Your Favorite AI Models:** Connect API keys from OpenAI, Anthropic, Google (Gemini), xAI, Groq, Mistral AI, DeepSeek, Moonshot, Perplexity, Cohere, HuggingFace, Together AI, Fireworks AI, Baseten, or any custom OpenAI-compatible endpoint—or run models offline with Ollama and LM Studio.
- **Chat with Rich Formatting:** Enjoy a clean chat interface with Markdown, syntax-highlighted code blocks, math equations, diagrams, and quick slash commands. Your chat history stays saved locally on your device.
- **Work with Your Folders:** Link local workspaces so AI assistants can work alongside your projects and files.
- **Customize Personas & Skills:** Shape how your assistant responds using custom personas and reusable skills.
- **Connect Coding Agents & Tools:** Add coding agents and external tool integrations to expand what Cosmo Studio can do for you.
- **Search the Web:** Enable web search when you want responses backed by up-to-date information.
- **Built-in Guardrails:** Protect your chats with local safeguards that help detect prompt injection, prevent prompt leakage, and redact sensitive details like personal data and secrets.
- **Tasks & Workflows (Optional):** Turn on experimental Tasks and Workflows in Settings to run background tasks and build multi-step visual workflows.
- **Light & Dark Themes:** Switch effortlessly between light and dark appearance modes.

## Repository workspaces

Cosmo Studio shares one interface and backend across an Electron desktop app and a local HTTP service. Each workspace README explains its role and how it connects to the rest of the project.

| Workspace | Role |
| --- | --- |
| [Cosmo Desktop](apps/cosmo-desktop/README.md) | Electron app, native integrations, and packaging |
| [Cosmo HTTP](apps/cosmo-http/README.md) | Local HTTP service and browser hosting |
| [Cosmo Web](apps/cosmo-web/README.md) | Shared user interface |
| [Backend Common](packages/backend-common/README.md) | Shared API controllers and execution services |
| [Contracts](packages/contracts/README.md) | Shared API types and browser HTTP clients |
| [Core](packages/core/README.md) | Domain logic, local persistence, and AI provider integration |
| [Guardrails](packages/guardrails/README.md) | Prompt and sensitive data safeguards |

## Development setup

After installing dependencies with `pnpm install`, follow the [desktop setup](apps/cosmo-desktop/README.md#run-and-package) or [HTTP setup](apps/cosmo-http/README.md#run-locally) for app-specific environment configuration and launch commands. Configure model provider credentials in the app.

## Download & Resources

- **Download:** [cosmocp.com/download](https://cosmocp.com/download)
- **Documentation:** [cosmocp.com/docs/home](https://cosmocp.com/docs/home)
- **Privacy & Data:** [cosmocp.com/docs/privacy-and-data](https://cosmocp.com/docs/privacy-and-data)
- **Release Notes:** [cosmocp.com/docs/release-notes](https://cosmocp.com/docs/release-notes)
- **Report an Issue:** [GitHub Issues](https://github.com/cosmo-cp/cosmo-studio/issues)

## License

This project is licensed under the [AGPL license](LICENSE).
