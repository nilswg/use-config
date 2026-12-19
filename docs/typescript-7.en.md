# @nilswg/use-config engineering report | Sharing TypeScript configuration across frameworks and assessing TypeScript 7 compatibility

[繁體中文](typescript-7.md) · English · 2026-12-20 · 0.1.3 (`565a571`) to local 0.2.0 candidate

## Executive summary

**The package can move to TypeScript 7.1.2 while preserving synchronous reads, the public API, and the requirement that configuration data never execute.** The key decision was to separate reading data written in TypeScript from compiling the package. Version 0.2.0 uses Babel to parse static data. TypeScript remains a development and build dependency.

All 60 tests passed. The locally packaged candidate matched the previous release in 52 comparisons across 13 existing configurations, two runtimes, and two module formats. Next.js and Vite also loaded the same TypeScript data through their respective configuration loaders. These findings establish feasibility at the package and configuration boundaries. Each application still needs its own upgrade validation.

## 1. Problem and use case

A product may have a Next.js website, a React or Vue dashboard built with Vite, and standalone build scripts. Each needs the deployment path, but each tool calls it something different. When every project maintains its own environment selection and path values, a preview deployment can change in one project and remain stale in another.

`useConfig<T>()` centralizes the choice of data file. Each framework maps the returned data to its own options. In the wmox repository, the public site and admin dashboard both point their respective `vite.config.ts` files at `../../configs`, supply an environment name, and fall back to `local`. The following example illustrates the pattern with a synthetic path.

```ts
// configurations/config.preview.ts
type SiteConfig = { publicPath: string };
export default { publicPath: "/preview" } satisfies SiteConfig;
```

```js
// next.config.mjs
import { useConfig } from "@nilswg/use-config";

const site = useConfig({ configName: "preview" });
export default { basePath: site.publicPath };
```

```ts
// vite.config.ts
import { useConfig } from "@nilswg/use-config";

const site = useConfig<{ publicPath: string }>({ configName: "preview" });
export default { base: site.publicPath };
```

