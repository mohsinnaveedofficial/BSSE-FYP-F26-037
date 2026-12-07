# Attribution ranker comparison

dataset v1.2.0 (content ac9c6b0839c1)
real examples: 9 from 4 distinct scenarios; synthetic examples: 21 (kept separate)
ALL METRICS ARE INDICATIVE ONLY: fewer than 20 real examples.

Rankers: A latest = Baseline A: latest commit; B file-overlap = Baseline B: file overlap only; C LLM (stub) = Baseline C: LLM only (stub, not implemented); Heuristic = Heuristic (hand-set weights); Heur.+msg kw = Heuristic + message keywords (reference, leaky on old runs); Existing (port) = Existing backend ranker (port, reference)

### Real examples, all splits  [indicative only]

| slice                         | ex | A latest                     | B file-overlap               | C LLM (stub) | Heuristic                    | Heur.+msg kw                 | Existing (port)              |
|-------------------------------|----|------------------------------|------------------------------|--------------|------------------------------|------------------------------|------------------------------|
| overall                       | 9  | 0.57/0.57/0.68 (n=7) nc=0.78 | 0.57/0.71/0.71 (n=7) nc=0.78 | n/i          | 0.71/1.00/0.81 (n=7) nc=0.89 | 1.00/1.00/1.00 (n=7) nc=0.89 | 0.57/0.71/0.71 (n=7) nc=0.78 |
| fault_type=null_deref         | 6  | 0.50/0.50/0.62 (n=6) nc=1.00 | 0.50/0.67/0.67 (n=6) nc=1.00 | n/i          | 0.67/1.00/0.78 (n=6) nc=1.00 | 1.00/1.00/1.00 (n=6) nc=1.00 | 0.50/0.67/0.67 (n=6) nc=1.00 |
| fault_type=infrastructure     | 2  | -/-/- (n=0) nc=0.00          | -/-/- (n=0) nc=0.00          | n/i          | -/-/- (n=0) nc=0.50          | -/-/- (n=0) nc=0.50          | -/-/- (n=0) nc=0.00          |
| fault_type=latency_regression | 1  | 1.00/1.00/1.00 (n=1) nc=1.00 | 1.00/1.00/1.00 (n=1) nc=1.00 | n/i          | 1.00/1.00/1.00 (n=1) nc=1.00 | 1.00/1.00/1.00 (n=1) nc=1.00 | 1.00/1.00/1.00 (n=1) nc=1.00 |
| difficulty=easy               | 3  | 1.00/1.00/1.00 (n=3) nc=1.00 | 1.00/1.00/1.00 (n=3) nc=1.00 | n/i          | 1.00/1.00/1.00 (n=3) nc=1.00 | 1.00/1.00/1.00 (n=3) nc=1.00 | 1.00/1.00/1.00 (n=3) nc=1.00 |
| difficulty=medium             | 3  | 1.00/1.00/1.00 (n=1) nc=0.33 | 1.00/1.00/1.00 (n=1) nc=0.33 | n/i          | 1.00/1.00/1.00 (n=1) nc=0.67 | 1.00/1.00/1.00 (n=1) nc=0.67 | 1.00/1.00/1.00 (n=1) nc=0.33 |
| difficulty=hard               | 3  | 0.00/0.00/0.25 (n=3) nc=1.00 | 0.00/0.33/0.33 (n=3) nc=1.00 | n/i          | 0.33/1.00/0.56 (n=3) nc=1.00 | 1.00/1.00/1.00 (n=3) nc=1.00 | 0.00/0.33/0.33 (n=3) nc=1.00 |
| multi_suspect                 | 3  | 0.00/0.00/0.25 (n=3) nc=1.00 | 0.00/0.33/0.33 (n=3) nc=1.00 | n/i          | 0.33/1.00/0.56 (n=3) nc=1.00 | 1.00/1.00/1.00 (n=3) nc=1.00 | 0.00/0.33/0.33 (n=3) nc=1.00 |
| near_miss                     | 6  | 0.50/0.50/0.62 (n=6) nc=1.00 | 0.50/0.67/0.67 (n=6) nc=1.00 | n/i          | 0.67/1.00/0.78 (n=6) nc=1.00 | 1.00/1.00/1.00 (n=6) nc=1.00 | 0.50/0.67/0.67 (n=6) nc=1.00 |

