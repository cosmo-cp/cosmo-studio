# Cosmo Studio

[![Latest release](https://img.shields.io/github/v/release/cosmo-cp/cosmo-studio)](https://github.com/cosmo-cp/cosmo-studio/releases/latest)
[![Total GitHub release downloads](https://img.shields.io/github/downloads/cosmo-cp/cosmo-studio/total?label=total%20downloads)](https://github.com/cosmo-cp/cosmo-studio/releases)
[![License](https://img.shields.io/github/license/cosmo-cp/cosmo-studio)](LICENSE)
[![Main build status](https://img.shields.io/github/actions/workflow/status/cosmo-cp/cosmo-studio/build_main.yml?branch=main)](https://github.com/cosmo-cp/cosmo-studio/actions/workflows/build_main.yml)
[![GitHub stars](https://img.shields.io/github/stars/cosmo-cp/cosmo-studio?style=flat)](https://github.com/cosmo-cp/cosmo-studio/stargazers)
[![Open issues](https://img.shields.io/github/issues/cosmo-cp/cosmo-studio)](https://github.com/cosmo-cp/cosmo-studio/issues)
[![Open pull requests](https://img.shields.io/github/issues-pr/cosmo-cp/cosmo-studio)](https://github.com/cosmo-cp/cosmo-studio/pulls)
[![Supported platforms](https://img.shields.io/badge/platforms-macOS%20%7C%20Windows%20%7C%20Linux-blue)](https://cosmocp.com/download)
[![Documentation](https://img.shields.io/badge/docs-online-blue)](https://cosmocp.com/docs/home)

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

[![Latest release downloads](https://img.shields.io/github/downloads/cosmo-cp/cosmo-studio/latest/total?label=latest%20release%20downloads)](https://github.com/cosmo-cp/cosmo-studio/releases/latest)
[![v1.1.8 Windows installer downloads](https://img.shields.io/github/downloads/cosmo-cp/cosmo-studio/Cosmo.Studio-1.1.8.Setup.exe?label=v1.1.8%20Windows%20installer%20downloads)](https://github.com/cosmo-cp/cosmo-studio/releases/tag/v1.1.8)

- **Download:** [cosmocp.com/download](https://cosmocp.com/download)
- **Documentation:** [cosmocp.com/docs/home](https://cosmocp.com/docs/home)
- **Privacy & Data:** [cosmocp.com/docs/privacy-and-data](https://cosmocp.com/docs/privacy-and-data)
- **Release Notes:** [cosmocp.com/docs/release-notes](https://cosmocp.com/docs/release-notes)
- **Report an Issue:** [GitHub Issues](https://github.com/cosmo-cp/cosmo-studio/issues)

## License

This project is licensed under the [AGPL license](LICENSE).

## Chat tasks

Enable experimental Tasks and use an unrestricted chat. Ask a tool-capable model or HTTP MCP agent to create a task, or type `/task` followed by instructions. A bare command uses the latest message locally. Review the workspace, runtime and instructions before saving. Drafts are temporary. Confirming retries with the same request UUID creates one task and never starts execution.

With Tasks enabled and full tool access, select a workspace in chat to list and inspect its registered tasks. Review title edits, instruction changes, comments or closure inline. Running and closed tasks are read-only. Reviews expire after ten minutes. See [chat task management](./docs/specs/chat-task-management.md).

With Tasks enabled, ask chat to plan two to ten dependent steps. Review each workspace and worker, then save the sequence. Start it separately to run each step after its predecessor succeeds. See [chat delegation](./docs/specs/chat-delegation.md).

## Experimental notifications

Enable Notifications under Experimental. Use Personalization → Notifications to opt into system alerts on each device. Each Studio database has one local inbox that requires no sign-in. The inbox stores event references for chat, agent, task and workflow activity. A running renderer checks for updates. System delivery depends on browser or OS permissions. See `docs/specs/notification-design.md` at the repository root.
