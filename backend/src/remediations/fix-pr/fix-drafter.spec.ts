import { FIX_DRAFT_SCHEMA, requestDraft, validateDraft } from './fix-drafter';
import { validateAgainstSchema } from '../../llm/validation/json-schema';
import type { LlmCallRequest, LlmCallResult } from '../../llm/llm.types';
import type { LlmGateway } from '../../llm/llm-gateway.service';

const GOOD_DIFF = '--- a/src/orders.controller.ts\n+++ b/src/orders.controller.ts\n@@ -1 +1 @@\n-a\n+b\n';

function draft(overrides: Record<string, string> = {}) {
  return {
    unified_diff: GOOD_DIFF,
    rationale: 'The lookup returns undefined for a missing id, so return null instead.',
    regression_test_path: '',
    regression_test_content: '',
    ...overrides,
  };
}

describe('validateDraft', () => {
  it('accepts a diff with headers', () => {
    expect(validateDraft(draft())).toEqual([]);
  });

  it('refuses a diff with no file headers', () => {
    expect(validateDraft(draft({ unified_diff: 'just some text' }))).toContain('unified_diff has no "---" and "+++" file headers');
  });

  it('refuses a diff that does not parse', () => {
    expect(validateDraft(draft({ unified_diff: '--- a/x.ts\n+++ b/x.ts\n@@ -1,4 +1,4 @@\n-a\n' })).join(' ')).toMatch(/ends before its declared length/);
  });

  it('requires the regression test content when a path is given', () => {
    const errors = validateDraft(draft({ regression_test_path: 'src/orders.spec.ts', regression_test_content: '' }));
    expect(errors.join(' ')).toMatch(/regression_test_content is empty/);
  });

  it('requires the regression path to be a test file', () => {
    const errors = validateDraft(draft({ regression_test_path: 'src/orders.ts', regression_test_content: 'x' }));
    expect(errors.join(' ')).toMatch(/not a test file path/);
  });

  it('refuses a draft with neither a diff nor a regression test', () => {
    expect(validateDraft(draft({ unified_diff: '' })).join(' ')).toMatch(/neither a diff nor a regression test/);
  });

  it('accepts a regression-only draft', () => {
    expect(
      validateDraft(draft({ unified_diff: '', regression_test_path: 'src/orders.spec.ts', regression_test_content: "it('x', () => {});" })),
    ).toEqual([]);
  });
});

describe('FIX_DRAFT_SCHEMA', () => {
  it('accepts the shape the model is asked for', () => {
    expect(validateAgainstSchema(draft(), FIX_DRAFT_SCHEMA)).toEqual([]);
  });

  it('refuses an extra key', () => {
    expect(validateAgainstSchema({ ...draft(), extra: 'x' }, FIX_DRAFT_SCHEMA).join(' ')).toMatch(/unexpected key/);
  });
});

describe('requestDraft', () => {
  function gateway(result: Partial<LlmCallResult<unknown>> & { ok: boolean }) {
    const generate = jest.fn(async (_request: LlmCallRequest) => result);
    return { gateway: { generate } as unknown as LlmGateway, generate };
  }

  it('sends a fix_draft request with the code fields exempt from the prose guard', async () => {
    const { gateway: g, generate } = gateway({
      ok: true,
      data: draft(),
      model: 'm1',
      provider: 'anthropic',
      promptVersion: 'fix-pr-draft.v1',
    } as never);
    await requestDraft(g, {
      projectId: 'p1',
      attemptId: 'a1',
      iteration: 1,
      blocks: [{ name: 'file.1', content: 'x' }],
      feedback: null,
      maxInputChars: 30000,
      maxOutputTokens: 2000,
    });
    const request = generate.mock.calls[0][0];
    expect(request).toMatchObject({
      purpose: 'fix_draft',
      projectId: 'p1',
      entity: { type: 'fix_attempt', id: 'a1' },
      codeFields: ['unified_diff', 'regression_test_content'],
      maxInputChars: 30000,
      maxOutputTokens: 2000,
    });
    expect(request.instructions).toMatch(/Do not add URLs, network calls, or commands/);
  });

  it('adds the previous rejection as a feedback block', async () => {
    const { gateway: g, generate } = gateway({ ok: true, data: draft(), model: null, provider: null, promptVersion: 'v' } as never);
    await requestDraft(g, {
      projectId: 'p1',
      attemptId: 'a1',
      iteration: 2,
      blocks: [],
      feedback: 'the patch was rejected: x',
      maxInputChars: 30000,
      maxOutputTokens: 2000,
    });
    expect(generate.mock.calls[0][0].blocks).toEqual([{ name: 'feedback.previousAttempt', content: 'the patch was rejected: x' }]);
  });

  it('returns the failure outcome without content when the gateway refuses', async () => {
    const { gateway: g } = gateway({ ok: false, outcome: 'timeout', detail: 'The model did not answer within 20000 ms.' } as never);
    const result = await requestDraft(g, {
      projectId: 'p1',
      attemptId: 'a1',
      iteration: 1,
      blocks: [],
      feedback: null,
      maxInputChars: 30000,
      maxOutputTokens: 2000,
    });
    expect(result).toEqual({ ok: false, outcome: 'timeout', detail: 'The model did not answer within 20000 ms.' });
  });
});