cells: top-1 / top-3 / MRR (n = examples with a code culprit), nc = no-code-culprit accuracy over all examples in the slice; n/i = not implemented

### Real held-out split  [indicative only]

held-out examples: 0. no real held-out example exists; no held-out evaluation is possible

### Where each ranker puts the culprit, real examples  [indicative only]

| example                                                                         | fault              | diff   | near-miss | saved existing | A latest | B file-overlap | C LLM (stub) | Heuristic | Heur.+msg kw | Existing (port) |
|---------------------------------------------------------------------------------|--------------------|--------|-----------|----------------|----------|----------------|--------------|-----------|--------------|-----------------|
| 20261130T075124Z/nest-null-deref-orders                                         | null_deref         | easy   | no        | 1              | 1/1      | 1/1            | n/i          | 1/1       | 1/1          | 1/1             |
| 20261130T082421Z/nest-null-deref-orders                                         | null_deref         | easy   | yes       | 1              | 1/4      | 1/4            | n/i          | 1/4       | 1/4          | 1/4             |
| 20261130T103456782Z-nest-infra-bad-env/nest-infra-bad-env                       | infrastructure     | medium | no        | -              | nc=0.00  | nc=0.00        | n/i          | nc=0.00   | nc=0.00      | nc=0.00         |
| 20261130T103822808Z-nest-multi-suspect-null-deref/nest-multi-suspect-null-deref | null_deref         | hard   | yes       | 4              | 4/7      | 4/7            | n/i          | 3/7       | 1/7          | 4/7             |
| 20261203T081418576081Z/nest-latency-regression-orders                           | latency_regression | medium | yes       | 1              | 1/4      | 1/4            | n/i          | 1/4       | 1/4          | 1/4             |
| 20261203T082003336795Z/nest-infra-bad-env                                       | infrastructure     | medium | no        | -              | nc=0.00  | nc=0.00        | n/i          | nc=1.00*  | nc=1.00*     | nc=0.00         |
| 20261203T082526866635Z/nest-multi-suspect-null-deref                            | null_deref         | hard   | yes       | 4              | 4/7      | 4/7            | n/i          | 3/7       | 1/7          | 4/7             |
| 20261203T105942761638Z/nest-null-deref-orders                                   | null_deref         | easy   | yes       | 1              | 1/4      | 1/4            | n/i          | 1/4       | 1/4          | 1/4             |
| 20261203T110431960035Z/nest-multi-suspect-null-deref                            | null_deref         | hard   | yes       | 4              | 4/7      | 2/7            | n/i          | 1/7       | 1/7          | 2/7             |

rank/candidates for code culprits; for infrastructure examples nc = no-code score (* = predicts no code culprit). 'saved existing' = rank in the backend's saved suspects.

### Spotlight: 20261130T103822808Z-nest-multi-suspect-null-deref/nest-multi-suspect-null-deref  [indicative only]

culprit 23eaff9; saved backend ranker placed it 4

- A latest: culprit at rank 4
    1. 521cf52 1.000  chore: release housekeeping 3
    2. c28bf67 0.500  refactor: clarify comments in src/users/users.controller.ts
    3. d9e3ed0 0.333  refactor: clarify comments in src/orders/orders.controller.t
    4. 23eaff9 0.250  feat(orders): include order notes in detail response <- culprit
    5. 08157e8 0.200  chore: tag release baseline v1.1.0
    6. 4b614ad 0.167  refactor(users): minor formatting comment
    7. 03e3be4 0.143  refactor(orders): minor formatting comment
