# Vue typecheck benchmark

A reproducible large-project benchmark for five Vue type-checking paths:

1. `vue-tsc` with TypeScript 6
2. Vue Language Tools' Content Mapper with TypeScript 7.1 (`tsc`)
3. Vue Language Tools' Content Mapper with `tsrs`
4. Vize's Content Mapper with TypeScript 7.1 (`tsc`)
5. Vize's Content Mapper with `tsrs`

Both `tsrs` paths are also measured with tsrs' opt-in `--fast` preset. Those two rows are reported
separately because `--fast` may diverge from the pinned TypeScript behavior.

The corpus contains 2,500 generated Vue SFCs connected as 20-component dependency DAG clusters.
Components exercise typed props, emits, slots, discriminated unions, exposed methods, and typed
`useTemplateRef()` access. Twelve intentional type-error sites are spread across `<script setup>` and
templates. Package versions are pinned in the lockfile.

## Run

Requirements: [Vite+](https://viteplus.dev/) 1.3.0.

```sh
vp install --frozen-lockfile
vp run verify
vp run benchmark
vp run benchmark:vize-checkers
vp run benchmark:memory
```

`vp run verify` first requires an exact match on file, line, column, and TypeScript diagnostic code
for all twelve intentional errors, with zero extra diagnostics. The benchmark then performs no warmup
and five measured fresh-process runs per checker. Vite+ task caching, compiler incremental state,
Content Mapper caches, and `.tsbuildinfo` are not used. The operating system page cache is not
flushed. Commands are rotated between iterations to reduce order bias. Both raw samples and a
Markdown summary are written to `benchmark/results/`.

`vp run benchmark:vize-checkers` separately measures `vize check` with `--servers 1` fixed and
`--checkers 1,2,4,8`. Every fresh-process sample must pass the same exact diagnostic parity gate.
Keeping the Corsa process count fixed isolates checker-worker scaling instead of changing two
parallelism controls at once. `vize check` persists a virtual project and `.tsbuildinfo` under the
user cache directory, so every sample runs with a fresh, empty `HOME` to keep that state cold.
Override the matrix with, for example, `vp run benchmark:vize-checkers --checkers 1,2,3,4 --runs 3`.

`vp run benchmark:memory` measures peak memory separately from wall time. Content Mappers run as
child processes, so it samples the resident set size (RSS) of the whole spawned process tree with
`ps` every 100 ms and records both the peak tree total and the largest single process. It runs the
seven checker commands and `vize check` with `--checkers 1,2,4,8` three times each, and every sample
must pass the same diagnostic parity gate. RSS counts shared pages once per process, so the totals
are a comparison aid rather than exact physical memory. Use `--runs`, `--interval`, and
`--vize-checkers 1,8` or `--vize-checkers none` to change the matrix.

Run an individual checker with Vite+:

```sh
vp run check:vue-tsc
vp run check:vue-tsgo
vp run check:vue-tsrs
vp run check:vize-tsgo
vp run check:vize-tsrs
vp run check:vue-tsrs-fast
vp run check:vize-tsrs-fast
```

The standalone `vize check` path is tracked separately because it is not a Content Mapper and can
serve projects before TypeScript 7.1:

```sh
vp run check:vize-cli
```

It is intentionally excluded from the five-way Content Mapper table so that unlike pipelines are
not presented as interchangeable.

### CI comparison

The [`benchmark`](./.github/workflows/benchmark.yml) workflow runs on pull requests that touch
dependencies, scripts, the corpus, or tsconfig files, and on demand through `workflow_dispatch`
(`base-ref`, `runs`, and `memory-runs` inputs). It checks out the base and head revisions into one
`macos-15` job, alternates base and head for timing, `vize check` scaling, and peak memory, and
writes a base → head table to the job summary. The new reports are uploaded as the
`benchmark-results` artifact.

GitHub-hosted runners are shared VMs with fewer cores than the recorded machine, so use the CI run
to see whether a version bump moves each lane, not as the published figures. Compare two result
directories locally with:

```sh
vp run compare --base <base-results-dir> --head <head-results-dir>
```

## Recorded result

Measured on 2026-12-07: Apple M5 Pro, 48 GiB RAM, Node.js 26.13.1,
`vize@0.857.0`, `tsrs@7.1.0-rc.1`, `@vue/content-mapper@4.0.0-alpha.3`, `vue@3.5.44`,
`vue-tsc@3.3.14`; zero warmups and five fresh-process runs:

| Checker                                   |   Median |           Range | Speedup vs vue-tsc |
| ----------------------------------------- | -------: | --------------: | -----------------: |
| Vize Content Mapper + tsrs                |  1.245 s |   1.221–1.651 s |             20.27x |
| Vize Content Mapper + TypeScript 7.1 beta |  3.180 s |   3.033–3.917 s |              7.93x |
| Vue Content Mapper + tsrs                 |  5.957 s |   5.853–6.278 s |              4.24x |
| Vue Content Mapper + TypeScript 7.1 beta  |  7.118 s |   7.039–7.673 s |              3.54x |
| vue-tsc + TypeScript 6                    | 25.233 s | 24.453–25.860 s |              1.00x |

The same run measured both `tsrs` paths with `--fast`:

| Checker                    | Default | `--fast` | Speedup from `--fast` | Speedup vs vue-tsc |
| -------------------------- | ------: | -------: | --------------------: | -----------------: |
| Vize Content Mapper + tsrs | 1.245 s |  0.610 s |                 2.04x |             41.35x |
| Vue Content Mapper + tsrs  | 5.957 s |  5.570 s |                 1.07x |              4.53x |

See the [Markdown report](./benchmark/results/2026-12-07T03-44-48Z.md) and
[raw JSON](./benchmark/results/2026-12-07T03-44-48Z.json). Every measured invocation passed the exact
12-diagnostic parity gate, including both `--fast` paths.

tsrs targets TypeScript 7.1.1-rc; the separate `tsc` lanes remain pinned to 7.1.0-beta,
and vue-tsc uses TypeScript 6.0.3. Diagnostic parity here applies to this synthetic corpus.
Other applications and system processes remained active during measurement. These are absolute
results from this session, without a paired old/new version comparison. Raw JSON records load
averages, exact versions, the lockfile hash, and every sample; compare ranges as well as medians.

### `vize check` checker-worker scaling

With the same machine and corpus, fixing `--servers 1` and changing only `--checkers` produced:

| Checker workers per Corsa process |  Median |         Range | Speedup vs 1 checker |
| --------------------------------: | ------: | ------------: | -------------------: |
|                                 1 | 4.806 s | 4.617–5.004 s |                1.00x |
|                                 2 | 3.254 s | 3.218–3.321 s |                1.48x |
|                                 4 | 2.578 s | 2.525–2.938 s |                1.86x |
|                                 8 | 2.416 s | 2.204–2.530 s |                1.99x |

See the [checker-scaling report](./benchmark/results/vize-checkers-2026-12-07T03-46-01Z.md) and
[raw JSON](./benchmark/results/vize-checkers-2026-12-07T03-46-01Z.json). Each of the 20 measured invocations independently
passed the exact 12-diagnostic parity gate. Each invocation used a fresh HOME.

### Peak memory

With the same versions, `vp run benchmark:memory` recorded the following peak RSS of each process
tree (median of three runs, sampled every 100 ms):

| Checker                                   | Peak tree RSS | Largest process | Processes | vs vue-tsc |
| ----------------------------------------- | ------------: | --------------: | --------: | ---------: |
| Vize Content Mapper + tsrs `--fast`       |      1.08 GiB |        0.98 GiB |         2 |      0.29x |
| Vize Content Mapper + tsrs                |      1.18 GiB |        1.08 GiB |         2 |      0.32x |
| Vue Content Mapper + tsrs `--fast`        |      1.51 GiB |        1.00 GiB |         3 |      0.41x |
| Vue Content Mapper + tsrs                 |      1.55 GiB |        0.96 GiB |         3 |      0.42x |
| Vue Content Mapper + TypeScript 7.1 beta  |      2.65 GiB |        1.66 GiB |         3 |      0.72x |
| Vize Content Mapper + TypeScript 7.1 beta |      2.81 GiB |        2.71 GiB |         2 |      0.76x |
| vue-tsc + TypeScript 6                    |      3.68 GiB |        3.68 GiB |         1 |      1.00x |

See the [memory report](./benchmark/results/memory-2026-12-07T03-49-23Z.md) and
[raw JSON](./benchmark/results/memory-2026-12-07T03-49-23Z.json), which also include `vize check` with 1, 2, 4, and 8 checkers.
All 33 memory measurements passed the exact 12-diagnostic parity gate. Shared pages are counted
once per process, so process-tree RSS is a comparison aid rather than exact physical memory.

## Performance target

The long-term target is a complete cold check of the 2,500-SFC corpus in less than 500 ms, including
process startup and diagnostics. This repository records the end-to-end result. The corresponding
Vize work needs lower-level Rust benchmarks for file discovery and reads, SFC parsing, template AST
construction, virtual TypeScript generation, source-map lookup, dependency-graph construction, and
allocation counts/bytes. The target does not permit a daemon, incremental compiler state, or a
persisted mapper cache. Vize tracks the type-checker throughput work in
[`ubugeeei-prod/vize#7698`](https://github.com/ubugeeei-prod/vize/issues/7698).

`vue-tsc` and TypeScript 6 are isolated in
[`tools/vue-tsc/package.json`](./tools/vue-tsc/package.json), while the root project owns TypeScript
7.1, tsrs, and both Content Mappers. This keeps the incompatible TypeScript major versions in one
workspace without changing the benchmark corpus. Its Node.js process has an explicit 4 GiB old-space
limit so the same 2,500-SFC command works under Node.js 24 and 26.

To regenerate the checked-in corpus or change its size:

```sh
vp run generate
COMPONENT_COUNT=3000 vp run generate
```

## Configurations

- [`tsconfig.vue-tsc.json`](./tsconfig.vue-tsc.json) uses `vue-tsc@3.3.14` and TypeScript 6.0.3.
- [`tsconfig.vue-content-mapper.json`](./tsconfig.vue-content-mapper.json) selects
  `@vue/content-mapper@4.0.0-alpha.3`.
- [`tsconfig.vize-content-mapper.json`](./tsconfig.vize-content-mapper.json) selects
  `vize@0.857.0`.

Both Content Mapper configurations run unchanged on `typescript@7.1.0-beta` and
`tsrs@7.1.0-rc.1`; only the executable changes. tsrs now targets TypeScript 7.1.1-rc,
while the separate `tsc` lanes remain pinned to 7.1.0-beta. The diagnostic gate checks parity
on this corpus across those versions. The `--fast` rows add only that flag.

Content Mappers execute external programs, so the TypeScript and tsrs commands explicitly pass
`--runExternalCode`.

## Caveats

- This is a synthetic throughput benchmark, not a claim that every real project has the same shape.
- Content Mappers and Vue Language Tools v4 are beta/alpha software. Expect behavior and performance
  to change.
- The benchmark checks diagnostics rather than declaration emit or editor latency.
- Results are most useful when comparing all five commands on the same machine and checkout.
