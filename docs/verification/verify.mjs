// Copy this file into the isolated consumer so both imports resolve the installed tarball.
import assert from "node:assert/strict";
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { isDeepStrictEqual } from "node:util";

const require = createRequire(import.meta.url);
const builds = [
    ["CJS", require("@nilswg/use-config")],
    ["ESM", await import("@nilswg/use-config")],
];

const formats = {
    json: '{"ok":true}',
    jsonc: '{/* comment */"ok":true,}',
    js: "exports.data = { ok: true }",
    ts: "export default { ok: true } as const",
    mjs: "export const data = { ok: true }",
    cjs: "module.exports = { ok: true }",
};

function smoke() {
    const configDir = fs.mkdtempSync("./fixtures-");
    for (const [name, code] of Object.entries(formats)) {
        fs.writeFileSync(path.join(configDir, `config.${name}.${name}`), code);
    }
    for (const [kind, api] of builds) {
        for (const configName of Object.keys(formats)) {
            assert.deepEqual(api.useConfig({ configDir, configName }), { ok: true });
        }
        assert.equal(api.ProcessVariable().get("c"), "ts");
        assert.deepEqual(api.useConfig({ configDir, defaultConfigName: "missing" }), { ok: true });
        assert.deepEqual(api.useConfig({ configDir, configKey: "missing", defaultConfigName: "js" }), { ok: true });
        console.log(kind, "six formats, CLI and fallback OK");
    }
}

function compare(baseline, directories) {
    const root = fs.realpathSync(baseline);
    if (require(path.join(root, "package.json")).version !== "0.1.3" || !directories.length) throw Error();
    const previous = require(root);
    const inputs = directories.flatMap(configDir => {
        const files = fs.readdirSync(configDir).filter(name => /^config\..+\.ts$/.test(name));
        if (!files.length) throw Error();
        return files.map(name => ({ configDir, configName: name.slice(7, -3) }));
    });
    const expected = inputs.map(options => previous.useConfig(options));
    for (const [kind, api] of builds) {
        // Assertion diffs and old parser errors can contain credentials.
        const matches = inputs.filter((options, i) => isDeepStrictEqual(expected[i], api.useConfig(options))).length;
        console.log(kind, `${matches}/${inputs.length} matched`);
        if (matches !== inputs.length) process.exitCode = 1;
    }
}

if (process.argv[2] === "compare") {
    try {
        compare(process.argv[3], process.argv.slice(4));
    } catch {
        console.error("Comparison failed. Check baseline, directories and config syntax.");
        process.exitCode = 1;
    }
} else {
    smoke();
}