- B file-overlap: culprit at rank 4
    1. 521cf52 0.000  chore: release housekeeping 3
    2. c28bf67 0.000  refactor: clarify comments in src/users/users.controller.ts
    3. d9e3ed0 0.000  refactor: clarify comments in src/orders/orders.controller.t
    4. 23eaff9 0.000  feat(orders): include order notes in detail response <- culprit
    5. 08157e8 0.000  chore: tag release baseline v1.1.0
    6. 4b614ad 0.000  refactor(users): minor formatting comment
    7. 03e3be4 0.000  refactor(orders): minor formatting comment
- C LLM (stub): not implemented
- Heuristic: culprit at rank 3
    1. c28bf67 1.327  refactor: clarify comments in src/users/users.controller.ts
       reasons: changes application source code; 2nd newest commit; 15% of the lines changed in the release
    2. d9e3ed0 1.277  refactor: clarify comments in src/orders/orders.controller.t
       reasons: changes application source code; 3rd newest commit; 15% of the lines changed in the release
    3. 23eaff9 1.227  feat(orders): include order notes in detail response <- culprit
       reasons: changes application source code; 4th newest commit; 15% of the lines changed in the release
    4. 4b614ad 1.088  refactor(users): minor formatting comment
       reasons: changes application source code; 6th newest commit; 8% of the lines changed in the release
    5. 03e3be4 1.038  refactor(orders): minor formatting comment
       reasons: changes application source code; 8% of the lines changed in the release
    6. 521cf52 -1.623  chore: release housekeeping 3
       reasons: documentation-only change (lowers suspicion); newest commit in the release; 15% of the lines changed in the release
    7. 08157e8 -1.785  chore: tag release baseline v1.1.0
       reasons: documentation-only change (lowers suspicion); 23% of the lines changed in the release; 5th newest commit
- Heur.+msg kw: culprit at rank 1
    1. 23eaff9 1.227  feat(orders): include order notes in detail response <- culprit
    2. c28bf67 0.827  refactor: clarify comments in src/users/users.controller.ts
    3. d9e3ed0 0.777  refactor: clarify comments in src/orders/orders.controller.t
    4. 4b614ad 0.588  refactor(users): minor formatting comment
    5. 03e3be4 0.538  refactor(orders): minor formatting comment
    6. 08157e8 -1.785  chore: tag release baseline v1.1.0
    7. 521cf52 -2.323  chore: release housekeeping 3
- Existing (port): culprit at rank 4
    1. 521cf52 30.000  chore: release housekeeping 3
    2. c28bf67 25.000  refactor: clarify comments in src/users/users.controller.ts
    3. d9e3ed0 20.000  refactor: clarify comments in src/orders/orders.controller.t
    4. 23eaff9 15.000  feat(orders): include order notes in detail response <- culprit
    5. 08157e8 10.000  chore: tag release baseline v1.1.0
    6. 4b614ad 10.000  refactor(users): minor formatting comment
    7. 03e3be4 10.000  refactor(orders): minor formatting comment

### Spotlight: 20261203T082526866635Z/nest-multi-suspect-null-deref  [indicative only]

culprit 90c4163; saved backend ranker placed it 4

- A latest: culprit at rank 4
    1. 4481a33 1.000  chore: release housekeeping 3
    2. 3a2fe55 0.500  refactor: clarify comments in src/users/users.controller.ts
    3. c1b1e08 0.333  refactor: clarify comments in src/orders/orders.controller.t
    4. 90c4163 0.250  feat(orders): include order notes in detail response <- culprit
    5. 08157e8 0.200  chore: tag release baseline v1.1.0
    6. 4b614ad 0.167  refactor(users): minor formatting comment
    7. 03e3be4 0.143  refactor(orders): minor formatting comment
- B file-overlap: culprit at rank 4
    1. 4481a33 0.000  chore: release housekeeping 3
    2. 3a2fe55 0.000  refactor: clarify comments in src/users/users.controller.ts
    3. c1b1e08 0.000  refactor: clarify comments in src/orders/orders.controller.t
    4. 90c4163 0.000  feat(orders): include order notes in detail response <- culprit
    5. 08157e8 0.000  chore: tag release baseline v1.1.0
    6. 4b614ad 0.000  refactor(users): minor formatting comment
    7. 03e3be4 0.000  refactor(orders): minor formatting comment
