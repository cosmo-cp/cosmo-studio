# Cosmo Studio

Cosmo Studio is a local-first AI workspace and chat application for Windows, macOS, and Linux. Bring your own AI providers or run local models, organize your projects, and keep your conversations and data on your own device.

## What You Can Do

- **Use Your Favorite AI Models:** Connect API keys from OpenAI, Anthropic, Amazon Bedrock, Google (Gemini), xAI, Groq, Mistral AI, DeepSeek, Moonshot, Perplexity, Cohere, HuggingFace, Together AI, Fireworks AI, Baseten, or any custom OpenAI-compatible endpoint—or run models offline with Ollama and LM Studio.
- **Chat with Rich Formatting:** Enjoy a clean chat interface with Markdown, syntax-highlighted code blocks, math equations, diagrams, and quick slash commands. Your chat history stays saved locally on your device.
- **Work with Your Folders:** Link local workspaces so AI assistants can work alongside your projects and files.
- **Customize Personas & Skills:** Shape how your assistant responds using custom personas and reusable skills.
- **Connect Coding Agents & Tools:** Add coding agents and external tool integrations. Agent turns in Git workspaces show a list of changed files and available line counts below the response.
- **Search the Web:** Enable web search when you want responses backed by up-to-date information.
- **Built-in Guardrails:** Protect your chats with local safeguards that help detect prompt injection, prevent prompt leakage, and redact sensitive details like personal data and secrets.
- **Tasks & Workflows (Optional):** Turn on experimental Tasks and Workflows in Settings to run background tasks and build multi-step visual workflows.
- **Light & Dark Themes:** Switch effortlessly between light and dark appearance modes.

## Connect an MCP server with OAuth

In **Settings → MCP Servers**, add an **HTTP (Streamable HTTP)** server with its endpoint in `{"url": "https://mcp.example.com/mcp"}`. If the endpoint requires OAuth, select the **Sign in** icon next to **Edit** and **Delete** to open the consent page. After granting access in your browser, Cosmo reconnects and lists the tools. Existing URL-only and static-header configurations work as before.

For an authorization server that requires a registered public client, register `http://127.0.0.1:47321/mcp/oauth/callback` and add `"oauth": { "clientId": "your-client-id" }` to the configuration. You can also supply a Client ID Metadata Document URL where the authorization server supports it. With no configured client ID, Cosmo can use dynamic registration if the authorization server offers it.

The callback runs on the same machine as the Cosmo backend, so the browser must be on that machine. Cosmo stores OAuth grants encrypted when encryption is available. Use **Sign out** to clear the saved grant for a server.

## Development setup

After installing dependencies with `pnpm install`, follow the [desktop setup](apps/cosmo-desktop/README.md#run-and-package) or [HTTP setup](apps/cosmo-http/README.md#run-locally) for app-specific environment configuration and launch commands. Configure model provider credentials in the app.

PR and main CI cache the pnpm store and Turbo task results separately for each runner OS, architecture, and Node version. Turbo hashes renderer environment inputs and workspace dependencies; Electron packaging and release publishing always run without task caching.

Run `pnpm run typecheck` to check all workspace TypeScript configurations in parallel, or `pnpm --filter <workspace> run typecheck` for one workspace.

For Amazon Bedrock, configure a Bedrock API key and AWS region in the app. The AWS account must have access to the selected models in that region.

## Download & Resources

- **Download:** [cosmocp.com/download](https://cosmocp.com/download)
- **Documentation:** [cosmocp.com/docs/home](https://cosmocp.com/docs/home)
- **Privacy & Data:** [cosmocp.com/docs/privacy-and-data](https://cosmocp.com/docs/privacy-and-data)
- **Release Notes:** [cosmocp.com/docs/release-notes](https://cosmocp.com/docs/release-notes)
- **Report an Issue:** [GitHub Issues](https://github.com/cosmo-cp/cosmo-studio/issues)

## License

This project is licensed under the [AGPL license](LICENSE).
