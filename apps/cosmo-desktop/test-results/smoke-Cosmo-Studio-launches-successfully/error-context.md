# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: smoke.spec.ts >> Cosmo Studio launches successfully
- Location: e2e\tests\smoke.spec.ts:3:1

# Error details

```
Error: expect(page).toHaveTitle(expected) failed

Expected: "Cosmo Studio"
Received: ""

Call log:
  - Expect "toHaveTitle" with timeout 10000ms
    5 × locator resolved to <html lang="en" class="light" data-scroll-behavior="smooth">…</html>
      - unexpected value ""
  - Target page, context or browser has been closed

```

```yaml
- alert: Before you start
- main:
  - heading "Before you start" [level=1]
  - paragraph: "A few things to know when using Cosmo Studio:"
  - list:
    - listitem: AI responses can be inaccurate. Check important information and review generated code.
    - listitem: Agents and tools can access or change files and other resources, sometimes without asking for approval. Only enable those you trust, review their configuration, and keep backups.
    - listitem: Cloud providers receive the information you send them. Review their privacy practices before sharing sensitive data.
  - paragraph:
    - text: Read the
    - link "software license":
      - /url: https://github.com/cosmo-cp/cosmo-studio/blob/main/LICENSE
    - text: and
    - link "privacy and data guide":
      - /url: https://cosmocp.com/docs/privacy-and-data
    - text: .
  - button "I understand"
```

# Test source

```ts
  1 | import { test, expect } from '../src/fixtures/cdpFixture';
  2 | 
  3 | test('Cosmo Studio launches successfully', async ({ page }) => {
> 4 |   await expect(page).toHaveTitle('Cosmo Studio');
    |                      ^ Error: expect(page).toHaveTitle(expected) failed
  5 | });
```