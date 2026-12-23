<div align="center">
  <img src="static/icons/128.png" alt="" width="88" />
  <h1>Pebble</h1>
  <p><b>完全存在你裝置上的 Chrome 書籤側邊欄。沒有帳號、沒有伺服器、不連網。</b></p>
  <p><a href="README.md">English</a> · 繁體中文</p>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-2f6b62?style=flat-square" alt="授權：MIT"></a>
  <img src="https://img.shields.io/badge/Chrome-120%2B-2f6b62?style=flat-square" alt="Chrome 120 以上">
  <img src="https://img.shields.io/badge/network-none-2f6b62?style=flat-square" alt="不連網">
</div>

<p align="center">
  <img src="docs/img/pebble-zh-TW.png" alt="Pebble 將同一份書籤依資料夾、標籤分組，以及依時間分組的封面卡片" width="1000" />
</p>

## 功能

- **天生離線**：書籤存在這個瀏覽器裡，擴充本身也被禁止連線到任何地方
- **書籤多也很快**：以 1 萬筆測試書籤，在 Apple 晶片的 Mac 上約 0.13 秒開啟
- **全部在一棵樹裡**：多層資料夾就地展開，捲動時上層會固定在頂端
- **四種分組方式**：資料夾、標籤、網站、時間，各有自己的階層
- **清單或封面卡片**：封面是在你自己的裝置上拍下的，不會從網路下載
- **整理很快**：拖曳書籤和資料夾、一次選取多筆來移動或加標籤，都能復原
- **知道你在哪一頁**：底部會顯示目前頁面存了沒、存在哪裡
- **邊打邊搜尋**：標題、網址、備註、資料夾，以及 `#設計` 這樣的標籤
- **用檔案帶到其他裝置**：匯出再匯入，Pebble 會合併兩邊的書籤
- **從別處搬進來**：可匯入 Raindrop.io 的 HTML、CSV，以及瀏覽器的 HTML
- **兩種語言**：繁體中文與英文，並支援淺色與深色外觀

## 快速開始

需要 Chrome 120 以上，以及 Node.js 18 以上。

```bash
git clone https://github.com/alandevc8763/Pebble.git
cd Pebble
npm install
npm run build
```

1. 開啟 `chrome://extensions`，打開**開發人員模式**
2. 選**載入未封裝項目**，指定 `dist` 資料夾
3. 點工具列上的 Pebble 圖示，或按 `Ctrl+.`（Mac 為 `⌘+.`）

**更新**

```bash
git pull && npm install && npm run build
```

接著到 `chrome://extensions` 按 Pebble 的重新載入。不要移除再安裝，移除 Pebble 會刪掉書籤。

## 資料安全

- **移除 Pebble 或清除它的資料，書籤就會消失。** 請定期匯出，設定裡會顯示上次匯出的時間
- 匯出檔是未加密的 JSON
- 匯入前會先顯示將變更的內容；寫入時要嘛全部成功，要嘛完全不寫
- 移到垃圾桶可以復原，從垃圾桶永久刪除則不行

權限說明與問題回報方式請見 [SECURITY.md](SECURITY.md)。

## 功能細節

### 分組

| 分組方式 | 階層 |
| --- | --- |
| 資料夾 | 層數不限，把資料夾拖進另一個就能巢狀 |
| 標籤 | 用斜線分層：`設計/字體` 會出現在 `設計` 底下。有多個標籤的書籤會出現在每個標籤裡 |
| 網站 | 每個網站一組，數量多的在前 |
| 時間 | 今天、昨天、過去 7 天與 30 天，再往前依年、月 |

**顯示選項**可以調整版面（清單、緊湊清單或封面卡片）、排序、書籤開在新分頁或目前分頁，以及全部展開或收合。這些設定只記在各裝置上，不會寫進匯出檔。

### 封面

其他書籤工具會下載封面圖片。Pebble 不使用網路，所以封面由自己產生：

