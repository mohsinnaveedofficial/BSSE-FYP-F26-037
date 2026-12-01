import { ParserOptions, TraceLanguage } from './stack-trace.types';

const LIBRARY_PATTERNS: RegExp[] = [
  /(^|[\\/])node_modules[\\/]/i,
  /^node:/i,
  /^internal[\\/]/i,
  /(^|[\\/])\.pnpm[\\/]/i,
  /(^|[\\/])(site|dist)-packages[\\/]/i,
  /[\\/]lib[\\/]python\d(\.\d+)?[\\/]/i,
  /[\\/]python\d(\.\d+)?[\\/](lib|site-packages)[\\/]/i,
  /^<frozen /i,
  /^webpack[\\/](bootstrap|runtime)/i,
  /^webpack-internal:\/\/\/\.\/node_modules/i,
  /^webpack:\/\/[^/]*\/(\.\/)?node_modules/i,
];

const NATIVE_FILES = /^(<anonymous>|native|<native>|<string>|<stdin>|<unknown>|\?)$/i;

export function isNativeFile(file: string): boolean {
  return !file || NATIVE_FILES.test(file) || /^<frozen /.test(file);
}

export function isLibraryPath(
  file: string,
  language: TraceLanguage,
  options: ParserOptions = {},
): boolean {
  if (!file || isNativeFile(file)) return true;
  for (const src of options.appPatterns ?? []) {
    if (safeRegex(src).test(file)) return false;
  }
  for (const src of options.libraryPatterns ?? []) {
    if (safeRegex(src).test(file)) return true;
  }
  if (LIBRARY_PATTERNS.some((re) => re.test(file))) return true;
  if (language === 'python' && /[\\/]lib[\\/]python/i.test(file)) return true;
  return false;
}

export function isMinifiedFile(
  file: string,
  line?: number,
  column?: number,
): boolean {
  if (/\.min\.(?:js|mjs|cjs)(?:[?#].*)?$/i.test(file)) return true;
  // Content-hashed bundle names such as main.3f9a2c1b.js or chunk-9A8B7C6D.js
  if (/[.\-][0-9a-f]{8,}\.(?:js|mjs|cjs)(?:[?#].*)?$/i.test(file)) return true;
  return line === 1 && (column ?? 0) >= 200;
}

const regexCache = new Map<string, RegExp>();
function safeRegex(source: string): RegExp {
  let re = regexCache.get(source);
  if (!re) {
    try {
      re = new RegExp(source, 'i');
    } catch {
      re = /(?!)/; // never matches; bad user patterns must not crash parsing
    }
    regexCache.set(source, re);
  }
  return re;
}

const ANSI = /\u001b\[[0-9;]*[A-Za-z]/g;

/** Normalize line endings, strip ANSI colour codes, trim blank edges. */
export function cleanTraceText(text: string): string {
  let t = text.replace(/\r\n?/g, '\n').replace(ANSI, '');
  // Double-escaped logs: "Error: x\n    at ..." with literal backslash-n.
  if (!t.includes('\n') && /\\n\s*(at |File ")/.test(t)) {
    t = t.replace(/\\n/g, '\n').replace(/\\t/g, '\t');
  }
  return t.replace(/^\s*\n+/, '').replace(/\s+$/, '');
}
