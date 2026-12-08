---
icon: simple/claude
---

# Claude Code入口

**目錄**

- [這個project是什麼](#這個project是什麼)
- [開始工作前](#開始工作前)
- [常用指令](#常用指令)
- [工作規則](#工作規則)
- [和使用者溝通](#和使用者溝通)

> [!NOTE]
> 這一頁是Claude Code的project入口。project根目錄的`CLAUDE.md`用`@docs/tutorials/claude-code.md`匯入這一頁，所以每次開新對話都會自動讀到。要改入口內容，改這一頁就好。

## 這個project是什麼

- **內容**：個人技術文檔網站，目前有Tutorials（網站本身的教學）和K8S Deep Dive（Kubernetes / 容器學習筆記）兩個分類。
- **工具**：[Zensical](https://zensical.org/)，config file是`zensical.toml`，文章在`docs/`。
- **發佈**：GitHub repo `megleet/tech-docs`，push到`main`後由GitHub Actions發佈到 <https://megleet.github.io/tech-docs/>。

## 開始工作前

1. **先讀排版風格**：寫或改任何文章前，***必須先讀 [網站排版風格](style-guide.md)***（`docs/tutorials/style-guide.md`）。粗體分級、標點、提示框、文章固定結構、顏色和間距都在那裡。
2. **先同步**：使用者有時會直接在GitHub網頁上改文章，所以開工前先`git pull`。
3. **啟動預覽**：在背景執行`zensical serve`，預覽網址是 <http://localhost:8000/tech-docs/>。

## 常用指令

```bash
cd ~/zensical-docs
./.venv/bin/zensical serve           # 預覽（在背景執行）
./.venv/bin/zensical build --clean   # 建置，確認 "No issues found"
git pull                             # 開工前同步
```

**用無頭Chrome檢查JS效果**：圖示、shell上色、青綠色小標題都是`extra.js`在瀏覽器裡加的，建好的HTML裡看不到。

```bash
C="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
"$C" --headless=new --disable-gpu --user-data-dir=<暫存資料夾> \
  --virtual-time-budget=4000 --dump-dom <網址>                    # 看JS執行後的HTML
"$C" --headless=new --disable-gpu --user-data-dir=<暫存資料夾> \
  --virtual-time-budget=4000 --hide-scrollbars \
  --window-size=1300,1300 --screenshot=<輸出.png> <網址>          # 截圖
```

- 長頁面截圖：把`--window-size`的高度設大（例如9000），再用`ffmpeg -vf crop=寬:高:x:y`裁出要看的區塊。
- 帶`#錨點`的網址截圖會是空白，不要用。

## 工作規則

- **改完就驗證**：每次修改後都要建置；改了樣式或JS，就用無頭Chrome截圖確認效果，不要只憑推測。
- **圖下面的說明用circled numbers**：圖裡有①②③時，圖下面的文字寫成`- **<span class="doc-c doc-c-orange">① X</span>**：`，編號和顏色都和圖一致；***不要用`1.` `2.`的ordered list***（見[網站排版風格](style-guide.md)的「文字和圖的編號對應」）。
- **畫圖一定要緊湊（使用者說過無數次）**：***第一版就要緊湊***，不要等使用者說「去掉space」「box緊緊包住內容」。給使用者看任何圖之前，先做完這三步：
  1. **量文字寬度**：用無頭Chrome的canvas `measureText`量出每一段文字的寬度，不要用估的。
  2. **用量到的寬度算尺寸**：box寬 = 左右padding各約6 + icon + 最寬的那行文字；box高只夠放文字；箭頭長度只夠放它的label（約label寬 + 8）；row之間的間距只夠放label。
  3. **viewBox貼齊內容**：外圍只留1～2，沒有空白帶。截圖檢查一次，還看得到大塊空白就再縮。
- **localhost和GitHub都要work**：使用者的每個要求，在local預覽（`zensical serve`）和GitHub Pages（<https://megleet.github.io/tech-docs/>）上都必須正確。
  - 截圖要用***真實頁面***，不要只用自己做的測試HTML。
  - 主題的JS會在瀏覽器裡改寫HTML，例如把每個連結的href改成完整網址，所以測試頁上對，真實頁面不一定對。
  - 不要依賴兩邊不同的東西，例如host、網址開頭是不是`/tech-docs/`。真的要分的話，在JS裡同時處理兩種情況，例如`extra.js`判斷external link時，把`https://megleet.github.io/tech-docs/`也當成站內。
  - push之後，等GitHub Actions部署完，再截圖GitHub上的頁面確認一次。
- **新文章的清單**：
  - front matter加不重複的`icon`；
  - 開頭加只列h2的`**目錄**`；
  - ***每個h3開頭都加emoji和編號***，編號在每個h2底下重新從1開始，例如`### 🌐 1. Source of Truth`；h4不加emoji（見[網站排版風格](style-guide.md)的Emoji）；
  - 加到`zensical.toml`的`nav`；
  - 加到首頁`index.md`的清單；
  - 更新「網站排版風格」裡的圖示表；
  - K8S Deep Dive的新章節：檢查[Reference的進階主題](../k8s-deep-dive/reference.md#進階主題)表格，把對應主題的「本站相關」改連到新章節（例如scheduler、網路、Node上的資源管理），必要時更新「難在哪裡」。
- **右側目錄**：全站顯示h2、h3、h4三層，h3和h4一開始收起、點`>`展開或收起（`extra.js`），不會隨捲動自動展開。不用在front matter加`toc_depth`。
- **改了規則或配色**：同步更新「網站排版風格」頁，下一個對話才會照新規則寫。
- **git**：
  - commit可以在local做；**push一定要等使用者說「push」**；
  - push前先`git fetch`，remote有新commit時用`git rebase origin/main`合併，**不要force push**；
  - commit訊息最後加上Claude共同作者那一行。
- **SSH**：`github.com`用`~/.ssh/id_ed25519_megleet`（GitHub帳號megleet），config在`~/.ssh/config`，不要改。

## 和使用者溝通

- **語言**：用**繁體中文**回覆。回覆和文章一樣，***中英文之間不留空格***，也不用「遞迴」這個詞，寫recursive。
- **回饋方式**：使用者常用截圖指出要改的地方，並用「再暗一點點」「再小一點點」這種方式微調顏色和間距。每次只做小幅調整，改完告訴使用者具體數值（例如行高1.55 → 1.45）。
- **意思不明確時**：先說出自己的理解再動手；如果有兩種解讀，可以兩個都小幅調整，並說明怎麼還原。
- **參考資料過時時**：使用者貼的資料有過時的資訊（舊版本、deprecated的API或參數、已移除的功能、不再主流的工具），在回覆裡逐項提醒「原文X已過時，文章改寫成Y」；文章本身只寫最新的做法，不寫過去和現在的比較。
- **使用者中途插話**：馬上把新要求一起處理，並在回報裡說明。
- **回報**：說清楚改了哪些檔案、驗證了什麼、哪些沒有實際看過，以及是否已經commit / push。
