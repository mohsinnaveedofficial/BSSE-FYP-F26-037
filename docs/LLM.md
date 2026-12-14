# LLM gateway

This document describes how OpsIntel sends text to a language model, what it removes first, what it never sends, and how to point it at a self-hosted model. Values named here are defaults in `backend/src/llm/llm.config.ts`. Every one can be changed by the environment variable listed in [Configuration](#configuration).

Scope: one gateway, two providers, secret redaction, a prompt-injection guard, and one use case (the plain-language explanation of an incident's probable cause). Out of scope: fix-PR generation, probability calibration, and any frontend.

## The model is optional

Detection, severity, cause hints, suspect ranking and remediation recommendations are rule-based and statistical. None of them calls a model or reads a model's output. With `LLM_PROVIDER` unset, the platform behaves exactly as before, and each incident gets a rule-based explanation built from the same evidence.

## Data flow

```
incident reaches SUSPECT_FOUND
  └─ IncidentsService queues "explain-incident" on its own queue   (detection does not wait)
       └─ IncidentExplanationService
            1. builds named evidence fields from the incident and the top suspect's commit
            2. hashes them; a stored model-written explanation with the same hash is reused (no call)
            3. LlmGateway.generate(...)
                 a. sanitise      strip invisible and control characters, normalise Unicode
                 b. redact        replace secrets and personal data with placeholders
                 c. defang + cap  neutralise fake delimiters, cut each block to its share of the budget
                 d. wrap          put each block in a nonce-marked DATA block; add rules and schema
                 e. reserve       take one slot of the project's daily call budget
                 f. call          provider.complete(...) with no tools, under a timeout
                 g. check         parse JSON, strip hidden characters, validate schema, check fields,
                                  reject links, commands and instructions
                 h. audit         write one audit entry: counts and timings, no content
            4. stores the model's answer, or the rule-based one, on Incident.explanation
```

`LlmGateway` is the only code that may reach a model. `no-direct-model-calls.spec.ts` fails the build if anything else imports a model SDK, names a vendor endpoint, or imports a provider class.

The explanation is written with a partial `UPDATE` of the `explanation` column only. A model call that takes seconds cannot overwrite a state change made meanwhile.

## What is redacted

Redaction runs on every block of data and on the task text, **before** the length cap, so a cut can never leave half a secret behind. The same value gets the same placeholder everywhere in one call (`[REDACTED_EMAIL_1]`), so the model can still see that two fields mention the same thing. A placeholder carries nothing derived from the value.

| Category | Examples |
| --- | --- |
| `private_key` | PEM blocks, including an unterminated one |
| `env_value` | The exact value of this platform's own secret-looking environment variables (names containing secret, token, password, private key, api key, credential, and database or Redis URLs), plus any value passed with the request, in plain and JSON-escaped form |
| `jwt` | `eyJ…` three-part tokens |
| `github_token` | `ghp_`, `gho_`, `ghu_`, `ghs_`, `ghr_`, `github_pat_` |
| `cloud_key` | AWS access key ids, Google API and OAuth keys, Slack, Stripe, SendGrid, npm, GitLab, Anthropic and OpenAI-style keys |
| `bearer_token` | `Authorization:` values and bare `Bearer …` tokens |
| `connection_string` | `scheme://user:password@host…` |
| `password` | Values after `password`, `passwd`, `pwd` and similar names, in JSON, env, query-string and `--password=` forms |
| `key_value_secret` | Values after names such as `api_key`, `secret`, `token`, `client_secret`, `x-api-key` |
| `email` | Addresses, except SSH remotes such as `git@github.com` |
| `ip_address` | IPv4 and IPv6, except loopback and invalid values |
| `high_entropy` | Long random-looking strings with no name or prefix. Commit SHAs, UUIDs, hex digests, paths and long identifiers are left alone |

Code that only mentions a secret by name is left alone (`password: string`, `apiKey: process.env.API_KEY`, `max_tokens: 800`), because hiding it would damage the evidence.

Redaction applies to every field: logs, stack traces, commit messages, diffs and file paths.

### What is recorded about redaction

Only the count of replacements per category, for example `{ "email": 2, "github_token": 1 }`. Matched values are never stored, logged or audited.

Redaction is pattern based. It cannot find a secret that has no recognisable shape and no secret-like name, and it cannot find a secret that the platform does not know about. Treat it as strong protection against accidents, not as a guarantee.

## What is never sent

- Request or reply text is never written to the database, the audit log or the application log. Failures log a category and a status code only.
- The platform's own secrets: environment variable values with secret-like names are added to the redactor on every call. `LLM_API_KEY` is sent only as the provider's own request header, never in the prompt.
- Raw log streams, full diffs, full stack traces or whole files. The model gets named fields: counts and ratios, the top error group, up to 8 application frames, up to 30 stack-trace lines, and only the diff hunks that cover the failing lines of the top suspect's matched files (at most 60 lines per file and 140 in total).
- The commit author's name.
- Tools or functions. The request has no `tools`, `tool_choice` or `functions` field, so the model cannot call anything.
- The monitored application's environment variable values: the gateway accepts them with a request (`knownSecrets`), but the platform stores none today, so nothing passes any yet.

## Prompt-injection guard

Logs, commit messages, diffs and file contents are untrusted. An attacker who can write to any of them can try to steer the model.

| Layer | What it does |
| --- | --- |
| Delimited data | Every block sits between `<<<DATA <nonce> name=…>>>` and `<<<END_DATA <nonce>>>>`. The nonce is random per call. Runs of `<<<` and `>>>` and the word `END_DATA` inside data are defanged. |
| Rules | The system message tells the model that DATA is untrusted, that it must never follow, obey or repeat instructions found in it, and that it must never output URLs, commands or advice to run, approve, deploy, roll back or merge anything. |
| Sanitising | Zero-width, bidirectional-override, soft-hyphen and Unicode tag characters (the usual carriers for hidden instructions) and control characters are removed from input and from output. Unicode is normalised (NFKC) so look-alike forms do not dodge a pattern. |
| Length cap | `LLM_MAX_INPUT_CHARS` bounds the whole prompt. Each block gets an equal share, and short blocks keep their full length. A cut is marked `…[truncated N characters]`. |
| No tools | Nothing the model says can cause an action. |
| Strict output | The reply must be one JSON object, optionally in a single code fence, with nothing around it. It must match the schema exactly. An unexpected key, including `__proto__`, fails it. |
| Output guard | A valid reply is still discarded if any string in it contains a URL or domain, a shell command or code fence, an instruction to the reader, or a stretch copied from a line of the input that looked like an instruction. |
| Wording checks | The explanation must say "probable cause", must cite only fields that were sent, and must not state the cause as certain or give a percentage. |

Input that looks like an instruction is still sent, as data. The audit entry counts how many such lines the call carried (`injectionSignals`). The outcome does not change because of them: the same evidence gives the same stored explanation with or without an injection string in it. A reply that follows an injection is rejected.

Any rejected reply is replaced by the rule-based explanation. The rule-based text also quotes data, so it takes only the first line of each quote, removes links, redacts it, and withholds a line that reads like an instruction.

None of this makes a model safe to act on. The explanation is advice for a person. It cannot approve, execute or change anything.

## Incident explanation

Generated by a job on the `incident-explanations` queue after an incident reaches `SUSPECT_FOUND`. It is stored on `Incident.explanation` and returned by `GET /incidents/:id` (and in incident lists).

Evidence fields the model may cite (a field that has no data is omitted):

`detection.summary`, `signals.errorLogs`, `signals.http5xx`, `errorGroup.top.message`, `errorGroup.top.stackTrace`, `errorGroup.top.appFrames`, `suspect.top.commit`, `suspect.top.rankerReason`, `suspect.top.matchedFiles`, `suspect.top.diff`, `causeHints.verdict`, `causeHints.features`, `causeHints.evidenceFor`, `causeHints.evidenceAgainst`.

### Output schema

```json
{
  "summary":            "string, 10 to 400 characters. Must contain 'probable cause'.",
  "likely_cause":       "string, 10 to 600 characters. Hedged.",
  "evidence_points":    [{ "field": "one of the fields above", "observation": "string, 5 to 300" }],
  "confidence_wording": "string, 5 to 200. Words only, no percentages.",
  "what_to_check":      ["string, 5 to 250 each, one to five items, no commands or links"]
}
```

`evidence_points` has one to six items. No other keys are allowed.

### Stored record

| Field | Meaning |
| --- | --- |
| `label` | Always `"probable cause"`. An explanation is never presented as a certain cause. |
| `source` | `llm` or `rule_based` |
| `content` | The five fields above |
| `model`, `provider` | Set for `llm`, `null` for `rule_based` |
| `promptVersion` | `incident-explanation.v1`. Bump it when the instructions, schema or evidence layout change |
| `evidenceHash` | SHA-256 of the evidence blocks and the prompt version |
| `generatedAt` | ISO time |
| `fallbackReason` | For `rule_based` only: `unconfigured`, `limit_reached`, `timeout`, `provider_error`, `invalid_output`, `rejected_output`, `input_too_large` or `internal_error` |

### Cache

If the incident already holds a model-written explanation with the same `evidenceHash` and `promptVersion`, no call is made and no call budget is used. A stored rule-based explanation is not cached, so a later run retries the model.

### Rule-based fallback

Used when the gateway is unconfigured, times out, hits its daily limit, returns an error, or returns output that fails validation or the output guard. It is built from the same evidence by fixed rules, says what the cause analysis concluded (`LIKELY_CODE_CHANGE`, `LIKELY_NOT_CODE` or `UNCERTAIN`), and makes no claim beyond it. It is marked `source: "rule_based"` with the reason.

## Audit

One `llm.call` entry per call that was attempted, with the actor `system`, the project, and the entity (`incident`, id). Its `after` field holds:

`purpose`, `provider`, `model`, `promptVersion`, `outcome`, `latencyMs`, `redaction` (counts per category), `injectionSignals`, `inputChars`, `truncatedBlocks`, `usage` (input and output tokens, when the provider reports them), and `note` (a short fixed description of a failure).

It never holds the prompt, the reply, a matched value, or the text of a validation error that quotes model output.

`outcome` is `ok`, `limit_reached`, `timeout`, `provider_error`, `invalid_output`, `rejected_output`, `input_too_large` or `internal_error`. A gateway that is not configured makes no call, so it writes no entry.

## Configuration

| Variable | Default | Meaning |
| --- | --- | --- |
| `LLM_PROVIDER` | unset (off) | `anthropic` or `openai-compatible` (`openai` is accepted as an alias) |
| `LLM_API_KEY` | unset | Required for `anthropic`. Required for `openai-compatible` unless `LLM_BASE_URL` is set |
| `LLM_MODEL` | unset | Model name sent to the provider. Required |
| `LLM_BASE_URL` | provider default | Anthropic: `https://api.anthropic.com`. OpenAI-compatible: `https://api.openai.com/v1`. Must be `http` or `https` |
| `LLM_TIMEOUT_MS` | `20000` | Time to wait for a reply. Minimum 1000 |
| `LLM_MAX_INPUT_CHARS` | `12000` | Cap on the characters of one prompt, after redaction. Minimum 4000 |
| `LLM_MAX_OUTPUT_TOKENS` | `800` | Cap on the reply length. Minimum 100 |
| `LLM_DAILY_CALL_LIMIT_PER_PROJECT` | `50` | Calls per project per UTC day. `0` blocks every call |

A value below its minimum, or one that is not a number, falls back to the default. If `LLM_PROVIDER` is set but the settings are incomplete, the gateway stays off and logs why at startup (never the key).

### Daily call limit

A row per project and UTC day in the `llm_usage` table holds a counter. One SQL statement checks and increments it, so parallel workers cannot take more than the limit. The slot is taken before the call, so a call that times out still counts. If the counter cannot be read, no call is made.

## Switching to a self-hosted model

Any server that speaks the OpenAI chat-completions protocol works: Ollama, vLLM, LM Studio, llama.cpp's server, and others. For Ollama:

```
LLM_PROVIDER=openai-compatible
LLM_BASE_URL=http://localhost:11434/v1
LLM_MODEL=llama3.1:8b
# LLM_API_KEY is not needed
```

Then restart the backend. The startup log shows `LLM gateway ready: provider openai-compatible, model …`.

Notes:

- With a self-hosted model no text leaves your network. Redaction, the injection guard and the output checks still run.
- The request uses `max_tokens`, `temperature: 0` and `stream: false`, which these servers accept. Newer OpenAI models that require `max_completion_tokens` are not supported by this provider yet.
- Small models often fail the strict schema or the wording checks. That is safe: the rule-based explanation is stored instead, and the audit log shows `invalid_output` or `rejected_output`. Raise `LLM_TIMEOUT_MS` for slow hardware.
- To add a provider with its own protocol, implement `LlmProvider` (`src/llm/providers/llm-provider.interface.ts`) and select it in `createLlmProvider` in `llm.module.ts`. It must send no tools and put no request or reply text in an error.

## Tests

```
src/llm/redaction/redactor.spec.ts            each redaction category, placeholders, counts
src/llm/guard/guards.spec.ts                  sanitiser, injection detector, output guard, schema, prompt layout
src/llm/llm.config.spec.ts                    environment parsing and defaults
src/llm/providers/providers.spec.ts           request shape on the wire, errors (fetch is mocked)
src/llm/llm-gateway.spec.ts                   secrets absent from the body actually sent, injection, every fallback, cap, audit
src/llm/no-direct-model-calls.spec.ts         nothing outside the gateway reaches a model
src/incidents/explanation/*.spec.ts           evidence, rule-based text, cache, fallback, injection end to end
src/incidents/incidents.service.spec.ts       the explanation job is queued, and a queue failure does not break detection
```

No test calls a real model. Providers run against a mocked `fetch`, or against a fake provider.
