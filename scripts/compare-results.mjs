// Compare the newest benchmark reports of two result directories (for example, a pull request's
// base and head measured on the same CI runner) and print a Markdown summary.
//
//   node scripts/compare-results.mjs --base <results-dir> --head <results-dir>
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

const readArgument = (name) => {
  const index = process.argv.indexOf(name);
  const value = index === -1 ? undefined : process.argv[index + 1];
  if (!value) throw new Error(`${name} <results-dir> is required`);
  return value;
};

const baseDirectory = readArgument("--base");
const headDirectory = readArgument("--head");

const kinds = [
  { key: "timing", pattern: /^\d{4}-\d{2}-\d{2}T[\d-]+Z\.json$/ },
  { key: "memory", pattern: /^memory-.+\.json$/ },
  { key: "checkers", pattern: /^vize-checkers-.+\.json$/ },
];

/** Report file names embed an ISO timestamp, so the lexicographically last file is the newest. */
function newest(directory, pattern) {
  const file = readdirSync(directory)
    .filter((name) => pattern.test(name))
    .sort()
    .at(-1);
  return file ? JSON.parse(readFileSync(join(directory, file), "utf8")) : undefined;
}

const load = (directory) =>
  Object.fromEntries(kinds.map(({ key, pattern }) => [key, newest(directory, pattern)]));

const base = load(baseDirectory);
const head = load(headDirectory);

const seconds = (ms) => `${(ms / 1000).toFixed(3)} s`;
const gib = (bytes) => `${(bytes / 1024 ** 3).toFixed(2)} GiB`;

/** Lower is better for every metric here; a ratio below 1 means head improved. */
function change(baseValue, headValue) {
  const ratio = headValue / baseValue;
  const percent = (ratio - 1) * 100;
  const sign = percent > 0 ? "+" : "";
  const mark = percent <= -3 ? " 🟢" : percent >= 3 ? " 🔴" : "";
  return `${sign}${percent.toFixed(1)}%${mark}`;
}

/** Ranges that overlap cannot be told apart with this few samples. */
const overlaps = (left, right) => left.min <= right.max && right.min <= left.max;

function table({ title, columns, baseResults, headResults, keyOf, labelOf, metric, format }) {
  if (!baseResults || !headResults) return `## ${title}\n\nNo report on one side; skipped.\n`;
  const baseByKey = new Map(baseResults.map((result) => [keyOf(result), result]));
  const rows = headResults
    .map((headResult) => ({ headResult, baseResult: baseByKey.get(keyOf(headResult)) }))
    .sort((left, right) => metric(left.headResult).median - metric(right.headResult).median)
    .map(({ headResult, baseResult }) => {
      const headMetric = metric(headResult);
      if (!baseResult) {
        return `| ${labelOf(headResult)} | — | ${format(headMetric.median)} | new | — |`;
      }
      const baseMetric = metric(baseResult);
      return `| ${labelOf(headResult)} | ${format(baseMetric.median)} | ${format(headMetric.median)} | ${change(baseMetric.median, headMetric.median)} | ${overlaps(baseMetric, headMetric) ? "yes" : "no"} |`;
    });
  return `## ${title}

| ${columns} | Base | Head | Change | Ranges overlap |
| --- | ---: | ---: | ---: | :---: |
${rows.join("\n")}
`;
}

const environment = head.timing?.environment ?? head.memory?.environment;
const describe = (report) =>
  report.results.map((result) => result.label).find((label) => /tsrs/.test(label)) ?? "";

const sections = [
  "# Benchmark comparison (base → head)",
  "",
  environment
    ? `Head environment: ${environment.cpu}, ${environment.logicalCpus} logical CPUs, ${(environment.totalMemoryBytes / 1024 ** 3).toFixed(0)} GiB RAM, Node.js ${environment.node}, ${environment.platform}. Medians; 🟢/🔴 mark changes of 3% or more. Overlapping ranges mean the difference is within noise.`
    : "",
  "",
  base.timing && head.timing
    ? `- Base: ${describe(base.timing)}\n- Head: ${describe(head.timing)}\n`
    : "",
  table({
    title: "End-to-end time",
    columns: "Checker (id)",
    baseResults: base.timing?.results,
    headResults: head.timing?.results,
    keyOf: (result) => result.id,
    labelOf: (result) => `\`${result.id}\``,
    metric: (result) => ({ median: result.medianMs, min: result.minMs, max: result.maxMs }),
    format: seconds,
  }),
  table({
    title: "Peak process-tree RSS",
    columns: "Checker (id)",
    baseResults: base.memory?.results,
    headResults: head.memory?.results,
    keyOf: (result) => result.id,
    labelOf: (result) => `\`${result.id}\``,
    metric: (result) => ({
      median: result.medianPeakTreeRssBytes,
      min: result.minPeakTreeRssBytes,
      max: result.maxPeakTreeRssBytes,
    }),
    format: gib,
  }),
  table({
    title: "`vize check` checker-worker scaling",
    columns: "Checker workers",
    baseResults: base.checkers?.results,
    headResults: head.checkers?.results,
    keyOf: (result) => result.checkers,
    labelOf: (result) => String(result.checkers),
    metric: (result) => ({ median: result.medianMs, min: result.minMs, max: result.maxMs }),
    format: seconds,
  }),
];

console.log(sections.join("\n"));
