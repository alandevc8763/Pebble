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
  <img src="docs/img/pebble-zh-TW.png" alt="Pebble 的書籤清單、巢狀收藏夾，以及匯入與匯出畫面" width="1000" />
</p>

## 功能

- **天生離線**：書籤存在這個瀏覽器裡，擴充本身也被禁止連線到任何地方
- **書籤多也很快**：以 1 萬筆測試書籤，在 Apple 晶片的 Mac 上約 0.13 秒開啟
- **照你的方式整理**：巢狀收藏夾、標籤、備註、最愛，還有可以還原的垃圾桶
- **邊打邊搜尋**：標題、網址、備註，以及 `#設計` 這樣的標籤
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

### 多台裝置

設定裡的**匯出檔案**會產生 `pebble-日期.json`，包含所有書籤、收藏夾和標籤。在另一台裝置匯入時是合併，不是覆蓋：

- 兩台都改過同一筆書籤時，採用較晚的修改。比較以整筆為單位，並依各裝置的時鐘
- 兩台各自建立的相同網址或同名收藏夾，會合成一筆
- 刪除也會帶過去，舊檔不會讓已永久刪除的書籤復活
- 重複匯入同一個檔案不會有任何變化

要讓兩台一致，需要雙向各做一次：A 匯出給 B，B 再匯出給 A。

### 從 Raindrop.io 搬過來

1. 在 Raindrop.io 開啟 Settings → Backups，建立備份並下載 HTML 檔
2. 在 Pebble 開啟設定，選擇該檔案
3. 確認數量後按**匯入**

會讀取標題、網址、收藏夾、標籤、備註、最愛和日期，不含封面、螢光標註和上傳的檔案。同一網址只保留一筆。Raindrop.io 沒有公開說明匯出檔的欄位，所以刪除那邊的資料前，請先抽查幾筆。

### 語言

Pebble 會跟隨系統語言：系統是繁體中文就顯示繁體中文，其他一律顯示英文。隨時可以在「設定 → 語言」更改。

## 專案架構

```text
src/
  model.ts        資料格式、合併、搜尋、收藏夾樹，全部是純函式
  files.ts        匯出格式，以及 Pebble、HTML、CSV 的讀取
  db.ts           IndexedDB，一次變更就是一個交易
  store.ts        狀態，以及介面能執行的所有動作
  i18n.ts         語言選擇與文字
  panel.tsx       介面
  virtual.tsx     只繪製可見列的清單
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