- C LLM (stub): not implemented
- Heuristic: culprit at rank 3
    1. 3a2fe55 1.327  refactor: clarify comments in src/users/users.controller.ts
       reasons: changes application source code; 2nd newest commit; 15% of the lines changed in the release
    2. c1b1e08 1.277  refactor: clarify comments in src/orders/orders.controller.t
       reasons: changes application source code; 3rd newest commit; 15% of the lines changed in the release
    3. 90c4163 1.227  feat(orders): include order notes in detail response <- culprit
       reasons: changes application source code; 4th newest commit; 15% of the lines changed in the release
    4. 4b614ad 1.088  refactor(users): minor formatting comment
       reasons: changes application source code; 6th newest commit; 8% of the lines changed in the release
    5. 03e3be4 1.038  refactor(orders): minor formatting comment
       reasons: changes application source code; 8% of the lines changed in the release
    6. 4481a33 -1.623  chore: release housekeeping 3
       reasons: documentation-only change (lowers suspicion); newest commit in the release; 15% of the lines changed in the release
    7. 08157e8 -1.785  chore: tag release baseline v1.1.0
       reasons: documentation-only change (lowers suspicion); 23% of the lines changed in the release; 5th newest commit
- Heur.+msg kw: culprit at rank 1
    1. 90c4163 1.227  feat(orders): include order notes in detail response <- culprit
    2. 3a2fe55 0.827  refactor: clarify comments in src/users/users.controller.ts
    3. c1b1e08 0.777  refactor: clarify comments in src/orders/orders.controller.t
    4. 4b614ad 0.588  refactor(users): minor formatting comment
    5. 03e3be4 0.538  refactor(orders): minor formatting comment
    6. 08157e8 -1.785  chore: tag release baseline v1.1.0
    7. 4481a33 -2.323  chore: release housekeeping 3
- Existing (port): culprit at rank 4
    1. 4481a33 30.000  chore: release housekeeping 3
    2. 3a2fe55 25.000  refactor: clarify comments in src/users/users.controller.ts
    3. c1b1e08 20.000  refactor: clarify comments in src/orders/orders.controller.t
    4. 90c4163 15.000  feat(orders): include order notes in detail response <- culprit
    5. 08157e8 10.000  chore: tag release baseline v1.1.0
    6. 4b614ad 10.000  refactor(users): minor formatting comment
    7. 03e3be4 10.000  refactor(orders): minor formatting comment

### Spotlight: 20261203T110431960035Z/nest-multi-suspect-null-deref  [indicative only]

culprit 9902e46; saved backend ranker placed it 4