| Consumer | Mapping | Evidence |
| --- | --- | --- |
| [Next.js](https://nextjs.org/docs/app/api-reference/config/next-config-js/basePath) | `basePath` sets the deployment subpath at build time | The 16.2.6 production build configuration loader returned `/preview` |
| [Vite](https://vite.dev/config/shared-options.html#base) | `base` sets the public base path | In 8.4.4, `loadConfigFromFile` returned `/preview` in production mode |
| [Astro](https://docs.astro.build/en/reference/configuration-reference/#base) | Read the same data in `astro.config.mjs` and pass `defineConfig({ base: site.publicPath })` | Proposed mapping based on the documented interface. Astro was not run. |

The framework executes its own configuration entry point. The package reads `config.preview.ts` from the filesystem without running its contents. Call it from build tooling or server code and pass only explicitly public fields to the browser. Redacting parser diagnostics cannot prevent an application from publishing its own secrets.

[Selection logic](../src/core.ts) checks `configName`, the CLI argument, then `defaultConfigName`. Relative paths resolve from the working directory. The default directory is `./configurations`. For matching names, the first available extension wins in this order — JSON, JSONC, TS, JS, MJS, CJS. The example's `satisfies` constraint is checked only when the data file participates in type checking. The generic argument to `useConfig<T>()` provides no runtime schema validation.

## 2. Upgrade failure and design alternatives

Version 0.1.3 called `ts.transpileModule()` to erase type syntax. It then used regular expressions to extract an object, rewrote keys and quotes, stripped comments, and called `JSON.parse()`. Transpilation produced JavaScript text. The extraction rule could stop at the first closing brace inside a nested object. Rewriting quotes could also change valid string data.

The initial isolated experiment kept the 0.1.3 source and its 44 tests fixed while varying the compiler version. These are baseline results, separate from the candidate measurements below.

| TypeScript | 0.1.3 tests | Build |
| --- | ---: | --- |
| 5.3.3 | 44/44 | Passed |
| 6.0.3 | 44/44 | Passed |
| 7.1.2 | 19/44 | JavaScript emitted. Declaration generation failed with TS2307 on the typescript import. |

The results implicated the old dependency on the TypeScript API and build tooling. A shared entry point can account for many failures. The 25 failing tests do not establish 25 independent defects or a security vulnerability in a dependency.

| Approach | Assessment |
| --- | --- |
| Import the data file directly in Bun | Handles TS syntax but runs top-level statements and imports, violating the static-read requirement. |
| Switch to typescript/sync | The prototype worked on Node 24.24.0 and failed at stdout._handle.fd on Bun 1.4.0. It still left JavaScript text to process. |
| Read static values from a Babel AST (selected) | Syntax nodes distinguish strings, comments, objects, and arrays. Reads remain synchronous without a runtime dependency on TypeScript. |

The [parser](../src/parse.ts) unwraps type syntax, identifies a single exported object, and recursively reads supported literal values. JSON and JSONC use comment stripping and JSON.parse. JS and TS reads capture the initializer and ignore subsequent mutations. Calls, arithmetic, nested variable references, spreads, and template literals are rejected. In the build, tsup emits JavaScript and TypeScript 7 emits declarations separately, so failures can be attributed to a specific stage.

## 3. Validation strategy and acceptance criteria

A successful read can still return the wrong value. The [test suite](../__tests__/index.test.ts) uses three complementary checks.

1. **Specify an independent expected result.** [Fixture ex8](../configurations/config.ex8.ts) contains a valid apostrophe inside a double-quoted string. The old test expected an exception, encoding a parser defect as expected behavior. The revised assertion checks the exact string. Blind agreement with the old release would penalize this fix.
2. **Make unintended execution observable.** A fixture imports a nonexistent module and throws at the top level. Returning the expected object demonstrates that this path neither loads that module nor executes the throw. Negative cases also require calls and environment lookups inside values to fail.
3. **Inspect failure output.** The old implementation appended configuration text to errors. Synthetic JS, TS, and JSON failures containing PRIVATE_VALUE must identify the file without revealing the marker. An assertion that only checks for an exception would miss disclosure.

## 4. Results and limits

The test environment used pnpm 11.22.0, Node 24.24.0, and Bun 1.4.0. Installing a local npm tarball in a separate directory kept development dependencies in the source tree from masking missing runtime dependencies.

| Check | Observed result | Failure it can detect |
| --- | --- | --- |
| Jest | 60/60 including the revised ex8 case and 16 new cases | Regressions in values, errors, or API behavior |
| check-types and build | TS 7.1.2 passed. Output included index.js, index.mjs, index.d.ts and referenced declarations. | Source type errors or failed JS or declaration emission |
| Isolated installation | Direct dependencies were @babel/parser and @luxass/strip-json-comments. No TypeScript runtime dependency. | Missing dependencies, entry points, or packaged files |
| Strict NodeNext consumer | TS 6.0.3 and 7.1.2 each compiled .mts and .cts | Unresolvable declarations or unusable public types |
| Six formats, CLI selection and fallback | Passed in all four combinations below | Broken require/import entry points, argument handling, or extension lookup |

| Runtime | CJS deep equality | ESM deep equality |
| --- | ---: | ---: |
| Node 24.24.0 | 13/13 | 13/13 |
| Bun 1.4.0 | 13/13 | 13/13 |

On each runtime, 0.1.3 with TS 6.0.3 supplied reference values for ten wmox configurations and three Mofish Game configurations. The harness compared complete results with isDeepStrictEqual. **The 52 comparisons represent 13 unique configurations.** Agreement covers those inputs only. It does not establish arbitrary JavaScript semantics, support for untested environments, or dependency security. No vulnerability audit was performed.

## 5. Reproduction

Run the following Bash block from the repository root with Node, pnpm, npm, and Bun available. The public examples require no private data. Set TS6_BIN to an absolute path to an existing TS 6.0.3 compiler or let pnpm fetch that version.

```bash
(
  set -e
  pnpm install --frozen-lockfile
  pnpm test --runInBand
  pnpm run check-types
  pnpm run build
  root=$PWD
  work=$(mktemp -d)
  echo "Consumer directory: $work"
  (cd dist && npm pack --ignore-scripts --pack-destination "$work")
  cp docs/verification/{verify.mjs,consumer.mts} "$work/"
  cd "$work"
  cp consumer.mts consumer.cts
  echo '{"private":true}' > package.json
  pnpm add --ignore-scripts ./nilswg-use-config-*.tgz
  node verify.mjs '$c=ts'
  bun verify.mjs '$c=ts'
  args=(--strict --module nodenext --outDir out consumer.mts consumer.cts)
  if [[ -n "${TS6_BIN:-}" ]]; then
    "$TS6_BIN" "${args[@]}"
  else
    pnpm --package=typescript@6.0.3 dlx tsc "${args[@]}"
  fi
  "$root/node_modules/.bin/tsc" "${args[@]}"
)
```

Copy the [runtime harness](verification/verify.mjs) into the consumer directory so imports resolve from that location. The [type fixture](verification/consumer.mts) is copied under two extensions to exercise ESM and CommonJS resolution. The recorded consumer run used a local TS 6 compiler and an offline package cache. npm pack produces a local archive only.

### Optional comparison with existing configurations

Change to the printed consumer directory. Set BASELINE to the installed 0.1.3 package directory with its dependencies available. Set CONFIG_A and CONFIG_B to absolute paths to two configuration directories. Keep private files, raw errors, and object diffs out of version control.

```bash
node verify.mjs compare "$BASELINE" "$CONFIG_A" "$CONFIG_B" &&
bun verify.mjs compare "$BASELINE" "$CONFIG_A" "$CONFIG_B"
```

The harness discovers names from config.*.ts and then uses the public API's normal extension precedence. Check for shadowing files and verify the denominator. On failure the harness reports counts or a fixed message and exits with a nonzero status. Narrow differences to one directory, reproduce with synthetic data, determine the intended behavior, and add the minimal case to Jest.

### Framework configuration loaders

After building, return to the repository root and run the block below. The [isolated example](verification/frameworks/check.mjs) checked both configuration values under Node 24.24.0. It uses an internal Next.js loader. If that entry point changes after an upgrade, check the harness first. This test starts no server, builds no complete site, and does not exercise browser routing.

```bash
(
  set -e
  work=$(mktemp -d)
  (cd dist && npm pack --ignore-scripts --pack-destination "$work")
  cp -R docs/verification/frameworks/. "$work/"
  cd "$work"
  echo '{"private":true,"type":"module"}' > package.json
  pnpm add --ignore-scripts ./nilswg-use-config-*.tgz next@16.2.6 vite@8.4.4 react@19.3.1 react-dom@19.3.1
  NEXT_TELEMETRY_DISABLED=1 node check.mjs
)
```
