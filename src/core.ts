import fs from "fs";
import path from "path";
import { parseCodeToConfig } from "./parse";

export { parseCodeToConfig };

/**
 * 使用 config
 *
 * @example
 * ```
 *
 * node ./main.js $c=tsc
 *
 * ```
 *
 * @param options
 * @returns
 */
export function useConfig<TConfig>(options?: Partial<Options>) {
    const args = { ...defaultOptions, ...options };
    return getConfig<TConfig>(getConfigFilePath(getConfigDir(args.configDir), getConfigName(args)));
}

function getConfigName(args: Options) {
    const configName = args.configName || ProcessVariable(args).get(args.configKey) || args.defaultConfigName;
    if (!!configName) return configName;

    // else throw error
    throw new Error(
        [
            logError("\n[nil-config] Config Name Undefined.\n"),
            logError(`  Please set `) +
                logWarn(`${args.flag}${args.configKey}${args.delimiter || " "}CONFIG_NAME`) +
                logError(` in process.argv.\n\n`),
        ].join("\n")
    );
}

function getConfigDir(configDir: string) {
    if (fs.existsSync(configDir)) return configDir;

    // else throw error
    throw new Error(
        [
            logError("\n[nil-config] Config Folder Not Found.\n"),
            logError("  Please check error message below:\n"),
            logError("    " + "wrong folder path: ") + logWarn(path.resolve(process.cwd(), configDir)) + "\n",
            "  \n\n",
        ].join("\n")
    );
}

let instance: ReturnType<typeof _ProcessVariable> | null = null;
let instanceOptions: Parameters<typeof _ProcessVariable>[0] | null = null;

/**
 * 讀取 process.argv 中的變數
 * @param variableName
 * @returns
 */
export function ProcessVariable(
    options: Pick<Options, "delimiter" | "flag"> = {
        delimiter: defaultOptions.delimiter,
        flag: defaultOptions.flag,
    }
) {
    if (!instance || instanceOptions !== options) {
        instanceOptions = options;
        instance = _ProcessVariable(options);
    }
    return instance;
}

/**
 * 讀取 process.argv 中的變數
 * @param variableName
 * @returns
 */
function _ProcessVariable(
    options: Pick<Options, "delimiter" | "flag"> = {
        delimiter: defaultOptions.delimiter,
        flag: defaultOptions.flag,
    }
) {
    if (typeof process === "undefined") {
        return { get: () => undefined };
    }

    const args = process.argv.slice(2);
    const result = args.reduce((acc, cur, i) => {
        if (cur.startsWith(options.flag)) {
            if (!options.delimiter || !options.delimiter.trim()) {
                const name = args[i].replace(options.flag, "");
                const value = args[i + 1];
                acc[name] = value;
            } else {
                const [name, value] = $pair(cur, options.flag, options.delimiter);
                acc[name] = value;
            }
        }
        return acc;
    }, {} as { [key: string]: string });

    return {
        /**
         * @example
         * ```
         * node test.js --test 123
         *
         * ProcessArgv().get('test') // 123
         *
         *
         * node test.js --test=123
         *
         * ProcessArgv().get('test') // 123
         * ```
         */
        get: (variableName: string) => {
            return result?.[variableName] || undefined;
        },
    };
}

/**
 * 解析 process.argv 中，arg 型式為 `[flag][key][delimiter][value]` 的字串
 */
const $pair = (argStr: string, flag: string, delimiter: string) => {
    const pair = argStr.replace(flag, "").split(delimiter);
    if (pair.length === 2) {
        return pair;
    }

    // else throw error
    throw new Error(
        [
            logError("[nil-config] Invalid Process Variable.\n"),
            logError("  Please check error message below:\n"),
            logError("    " + "wrong pattern: ") + logWarn(argStr) + "\n",
            "  \n\n",
        ].join("\n")
    );
};

export const getConfig = <TConfig>(configFilePath: string) => {
    const configFile = fs.readFileSync(configFilePath, "utf-8");
    return parseCodeToConfig(configFile, path.basename(configFilePath)) as TConfig;
};

const extensions = [".json", ".jsonc", ".ts", ".js", ".mjs", ".cjs"];

/**
 * 取得 config 檔案路徑
 * @param configDir  config 檔案所在的資料夾
 * @param configName 根據環境變數來取得對應的 config 名稱
 * @returns
 */
export const getConfigFilePath = (configDir: string, configName: string) => {
    for (const ext of extensions) {
        const res = path.resolve(process.cwd(), configDir, `config.${configName}`) + ext;
        if (fs.existsSync(res)) return res;
    }

    // else throw error
    throw new Error(
        [
            logError("[nil-config] Config Files Not Found.\n"),
            logError("  Please check error message below:\n"),
            logError("    " + "config variable: ") + logWarn(configName) + "\n",
            logError("    " + "folder path: ") + logWarn(path.resolve(process.cwd(), configDir)) + "\n",
            logError("    " + "allowed extension: ") + logWarn(extensions.join(", ")) + "\n",
            "  \n\n",
        ].join("\n")
    );
};

/**
 * delimeter
 */
// export const $delimeter = (delimiter: string) => {
//     return !delimiter ? " " : delimiter;
// };

const logError = (msg: string) => `\x1b[31m${msg}\x1b[0m`;
const logWarn = (msg: string) => `\x1b[33m${msg}\x1b[0m`;

export type Options = {
    configDir: string;
    delimiter: string; // 分隔符號, ex: --test=123, = 就是 delimiter
    flag: string; // 標誌符號, ex: --test=123, -- 就是 flag
    configKey: string;

    /**
     * 直接指定 config 名稱
     */
    configName?: string;

    /**
     * 未指定 configName 且命令列未提供設定名稱時使用。
     */
    defaultConfigName?: string;
};

export type UseConfigOptions = Partial<Options>;
export const defaultOptions: Options = {
    configDir: "./configurations",
    flag: "$",
    configKey: "c",
    delimiter: "=",
};