- 開啟**設定 → 封面**後，Pebble 會在你儲存頁面時拍下看得到的部分；側邊欄開著時，開啟還沒有封面的已存頁面也會拍。這項功能預設關閉，開啟時 Chrome 會先詢問是否允許存取網站
- 也可以在編輯書籤時自己選一張圖片
- 沒有封面的書籤，會顯示各自配色的簡單卡片

封面就是你當時看到的畫面，已登入的頁面可能包含私人內容。除非匯出時選擇包含封面，否則封面只留在這台裝置。

### 滑鼠與鍵盤

- 把書籤拖到資料夾、標籤、最愛或垃圾桶。網頁上的連結也能直接拖進資料夾或標籤
- 滑鼠移到網站圖示上會出現勾選框，`Shift` 加點擊可選取一段範圍
- 按 `/` 搜尋，`↓` 進入清單。在清單裡，`←` `→` 收合與展開，`Enter` 開啟，`Space` 選取，`E` 編輯，`Delete` 移到垃圾桶

### 多台裝置

設定裡的**匯出檔案**會產生 `pebble-日期.json`，包含所有書籤、資料夾和標籤，也可以選擇包含封面。在另一台裝置匯入時是合併，不是覆蓋：

- 兩台都改過同一筆書籤時，採用較晚的修改。比較以整筆為單位，並依各裝置的時鐘
- 兩台各自建立的相同網址或同名資料夾，會合成一筆
- 刪除也會帶過去，舊檔不會讓已永久刪除的書籤復活
- 重複匯入同一個檔案不會有任何變化

要讓兩台一致，需要雙向各做一次：A 匯出給 B，B 再匯出給 A。

### 從 Raindrop.io 搬過來

1. 在 Raindrop.io 開啟 Settings → Backups，建立備份並下載 HTML 檔
2. 在 Pebble 開啟設定，選擇該檔案
3. 確認數量後按**匯入**

會讀取標題、網址、資料夾、標籤、備註、最愛和日期，不含封面、螢光標註和上傳的檔案。同一網址只保留一筆。Raindrop.io 沒有公開說明匯出檔的欄位，所以刪除那邊的資料前，請先抽查幾筆。

### 語言

Pebble 會跟隨系統語言：系統是繁體中文就顯示繁體中文，其他一律顯示英文。隨時可以在「設定 → 語言」更改。

## 專案架構

```text
src/
  model.ts        資料格式、合併、搜尋，全部是純函式
  tree.ts         依資料夾、標籤、網站、時間分組與排序，全部是純函式
  covers.ts       拍下並縮小封面圖片
  files.ts        匯出格式，以及 Pebble、HTML、CSV 的讀取
  db.ts           IndexedDB，一次變更就是一個交易
  store.ts        狀態，以及介面能執行的所有動作
  i18n.ts         語言選擇與文字
  panel.tsx       頁面配置：頂部、分組切換、底部列
  outline.tsx     階層樹：每一列、拖曳、鍵盤操作
  sheets.tsx      編輯、資料夾選擇器、設定
  ui.tsx          共用小元件
  virtual.tsx     計算哪些列看得到，只繪製那些列
  background.ts   點工具列圖示時開啟側邊欄
  locales/        en.json、zh-TW.json
static/           Manifest、HTML、CSS、圖示
test/             合併測試，以及模擬兩台裝置的瀏覽器測試
```

資料只往一個方向流動：`panel` 呼叫 `store` 的動作，`store` 更新畫面、透過 `db` 寫入，再通知其他開著的側邊欄。寫入失敗時，畫面會回到實際儲存的內容。執行時只依賴 Preact 和它的 signals 函式庫。

## 參與貢獻

歡迎回報問題和送出 pull request，請先看 [CONTRIBUTING.md](CONTRIBUTING.md)。

## 授權

[MIT](LICENSE)。Pebble 是獨立專案，與 Raindrop.io 沒有關係。README 的編排參考了 [Mole](https://github.com/tw93/Mole)。
