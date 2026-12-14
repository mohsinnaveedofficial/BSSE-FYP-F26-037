import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

/**
 * Lint-style guard: the LLM gateway is the only code that may reach a model.
 *
 * It fails the build when code outside `src/llm/`:
 *   - imports a model SDK or client library,
 *   - names a model vendor's API host or endpoint path,
 *   - imports anything from `src/llm/providers/` (the provider implementations).
 * And when code inside `src/llm/` other than the gateway:
 *   - imports a concrete provider, `*.provider` (only `llm.module.ts` may). The interface file is a type-only contract and is fine,
 *   - calls `.complete(` (only `llm-gateway.service.ts` may).
 * And when package.json lists a model SDK as a dependency.
 */

const SRC_ROOT = join(__dirname, '..');
const PACKAGE_JSON = join(SRC_ROOT, '..', 'package.json');

const MODEL_PACKAGES = [
  '@anthropic-ai/sdk', '@anthropic-ai/bedrock-sdk', '@anthropic-ai/vertex-sdk', 'anthropic',
  'openai', '@azure/openai', 'ollama', 'ollama-js',
  '@google/generative-ai', '@google/genai', '@google-cloud/vertexai',
  '@mistralai/mistralai', 'cohere-ai', 'groq-sdk', 'together-ai', 'replicate',
  '@huggingface/inference', '@aws-sdk/client-bedrock-runtime', 'llamaindex', 'langchain',
  'ai', 'litellm', '@openrouter/ai-sdk-provider',
];
const MODEL_PACKAGE_PREFIXES = ['@langchain/', '@ai-sdk/', '@llamaindex/'];

const VENDOR_ENDPOINTS = [
  'api.anthropic.com', 'api.openai.com', 'openai.azure.com', 'generativelanguage.googleapis.com',
  'aiplatform.googleapis.com', 'api.mistral.ai', 'api.cohere.', 'api.groq.com', 'api.together.xyz',
  'api.perplexity.ai', 'openrouter.ai', 'bedrock-runtime', 'api-inference.huggingface.co',
  '/v1/messages', '/chat/completions', '/v1/completions', ':11434',
];

export interface Violation {
  file: string;
  rule: string;
  detail: string;
}

function isModelPackage(specifier: string): boolean {
  const name = specifier.startsWith('@') ? specifier.split('/').slice(0, 2).join('/') : specifier.split('/')[0];
  return MODEL_PACKAGES.includes(name) || MODEL_PACKAGE_PREFIXES.some((prefix) => specifier.startsWith(prefix));
}

/** Module specifiers from import, export-from, require and dynamic import. */
function moduleSpecifiers(text: string): string[] {
  const found: string[] = [];
  const patterns = [
    /\bfrom\s*['"]([^'"]+)['"]/g,
    /\bimport\s*['"]([^'"]+)['"]/g,
    /\brequire\s*\(\s*['"]([^'"]+)['"]\s*\)/g,
    /\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)/g,
  ];
  for (const pattern of patterns) {
    for (const match of text.matchAll(pattern)) found.push(match[1]);
  }
  return found;
}

/** `file` is a path relative to src/, with forward slashes. */
export function findViolations(files: Array<{ file: string; text: string }>): Violation[] {
  const violations: Violation[] = [];
  for (const { file, text } of files) {
    const insideLlm = file.startsWith('llm/');
    const isSpec = file.endsWith('.spec.ts');
    const specifiers = moduleSpecifiers(text);

    if (!insideLlm) {
      for (const specifier of specifiers) {
        if (isModelPackage(specifier)) {
          violations.push({ file, rule: 'model-sdk-import', detail: specifier });
        }
        if (/(^|\/)llm\/providers(\/|$)/.test(specifier)) {
          violations.push({ file, rule: 'provider-import-outside-llm', detail: specifier });
        }
      }
      for (const endpoint of VENDOR_ENDPOINTS) {
        if (text.includes(endpoint)) {
          violations.push({ file, rule: 'vendor-endpoint', detail: endpoint });
        }
      }
      continue;
    }

    if (isSpec || file.startsWith('llm/testing/') || file.startsWith('llm/providers/')) continue;
    for (const specifier of specifiers) {
      if (/(^|\/)providers\/[\w-]+\.provider$/.test(specifier) && file !== 'llm/llm.module.ts') {
        violations.push({ file, rule: 'provider-import-outside-module', detail: specifier });
      }
    }
    if (file !== 'llm/llm-gateway.service.ts' && /\.complete\s*\(/.test(text)) {
      violations.push({ file, rule: 'provider-call-outside-gateway', detail: '.complete(' });
    }
  }
  return violations;
}

function listSourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) {
      if (entry === 'node_modules' || entry === 'dist') continue;
      out.push(...listSourceFiles(full));
    } else if (entry.endsWith('.ts')) {
      out.push(full);
    }
  }
  return out;
}

