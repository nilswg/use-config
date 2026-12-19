# @nilswg/use-config

Easy to use and manage your configurations



## 🛫 開發

```bash
pnpm install
pnpm run dev
```

## ⚔️ 測試

0.2.0 跨框架設定與 TypeScript 7 升級分析 · [繁體中文](docs/typescript-7.md) · [English](docs/typescript-7.en.md)

```bash
pnpm run test
```

## 🛠️ 建置

```bash
pnpm run build
```

## 🚀 發佈

```bash
pnpm run publish
```



## 使用範例

`useConfig` 從目前工作目錄下的 `./configurations` 同步讀取設定。可用 `configDir` 指定其他目錄。

```ts
import { useConfig, ProcessVariable, type UseConfigOptions } from "@nilswg/use-config";

const options: UseConfigOptions = { defaultConfigName: "dev" };
const config = useConfig<{ port: number }>(options);
const requested = ProcessVariable().get("c");
```

設定名稱依序取自 `configName`、命令列參數、`defaultConfigName`。三者都沒有提供時會拋出錯誤。預設參數為 `$c=名稱`，在 shell 中請用單引號避免變數展開。

```sh
node ./test.js '$c=prod'
```

要使用 `node ./test.js --config prod`，請改用以下選項。

```js
const config = useConfig({ flag: "--", configKey: "config", delimiter: " " });
```

## 設定檔格式

依序尋找 `config.<名稱>` 加上 `.json`、`.jsonc`、`.ts`、`.js`、`.mjs`、`.cjs`，讀取第一個符合的檔案。JSON 和 JSONC 允許註解與尾逗號。

例如 `configurations/config.prod.ts` 可以寫成

```ts
type Config = { port: number; hosts: string[] };
const config = { port: 8080, hosts: ["api.example.com"] } satisfies Config;
export default config;
```

JS／TS 檔請匯出一個設定物件。支援 ESM 的 `export default`、`export const config = …`、`export { config }`，以及 CommonJS 的 `module.exports = …`、`module.exports.config = …`、`exports.config = …`。可直接匯出物件或指向同檔宣告的物件。

## 0.2.0 靜態解析限制

執行時使用 Babel 解析 JS／TS，無須安裝 TypeScript。支援 TypeScript 7。型別註記、型別斷言與 `satisfies` 不會觸發型別檢查，`useConfig<T>()` 也不會在執行時驗證資料結構。

- 可使用字串、數字、布林值、`null`、陣列和巢狀物件。雙引號字串可直接包含單引號。
- 只讀取靜態初始值。解析器不載入匯入的模組、不執行設定檔，也不套用後續賦值。
- 物件內的變數引用、簡寫屬性、展開、計算鍵、模板字串、函式呼叫、運算式與 `process.env` 都不支援。請在呼叫端處理動態值。
- 語法錯誤或不支援的設定值會拋出錯誤。解析診斷只提供檔名、簡短原因與可取得的位置，避免顯示設定內容。
