# @nilswg/use-config 技術分析｜跨框架共用 TypeScript 設定與 TS 7 升級可行性

繁體中文 · [English](typescript-7.en.md) · 2026-12-20 · 0.1.3（`565a571`）→ 0.2.0 本機候選版本

## 摘要

**在同步讀取、設定檔不執行、維持既有公開 API 三項條件下，升級至 TypeScript 7.1.2 可行。** 關鍵在於把「讀取 TS 格式的資料」與「用 TypeScript 編譯套件」分開。0.2.0 使用 Babel 解析靜態資料，TypeScript 只在開發與建置階段參與。

60 項測試全部通過。從本機安裝包讀取 13 份現有設定，在 Node、Bun 各自的 CJS、ESM 入口共 52 次比對皆與舊版一致。另以 Next.js 和 Vite 的設定載入器確認同一份 TS 資料可供兩者使用。結論適用於套件及所測的設定入口，完整應用程式升級仍需分別驗證。

## 1. 問題定義與使用情境

同一個產品可能有 Next.js 網站、使用 Vite 的 React 或 Vue 後台，以及獨立建置腳本。它們都需要知道目前部署在哪個路徑，卻使用不同的設定鍵。若每個專案各自維護一份環境判斷與路徑，調整預覽環境時就可能只更新其中一份。

`useConfig<T>()` 把「選哪份資料」集中處理，框架入口只負責把資料轉成自己的選項。實際案例中，wmox 的前台與後台分別從各自的 `vite.config.ts` 指向同一個 `../../configs`，傳入環境名稱，缺省時使用 `local`。以下用虛構路徑重現這個模式。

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