- A latest: culprit at rank 4
    1. ce48ccf 1.000  perf(changelog): small change in changelog (#7277)
    2. 22a55d2 0.500  fix(users): revise users behaviour (#7922)
    3. b704860 0.333  perf(orders): follow-up for orders (#8307)
    4. 9902e46 0.250  feat(orders): follow-up for orders (#4447) <- culprit
    5. b77bfdc 0.200  feat(changelog): revise changelog behaviour (#9052)
    6. 5543f27 0.167  perf(users): small change in users (#9779)
    7. f0e2f52 0.143  fix(orders): align orders with release plan (#1488)
- B file-overlap: culprit at rank 2
    1. b704860 0.777  perf(orders): follow-up for orders (#8307)
    2. 9902e46 0.777  feat(orders): follow-up for orders (#4447) <- culprit
    3. f0e2f52 0.777  fix(orders): align orders with release plan (#1488)
    4. 22a55d2 0.173  fix(users): revise users behaviour (#7922)
    5. 5543f27 0.173  perf(users): small change in users (#9779)
    6. ce48ccf 0.000  perf(changelog): small change in changelog (#7277)
    7. b77bfdc 0.000  feat(changelog): revise changelog behaviour (#9052)
- C LLM (stub): not implemented
- Heuristic: culprit at rank 1
    1. 9902e46 6.136  feat(orders): follow-up for orders (#4447) <- culprit
       reasons: changes src/orders/orders.controller.ts, named in the stack frames; changes the function that contains the failing line; changes application source code
    2. b704860 4.025  perf(orders): follow-up for orders (#8307)
       reasons: changes src/orders/orders.controller.ts, named in the stack frames; changes application source code; changes code 13 line(s) from the failing line
    3. f0e2f52 3.811  fix(orders): align orders with release plan (#1488)
       reasons: changes src/orders/orders.controller.ts, named in the stack frames; changes application source code; changes code 12 line(s) from the failing line
    4. 22a55d2 1.845  fix(users): revise users behaviour (#7922)
       reasons: changes application source code; changes src/users/users.controller.ts, named in the stack frames; 2nd newest commit
    5. 5543f27 1.607  perf(users): small change in users (#9779)
       reasons: changes application source code; changes src/users/users.controller.ts, named in the stack frames; 6th newest commit
    6. ce48ccf -1.623  perf(changelog): small change in changelog (#7277)
       reasons: documentation-only change (lowers suspicion); newest commit in the release; 15% of the lines changed in the release
    7. b77bfdc -1.785  feat(changelog): revise changelog behaviour (#9052)
       reasons: documentation-only change (lowers suspicion); 23% of the lines changed in the release; 5th newest commit
- Heur.+msg kw: culprit at rank 1
    1. 9902e46 6.136  feat(orders): follow-up for orders (#4447) <- culprit
    2. b704860 4.025  perf(orders): follow-up for orders (#8307)
    3. f0e2f52 4.011  fix(orders): align orders with release plan (#1488)
    4. 22a55d2 2.045  fix(users): revise users behaviour (#7922)
    5. 5543f27 1.607  perf(users): small change in users (#9779)
    6. ce48ccf -1.623  perf(changelog): small change in changelog (#7277)
    7. b77bfdc -1.785  feat(changelog): revise changelog behaviour (#9052)
- Existing (port): culprit at rank 2
    1. b704860 100.000  perf(orders): follow-up for orders (#8307)
    2. 9902e46 100.000  feat(orders): follow-up for orders (#4447) <- culprit
    3. f0e2f52 100.000  fix(orders): align orders with release plan (#1488)
    4. 22a55d2 50.000  fix(users): revise users behaviour (#7922)
    5. 5543f27 50.000  perf(users): small change in users (#9779)
    6. ce48ccf 30.000  perf(changelog): small change in changelog (#7277)
    7. b77bfdc 10.000  feat(changelog): revise changelog behaviour (#9052)

## Synthetic examples (21)

synthetic: derived from fault recipes, not evidence of real-world performance; indicative only

### Synthetic, all  [synthetic, indicative only]

| slice                          | ex | A latest                      | B file-overlap                | C LLM (stub) | Heuristic                     | Heur.+msg kw                  | Existing (port)               |
|--------------------------------|----|-------------------------------|-------------------------------|--------------|-------------------------------|-------------------------------|-------------------------------|
| overall                        | 21 | 0.90/0.90/0.93 (n=21) nc=1.00 | 0.90/1.00/0.95 (n=21) nc=1.00 | n/i          | 1.00/1.00/1.00 (n=21) nc=1.00 | 0.95/1.00/0.98 (n=21) nc=1.00 | 0.95/1.00/0.98 (n=21) nc=1.00 |
| fault_type=bad_dependency_bump | 2  | 1.00/1.00/1.00 (n=2) nc=1.00  | 1.00/1.00/1.00 (n=2) nc=1.00  | n/i          | 1.00/1.00/1.00 (n=2) nc=1.00  | 1.00/1.00/1.00 (n=2) nc=1.00  | 1.00/1.00/1.00 (n=2) nc=1.00  |
| fault_type=config_env_error    | 2  | 1.00/1.00/1.00 (n=2) nc=1.00  | 1.00/1.00/1.00 (n=2) nc=1.00  | n/i          | 1.00/1.00/1.00 (n=2) nc=1.00  | 1.00/1.00/1.00 (n=2) nc=1.00  | 1.00/1.00/1.00 (n=2) nc=1.00  |
| fault_type=latency_regression  | 2  | 1.00/1.00/1.00 (n=2) nc=1.00  | 1.00/1.00/1.00 (n=2) nc=1.00  | n/i          | 1.00/1.00/1.00 (n=2) nc=1.00  | 0.50/1.00/0.75 (n=2) nc=1.00  | 1.00/1.00/1.00 (n=2) nc=1.00  |
| fault_type=memory_leak         | 2  | 1.00/1.00/1.00 (n=2) nc=1.00  | 1.00/1.00/1.00 (n=2) nc=1.00  | n/i          | 1.00/1.00/1.00 (n=2) nc=1.00  | 1.00/1.00/1.00 (n=2) nc=1.00  | 1.00/1.00/1.00 (n=2) nc=1.00  |
| fault_type=migration_break     | 2  | 1.00/1.00/1.00 (n=2) nc=1.00  | 1.00/1.00/1.00 (n=2) nc=1.00  | n/i          | 1.00/1.00/1.00 (n=2) nc=1.00  | 1.00/1.00/1.00 (n=2) nc=1.00  | 1.00/1.00/1.00 (n=2) nc=1.00  |
| fault_type=null_deref          | 4  | 0.75/0.75/0.81 (n=4) nc=1.00  | 0.75/1.00/0.88 (n=4) nc=1.00  | n/i          | 1.00/1.00/1.00 (n=4) nc=1.00  | 1.00/1.00/1.00 (n=4) nc=1.00  | 1.00/1.00/1.00 (n=4) nc=1.00  |
| fault_type=silent_wrong_output | 2  | 1.00/1.00/1.00 (n=2) nc=1.00  | 1.00/1.00/1.00 (n=2) nc=1.00  | n/i          | 1.00/1.00/1.00 (n=2) nc=1.00  | 1.00/1.00/1.00 (n=2) nc=1.00  | 1.00/1.00/1.00 (n=2) nc=1.00  |
| fault_type=unhandled_exception | 5  | 0.80/0.80/0.85 (n=5) nc=1.00  | 0.80/1.00/0.90 (n=5) nc=1.00  | n/i          | 1.00/1.00/1.00 (n=5) nc=1.00  | 1.00/1.00/1.00 (n=5) nc=1.00  | 0.80/1.00/0.90 (n=5) nc=1.00  |
| difficulty=medium              | 9  | 1.00/1.00/1.00 (n=9) nc=1.00  | 1.00/1.00/1.00 (n=9) nc=1.00  | n/i          | 1.00/1.00/1.00 (n=9) nc=1.00  | 0.89/1.00/0.94 (n=9) nc=1.00  | 1.00/1.00/1.00 (n=9) nc=1.00  |
| difficulty=hard                | 7  | 0.71/0.71/0.79 (n=7) nc=1.00  | 0.71/1.00/0.86 (n=7) nc=1.00  | n/i          | 1.00/1.00/1.00 (n=7) nc=1.00  | 1.00/1.00/1.00 (n=7) nc=1.00  | 0.86/1.00/0.93 (n=7) nc=1.00  |
| difficulty=easy                | 5  | 1.00/1.00/1.00 (n=5) nc=1.00  | 1.00/1.00/1.00 (n=5) nc=1.00  | n/i          | 1.00/1.00/1.00 (n=5) nc=1.00  | 1.00/1.00/1.00 (n=5) nc=1.00  | 1.00/1.00/1.00 (n=5) nc=1.00  |
| multi_suspect                  | 2  | 0.00/0.00/0.25 (n=2) nc=1.00  | 0.00/1.00/0.50 (n=2) nc=1.00  | n/i          | 1.00/1.00/1.00 (n=2) nc=1.00  | 1.00/1.00/1.00 (n=2) nc=1.00  | 0.50/1.00/0.75 (n=2) nc=1.00  |
| near_miss                      | 11 | 0.82/0.82/0.86 (n=11) nc=1.00 | 0.82/1.00/0.91 (n=11) nc=1.00 | n/i          | 1.00/1.00/1.00 (n=11) nc=1.00 | 1.00/1.00/1.00 (n=11) nc=1.00 | 0.91/1.00/0.95 (n=11) nc=1.00 |

cells: top-1 / top-3 / MRR (n = examples with a code culprit), nc = no-code-culprit accuracy over all examples in the slice; n/i = not implemented

| synthetic scenario                 | fault               | diff   | near-miss | A latest | B file-overlap | C LLM (stub) | Heuristic | Heur.+msg kw | Existing (port) |
|------------------------------------|---------------------|--------|-----------|----------|----------------|--------------|-----------|--------------|-----------------|
| fastapi-bad-dep-bump               | bad_dependency_bump | medium | no        | 1/4      | 1/4            | n/i          | 1/4       | 1/4          | 1/4             |
| fastapi-config-env-missing-secret  | config_env_error    | medium | no        | 1/4      | 1/4            | n/i          | 1/4       | 1/4          | 1/4             |
| fastapi-latency-regression-orders  | latency_regression  | medium | no        | 1/4      | 1/4            | n/i          | 1/4       | 2/4          | 1/4             |
| fastapi-memory-leak-orders         | memory_leak         | hard   | no        | 1/4      | 1/4            | n/i          | 1/4       | 1/4          | 1/4             |
| fastapi-migration-break-orders     | migration_break     | medium | no        | 1/4      | 1/4            | n/i          | 1/4       | 1/4          | 1/4             |
| fastapi-multi-suspect-null-deref   | null_deref          | hard   | yes       | 4/7      | 2/7            | n/i          | 1/7       | 1/7          | 1/7             |
| fastapi-null-deref-orders          | null_deref          | easy   | no        | 1/4      | 1/4            | n/i          | 1/4       | 1/4          | 1/4             |
| fastapi-null-deref-users           | null_deref          | medium | no        | 1/4      | 1/4            | n/i          | 1/4       | 1/4          | 1/4             |
| fastapi-silent-wrong-output-orders | silent_wrong_output | hard   | no        | 1/4      | 1/4            | n/i          | 1/4       | 1/4          | 1/4             |
| fastapi-unhandled-exc-orders       | unhandled_exception | easy   | no        | 1/4      | 1/4            | n/i          | 1/4       | 1/4          | 1/4             |
| fastapi-unhandled-exc-users        | unhandled_exception | easy   | no        | 1/4      | 1/4            | n/i          | 1/4       | 1/4          | 1/4             |
| nest-bad-dep-bump                  | bad_dependency_bump | medium | yes       | 1/4      | 1/4            | n/i          | 1/4       | 1/4          | 1/4             |
| nest-config-env-missing-secret     | config_env_error    | medium | yes       | 1/4      | 1/4            | n/i          | 1/4       | 1/4          | 1/4             |
| nest-latency-regression-severe     | latency_regression  | hard   | yes       | 1/4      | 1/4            | n/i          | 1/4       | 1/4          | 1/4             |
| nest-memory-leak-orders            | memory_leak         | hard   | yes       | 1/4      | 1/4            | n/i          | 1/4       | 1/4          | 1/4             |
| nest-migration-break-orders        | migration_break     | medium | yes       | 1/4      | 1/4            | n/i          | 1/4       | 1/4          | 1/4             |
| nest-multi-suspect-unhandled-exc   | unhandled_exception | hard   | yes       | 4/7      | 2/7            | n/i          | 1/7       | 1/7          | 2/7             |
| nest-null-deref-users              | null_deref          | medium | yes       | 1/4      | 1/4            | n/i          | 1/4       | 1/4          | 1/4             |
| nest-silent-wrong-output-orders    | silent_wrong_output | hard   | yes       | 1/4      | 1/4            | n/i          | 1/4       | 1/4          | 1/4             |
| nest-unhandled-exc-orders-items    | unhandled_exception | easy   | yes       | 1/4      | 1/4            | n/i          | 1/4       | 1/4          | 1/4             |
| nest-unhandled-exc-orders-list     | unhandled_exception | easy   | yes       | 1/4      | 1/4            | n/i          | 1/4       | 1/4          | 1/4             |

