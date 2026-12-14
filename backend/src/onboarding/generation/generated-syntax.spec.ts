import * as ts from 'typescript';
import { renderTemplate } from './render';
import { patchNestMain } from './entry-patch';

/**
 * Generated TypeScript cannot be type-checked here: it imports prom-client and
 * pino, which this repo does not install. This parses it, which catches syntax
 * errors and unfilled template output before the PR runs in CI.
 */
function syntaxErrors(fileName: string, code: string): string[] {
  const result = ts.transpileModule(code, {
    fileName,
    reportDiagnostics: true,
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  return (result.diagnostics ?? []).map((diagnostic) =>
    ts.flattenDiagnosticMessageText(diagnostic.messageText, '\n'),
  );
}

describe('generated NestJS code', () => {
  const values = { APP_NAME: 'shop-api', APP_VERSION: '1.4.2' };

  it.each(['index.ts', 'logger.ts', 'metrics.ts'])('%s parses with no syntax errors', (name) => {
    const code = renderTemplate(`nestjs/observability/${name}.tmpl`, values);
    expect(syntaxErrors(name, code)).toEqual([]);
  });

  it('the wired src/main.ts parses', () => {
    const source = [
      "import 'reflect-metadata';",
      "import { NestFactory } from '@nestjs/core';",
      "import { AppModule } from './app.module';",
      'async function bootstrap() {',
      '  const app = await NestFactory.create(AppModule);',
      '  await app.listen(3000);',
      '}',
      'bootstrap();',
      '',
    ].join('\n');
    const patched = patchNestMain(source, './observability');
    if (patched.status !== 'patched') throw new Error('expected a patch');
    expect(syntaxErrors('main.ts', patched.content)).toEqual([]);
  });

  it('a broken file is reported, so the check above is meaningful', () => {
    expect(syntaxErrors('broken.ts', 'const x = ;')).not.toEqual([]);
  });
});