describe('no direct model calls outside the LLM gateway', () => {
  it('finds no violation in the source tree', () => {
    const files = listSourceFiles(SRC_ROOT)
      // This file names the vendors it forbids.
      .filter((full) => !full.endsWith(`${sep}no-direct-model-calls.spec.ts`))
      .map((full) => ({ file: relative(SRC_ROOT, full).split(sep).join('/'), text: readFileSync(full, 'utf8') }));
    expect(files.length).toBeGreaterThan(100);
    expect(files.some((f) => f.file === 'llm/llm-gateway.service.ts')).toBe(true);
    expect(findViolations(files)).toEqual([]);
  });

  it('lists no model SDK in package.json', () => {
    const pkg = JSON.parse(readFileSync(PACKAGE_JSON, 'utf8')) as {
      dependencies?: Record<string, string>;
      devDependencies?: Record<string, string>;
    };
    const names = [...Object.keys(pkg.dependencies ?? {}), ...Object.keys(pkg.devDependencies ?? {})];
    expect(names.filter(isModelPackage)).toEqual([]);
  });

  describe('the scanner itself', () => {
    const scan = (file: string, text: string) => findViolations([{ file, text }]).map((v) => v.rule);

    it.each([
      ["import Anthropic from '@anthropic-ai/sdk';", 'model-sdk-import'],
      ["import OpenAI from 'openai';", 'model-sdk-import'],
      ["const o = require('ollama');", 'model-sdk-import'],
      ["import { ChatOpenAI } from '@langchain/openai';", 'model-sdk-import'],
      ["import { generateText } from 'ai';", 'model-sdk-import'],
      ["const m = await import('@google/generative-ai');", 'model-sdk-import'],
      ["await fetch('https://api.anthropic.com/v1/messages', {});", 'vendor-endpoint'],
      ["const url = `${base}/chat/completions`;", 'vendor-endpoint'],
      ["const url = 'http://localhost:11434/api/chat';", 'vendor-endpoint'],
      ["import { AnthropicProvider } from '../llm/providers/anthropic.provider';", 'provider-import-outside-llm'],
    ])('flags code outside llm/: %s', (text, rule) => {
      expect(scan('incidents/some.service.ts', text)).toContain(rule);
    });

    it('flags a provider import and a provider call inside llm/ that bypass the gateway', () => {
      expect(scan('llm/guard/other.ts', "import { X } from '../providers/anthropic.provider';")).toContain('provider-import-outside-module');
      expect(scan('llm/guard/other.ts', "import { Y } from '../providers/openai-compatible.provider';")).toContain('provider-import-outside-module');
      expect(scan('llm/guard/other.ts', 'await provider.complete(req);')).toContain('provider-call-outside-gateway');
    });

    it('allows importing the provider interface, which is a type-only contract', () => {
      expect(scan('llm/llm.types.ts', "import type { LlmUsage } from './providers/llm-provider.interface';")).toEqual([]);
      expect(scan('llm/llm-gateway.service.ts', "import { LlmProviderError } from './providers/llm-provider.interface';")).toEqual([]);
    });

    it('allows the places that are meant to touch a provider', () => {
      expect(scan('llm/llm.module.ts', "import { AnthropicProvider } from './providers/anthropic.provider';")).toEqual([]);
      expect(scan('llm/llm-gateway.service.ts', 'await this.provider.complete(req);')).toEqual([]);
      expect(scan('llm/providers/anthropic.provider.ts', "const u = 'https://api.anthropic.com/v1/messages';")).toEqual([]);
      expect(scan('llm/testing/llm-test-utils.ts', "import { AnthropicProvider } from '../providers/anthropic.provider';")).toEqual([]);
      expect(scan('incidents/explanation/x.service.ts', "import { LlmGateway } from '../../llm/llm-gateway.service';")).toEqual([]);
    });

    it('does not flag unrelated imports that merely contain a vendor word', () => {
      expect(scan('a.ts', "import { x } from './openai-notes';")).toEqual([]);
      expect(scan('a.ts', "import { Injectable } from '@nestjs/common';")).toEqual([]);
    });
  });
});