| 使用端 | 設定如何對應 | 證據 |
| --- | --- | --- |
| [Next.js](https://nextjs.org/docs/app/api-reference/config/next-config-js/basePath) | `basePath` 決定部署子路徑，建置時確定 | 16.2.6 的 production build 設定載入器回傳 `/preview` |
| [Vite](https://vite.dev/config/shared-options.html#base) | `base` 指定公開基底路徑 | 8.4.4 的 `loadConfigFromFile` 在 production 模式讀到 `/preview` |
| [Astro](https://docs.astro.build/en/reference/configuration-reference/#base) | 在 `astro.config.mjs` 讀取相同資料後傳入 `defineConfig({ base: site.publicPath })` | 依官方設定介面推導，未執行 Astro |

這裡有兩層檔案。框架會執行自己的設定入口；套件以檔案系統讀取 `config.preview.ts`，不執行其中的程式碼。請在建置工具或伺服器端呼叫套件，只將明確可公開的欄位送到瀏覽器。解析錯誤隱去內容，無法防止呼叫端自行公開機密。

[名稱選擇](../src/core.ts) 依序採用 `configName`、命令列參數、`defaultConfigName`。相對路徑從工作目錄解析。預設目錄為 `./configurations`，同名檔案依 JSON、JSONC、TS、JS、MJS、CJS 的順序取第一份。範例中的 `satisfies` 只有在設定檔納入型別檢查時才會檢查欄位；`useConfig<T>()` 不會在執行期驗證資料結構。

## 2. 升級障礙與方案評估

0.1.3 用 `ts.transpileModule()` 消去型別語法，再用正規表示式找物件、改寫鍵名與引號、移除註解，最後交給 `JSON.parse()`。轉譯只負責產生 JS 文字。遇到巢狀物件時，擷取到第一個右大括號就結束的規則會過早截斷資料。

先固定舊版程式與 44 項測試，切換 TypeScript 版本。以下是前期隔離實驗，與後面的正式工作樹分開計算。

| TypeScript | 0.1.3 測試 | 建置 |
| --- | ---: | --- |
| 5.3.3 | 44/44 | 通過 |
| 6.0.3 | 44/44 | 通過 |
| 7.1.2 | 19/44 | JS 產生成功，宣告建置在匯入 typescript 時出現 TS2307 |

結果指向舊實作對 TypeScript API 與建置工具的依賴。25 項失敗可能來自同一個共用入口，不能據此推論有 25 個獨立缺陷，也沒有證據指向第三方套件的安全漏洞。

| 做法 | 取捨 |
| --- | --- |
| 用 Bun 直接 import 設定檔 | 能處理 TS，但會執行頂層程式碼及匯入的模組，違反靜態讀取的要求。 |
| 改用 typescript/sync | 前期實驗在 Node 24.24.0 可用，Bun 1.4.0 在 stdout._handle.fd 失敗。仍需處理轉譯後的 JS。 |
| 用 Babel AST 讀取靜態值（採用） | 根據語法節點區分字串、註解、物件與陣列。保留同步 API，執行時不依賴 TypeScript。 |

[解析器](../src/parse.ts) 只解開型別包裝、定位單一匯出物件，再遞迴讀取允許的值。JSON／JSONC 走去註解與 JSON.parse。JS／TS 只讀初始值，忽略後續賦值，物件內的呼叫、運算、變數引用、展開和模板字串都會被拒絕。建置則讓 tsup 輸出 JS，另由 TS 7 產生宣告，便於分辨是哪一步失敗。

## 3. 驗證策略與判定準則

[測試案例](../__tests__/index.test.ts) 示範三種互補的判斷方式。

1. **先寫出正確答案。** [ex8](../configurations/config.ex8.ts) 的雙引號字串含有合法單引號。舊測試要求拋錯，等於把舊缺陷當規格。新版改為逐字比對結果。若只追求新舊一致，這項修正反而會被判成失敗。
2. **讓不該發生的行為可被觀察。** 測試資料刻意匯入不存在的模組並在頂層 throw。仍能讀出指定物件，表示該路徑未載入模組或執行頂層敘述。另用函式呼叫、環境變數等反例確認不支援的值會拋錯。
3. **連失敗時的輸出也要驗。** 舊版會把處理中的設定文字附到錯誤。現在用虛構的 PRIVATE_VALUE 製造 JS、TS、JSON 錯誤，同時檢查有檔名且沒有該值。只測「有拋錯」會漏掉資訊外洩。

## 4. 實測結果與適用範圍

環境為 pnpm 11.22.0、Node 24.24.0、Bun 1.4.0。以本機 npm tarball 安裝到獨立目錄，避免原始碼目錄的開發依賴掩蓋漏列的依賴。

| 檢查 | 實測結果 | 能抓到什麼 |
| --- | --- | --- |
| Jest | 60/60，原有 44 項中修正 ex8，再新增 16 項 | 靜態值、錯誤處理與 API 行為回歸 |
| check-types、build | TS 7.1.2 通過，產生 index.js、index.mjs、index.d.ts 與其引用的宣告 | 原始碼型別錯誤、JS 或宣告產生失敗 |
| 獨立安裝 | 直接依賴只有 @babel/parser、@luxass/strip-json-comments，無 TypeScript | 缺少執行依賴、匯出入口或檔案 |
| 消費端 strict + NodeNext | TS 6.0.3、7.1.2 各編譯 .mts、.cts 成功 | 消費端找不到宣告、公開型別無法使用 |
| 六種格式、CLI 與預設值 | 下表四種組合皆通過 | require 與 import 入口、參數選擇或副檔名處理錯誤 |

| 執行環境 | CJS 與舊版深度相等 | ESM 與舊版深度相等 |
| --- | ---: | ---: |
| Node 24.24.0 | 13/13 | 13/13 |
| Bun 1.4.0 | 13/13 | 13/13 |

每次用同一環境的 0.1.3（搭配 TS 6.0.3）讀取 wmox 10 份、Mofish Game 3 份設定，以 isDeepStrictEqual 比較完整結果。**52 次比對來自 13 份不同設定**。這只證明這批輸入的結果一致，無法保證任意 JS 語意、其他執行環境或所有依賴的安全性。沒有執行漏洞稽核。

## 5. 重現方法

在 repo 根目錄使用 Bash。先跑第一段即可驗證公開範例，不需要私人設定。需要 Node、pnpm、npm、Bun。若本機已有 TS 6.0.3，可設定 TS6_BIN 為其 tsc 絕對路徑，否則下方會透過 pnpm 取得指定版本。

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

[執行範例](verification/verify.mjs) 要複製到消費端目錄，因為套件解析會從腳本所在位置開始。[型別範例](verification/consumer.mts) 複製成兩個副檔名，讓編譯器分別走 ESM 與 CommonJS。實測使用本機 TS 6 與離線快取。npm pack 只產生本機檔案。

### 選用的真實設定比對

切到上一段印出的消費端目錄。將 BASELINE 設為已安裝且具備相依套件的 0.1.3 套件目錄，CONFIG_A、CONFIG_B 設為兩個設定目錄的絕對路徑。勿將私人設定、原始錯誤或物件差異提交到 repo。

```bash
node verify.mjs compare "$BASELINE" "$CONFIG_A" "$CONFIG_B" &&
bun verify.mjs compare "$BASELINE" "$CONFIG_A" "$CONFIG_B"
```

腳本從 config.*.ts 取得設定名稱，再走公開 API 的副檔名優先序。重跑前確認沒有同名檔案遮蔽目標，並核對分母是否符合預期。比對失敗時只輸出統計或固定訊息並回傳非零狀態。先縮小到單一目錄，再用假資料重現差異，判斷應修程式或更新預期值，最後把最小案例留在 Jest。

### 框架設定載入測試

完成建置後，回到 repo 根目錄執行下列命令。[隔離範例](verification/frameworks/check.mjs) 使用 Node 24.24.0，驗證兩個設定鍵的值。Next.js 使用內部載入器，升級框架後若入口失效，請先確認測試工具本身。此步驟未啟動服務、建置完整網站或檢查瀏覽器路由。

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
