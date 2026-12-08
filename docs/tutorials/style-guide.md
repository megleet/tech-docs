---
icon: lucide/palette
---

# 網站排版風格

**目錄**

- [Project概覽](#project概覽)
- [寫作規則](#寫作規則)
- [每篇文章的固定結構](#每篇文章的固定結構)
- [Implementation位置](#implementation位置)
- [工作流程](#工作流程)
- [踩過的坑](#踩過的坑)

> [!NOTE]
> 這一頁是給**新對話**快速了解這個網站的脈絡用的。新增或修改文章前，先讀完這一頁，並照這裡的規則寫。project入口和工作規則見[Claude Code入口](claude-code.md)。

## Project概覽

- **工具**：[Zensical](https://zensical.org/)（Material for MkDocs團隊的接班project），config file是`zensical.toml`。
- **local路徑**：`~/zensical-docs`，Python虛擬環境在`.venv/`。
- **GitHub**：`megleet/tech-docs`（公開repo），remote用SSH：`git@github.com:megleet/tech-docs.git`。
- **網站**：<https://megleet.github.io/tech-docs/>，push到`main`後由GitHub Actions自動發佈。
- **語言**：介面是繁體中文（`zh-TW`），內文以繁體中文為主，技術名詞保留英文。
- **雙重閱讀**：同一份Markdown會在**網站**和**在GitHub上直接打開`.md`檔**兩個地方被閱讀，寫法要在兩邊都正常顯示。

## 寫作規則

### 粗體分三級

| 寫法 | 用途 | 網站上的效果 |
| --- | --- | --- |
| `**一般強調**` | 一般的強調、名詞 | 黑色粗體 |
| `***非常重要***` | 核心結論、關鍵句，一節最多兩三處 | 灰褐色粗體，直體（不是斜體） |
| `- **小標題**：` | 條列開頭的小標題，後面緊接全形冒號 | 青綠色粗體；第二層條列是灰紫紅色粗體；第三層以下是灰藍色粗體 |
| `*小提醒*` | 要注意、但不是重點：例外、條件、容易忽略的細節 | 斜體加黃色虛線底線；裡面夾`**粗體**`時（`*…**重點**…*`）整句一樣斜體加底線，粗體部分保留褐色（`extra.js`加`doc-em-mixed`）；h2下面整行italic的副標題不受影響 |

- ***每一層條列的小標題各用一種顏色***：第一層灰青綠（`--doc-label-color`）、第二層灰紫紅（`--doc-label2-color`）、第三層以下灰藍（`--doc-label3-color`）。新增層級的顏色時，三個都要不一樣，也不要和`***非常重要***`的灰褐撞色。
- ***編號用圓圈數字***：小標題或段落要編號時，寫`**① GC pause**`、`**② I/O stall**`（數字後面空一格），不要寫`1）`、`2）`。使用者說「1）2）3）」時也一樣轉成①②③。子項目要編成`2.1`、`2.2`時，寫`<span class="doc-circ">2.1</span>`，網頁上會把2.1畫在圓圈裡，大小和①一樣（`extra.css`的`.doc-circ`）。要上色時，***不要把span包在另一個span裡***（Office Viewer存檔會把巢狀的span弄亂），圓圈和文字各用一個並排的span，例如`**<span class="doc-circ doc-c doc-c-green">2.1</span> <span class="doc-c doc-c-green">✓ 每個node的順序一樣</span>**`。bullet的小標題用圓圈數字開頭時，***不顯示bullet的點***（`extra.js`加`.doc-numbered`，CSS拿掉點），圓圈數字本身就是記號。程式碼裡的註解不改。
- ***只有條列（`-`、`1.`）開頭的才上色***：一般段落開頭的`**不適合用CRD的場景**：`是黑色粗體。
- 小標題前面可以有emoji，例如`- ✅ **包含了**：`，仍然算小標題。
- 小標題本身是連結時（例如`- **[init container](…)**：`），連結***跟著小標題的顏色***，底線和一般連結一樣粗，不用藍色。樣式在`extra.css`的`strong.doc-label a`。***external link例外***：小標題是external link時（例如Ch-2 Reference的`Distributed Systems lecture series`），維持external link的紫色、斜體、↗，***不用綠色***，因為綠色是重點小標題的顏色。
- 句子中間碰巧接冒號的粗體**不算**小標題，維持黑色。
- 表格裡的粗體一律是黑色粗體，**不另外上色**。

### 中英文之間不留空格

- ***中文和英文、數字之間一律不留空格***：寫`在mount namespace裡`，不要寫`在 mount namespace 裡`。
- 範圍是**全文**：內文、標題、表格、提示框、行內`code`和粗體的交界、程式碼註解、目錄樹的說明文字，以及`zensical.toml`的`nav`導覽列名稱都一樣。英文詞和英文詞之間的空格照常保留，粗體、`code`的交界也一樣：寫`**PostBind** default`，不要寫`**PostBind**default`。
- ***不留空格只適用於同一句裡面***：前一句的結尾和後一句的開頭，一個是中文、一個是英文時，兩句之間要留空格，例如`排完就清掉 PreFilter寫進去`。兩句之間已經有全形句號「。」時，不用再加空格。
- 不用「遞迴」這個詞，一律寫**recursive**。

### 技術名詞用英文

技術名詞直接用英文，不翻成中文：

| 不要寫 | 改寫成 |
| --- | --- |
| 部署 | deploy |
| 作業系統 | OS |
| 宿主機 | host |
| 實體機器、物理機、實體server | physical machine、physical server |
| 雲端、雲端運算、雲端廠商 | cloud、cloud computing、cloud provider（例如cloud VM、cloud API） |
| 叢集、集群 | cluster（「節點」可以保留） |
| 專案 | project |
| 推論、推理（AI模型） | inference（例如inference服務、inference server） |
| 實作、實現 | implement（動詞）、implementation（名詞） |
| 篩選、篩掉、打分、分數 | filter、score（例如filter掉放不下的Node、score最高的Node） |
| 開關、功能開關 | flag、feature flag |
| 資料庫、數據庫 | DB |
| 環境變數 | env var |
| 變數 | var（簡寫見[簡寫對照](../k8s-deep-dive/reference.md#簡寫對照)） |
| 配置、設定（名詞）、設定檔 | config、config file（動詞的「設定網路」「設定propagation」不改） |
| 密碼、帳號 | password、username |
| 憑證、證書 | certificate |
| 投射 | project（例如Projected Volume） |
| （容器的）運行時 | runtime |
| 伺服器 | server |
| 容器 | container |
| 控制面、資料面、控制平面、數據平面 | control plane、data plane（圖裡也一樣） |
| 注入 | inject（例如sidecar injection） |
| 分配、動態分配、統一分配、配額 | allocate、allocation、dynamic allocation、cluster-wide IP allocation、quota（例如allocate IP、allocate GPU） |
| 動態、靜態 | dynamic、static（例如dynamic註冊、static link） |
| 送出（request、signal）、送出去的流量、進來的流量 | send、outbound流量、inbound流量 |
| 寫入、讀取、寫入者 | write、read、writer |
| 回傳、回傳值 | return、return value |
| 推、推送（config、certificate） | push（例如istiod用xDS push config給Envoy） |
| 事件 | event（例如WATCH push一個event過來） |
| 解耦、解開 | decouple |
| 擴充介面、擴展介面、擴展接口 | extension interface（Scheduling Framework裡可以掛plugin的位置叫extension point） |
| 預設、預設值 | default、default value |
| 唯讀、只讀 | read-only |
| 流量規則 | traffic rule（例如VirtualService、DestinationRule） |
| 本地 | local |
| 遠端 | remote |
| 編排對象 / 編排object、服務對象 / 服務object | orchestration object、service object |
| memory / library / dependency / package | mem / lib / dep / pkg（程式碼、命令參數、專有名詞不改） |
| 系統呼叫、system call、syscall | sys call（程式碼裡的`syscall()`等識別字不改） |
| 封包、數據包、資料包 | packet（例如ICMP packet、收送packet） |
| 網卡 | network interface；指硬體時寫NIC（例如RDMA NIC） |
| 網段、路由表、交換機、網關、廣播 | subnet、routing table、switch、gateway、broadcast |
| 最終一致、最後才一致、最終一致性 | eventual consistency、eventually consistent |

其他技術名詞比照辦理：有通用英文說法的，就用英文。

***只寫現在的做法***：不寫「舊的教材」「早期的寫法」「以前叫做」「舊位址是」這類歷史說明，也不用NOTE比較新舊版本；參考資料過時時，直接改寫成現在的版本。也不要提到參考資料本身，例如「原文的思考題」「原文說」；讀者只看得到這個site，內容要自己成立。

標題（h1～h4）如果以英文開頭，***第一個字母大寫***，例如`## Container為什麼能seamless deploy`。

**頁面標題**（h1，也就是nav和首頁顯示的名稱）裡的英文單字，***每個字的第一個字母都大寫***，例如`# Ch-1 Container基礎：NS / Cgroups`；介系詞（in、of等）維持小寫。對應的檔名用***英文小寫***，單字之間用`-`連接，例如`chap-1-container-namespace-cgroups.md`。程式識別字和命令名稱（`pivot_root`、`unshare()`、`mount`、`umount`）維持原樣，***不要大寫***。

***不要中英文各說一遍***：不寫「中文（English）」或「English（中文）」，只寫英文。例如寫`Copy-on-Write`，不寫`寫時複製（Copy-on-Write）`；寫`mount propagation`，不寫`掛載傳播（propagation）`。括號裡放英文縮寫的全名（例如`OCI（Open Container Initiative）`）、補充說明或舉例，都可以。

例外：第5章的「***控制循環***（control/reconcile loop）」保留中文，因為同一件事有兩個英文名字，用中文當統稱。

### 標點與粗體的位置

- 內文用**全形標點**：`，。：；？！「」（）`。
- 粗體要包在引號或括號**裡面**：寫`「**重點**」`，不要寫`**「重點」**`。
- 原因：Markdown規定`**`一邊是中文字、另一邊是標點或符號（包括全形標點、`` ` ``、`≥`）時，不能當作粗體的開頭或結尾，結果會原樣顯示`**`。
- 因為中英文之間不留空格，粗體的**頭尾都要是文字**：句號、括號、`code`放在粗體外面，例如寫`***重點***。`、`**CPU架構**（ISA）`，不要寫`***重點。***`、`**CPU架構（ISA）**也是`。
- 寫完後建置，到HTML裡確認沒有原樣顯示的`**`。

### 行內程式碼

- 指令、檔案路徑、工具名、sys call、錯誤訊息用`` `code` ``，例如`runc`、`/etc/fstab`、`exec format error`。
- 網站上會顯示成玫紅字、淺灰底的小標籤。

### 小比喻

- 在條列的說明後面加一小段比喻，寫成`<span class="analogy">比喻：先排除坐不下的桌子</span>`，放在句末標點前面，***不要加括號***。
- ***開頭一定要寫「比喻：」***，這樣看原始Markdown也知道這是比喻。
- 網站上會顯示成灰色、小一點的字；`extra.js`把開頭的「比喻：」換成灰底的「比喻」小標籤。
- 同一組條列的比喻接成同一個故事，例如Ch-8的Filter、Score、assume、Bind都用餐廳帶位。
- **一個詞的比喻**：放在說明後面的括號裡，寫成`<span class="paren-word">（排隊）</span>`，網站上顯示成玫瑰色粗體，和一般粗體的咖啡色分開。
- **括號裡的一個詞**：只用一個詞比喻時，寫成`<span class="paren-word">（排隊）</span>`，用全形括號，括號一起包進span。網站上顯示成琥珀色粗體（`--doc-paren-word`，`#b45309`），不用再加`**`。例如Ch-2的（排隊）、（一致）、（總統）、（法律）。

### 程式碼區塊

- 一律標註語言，例如` ```bash `、` ```python `。網站會在左上角顯示語言標籤。
- 沒有語言的純文字內容（例如config file的一行）用` ``` `不標語言，就不會顯示標籤。
- bash / sh / zsh區塊：每行**第一個字**是藍色（指令），其他是綠色（參數），`#`註解是灰色。
- 所有語言共用一套One Light風格的語法配色：關鍵字 / 型別 / `#include` `#define`紫色，函式名和巨集名藍色，字串和標頭檔綠色，數字和`NULL`青色，**參數**橙色，註解灰色。C / C++ 的函式呼叫、參數、`#define`拆分由`extra.js`補上（Pygments本身不分類）。
- 程式碼區塊背景是**非常淡的灰色**（`#f6f7f8`），加細邊框和圓角。
- 指令前面**不加`$`**提示符號，否則上色時`$`會被當成指令。指令放`bash`區塊；較長的輸出放另一個不標語言的區塊，短的輸出寫成`# → …`註解。
- 註解太長時拆成多行，和上一行的`#`或`//`對齊，不要寫成一行要左右捲動的長註解。
- **長程式碼自動折疊**：20行以上的程式碼區塊，網站上只顯示前12行，底部淡出，加一個「展開全部（共N行）」按鈕；複製按鈕仍然複製完整內容。行數config在`extra.js`的`COLLAPSE_MIN` / `COLLAPSE_SHOW`。GitHub上照常完整顯示。
- **標出重點行**（***覺得需要時就加***，只標正文有解釋的關鍵行，不要每個區塊都加）：在程式碼區塊的上一行加HTML註解，例如`<!-- hl: 2 10 11 -->`（黃色）或`<!-- hl: 6 13 | hl2: 10 11 -->`（再加青綠色），行號從1算。`extra.js`讀這個註解，替那幾行加上`.hll`（黃）或`.doc-hl-2`（青綠）。***不要把設定寫在fence那一行***（` ```yaml hl_lines="…" `或` ```{.yaml …} `）：VS Code的Markdown擴充存檔時會把空格後面的字全部刪掉。
- 同一個例子裡的ID或佔位符要前後一致，例如都寫`{container_id}`，並說明它從哪裡來。
- **讀者要自己換掉的`<you>`**：程式碼和行內`code`裡的`<you>`（例如`github.com/<you>/network-controller`），`extra.js`會自動標成黃底紅字，讓讀者知道這裡要換成自己的GitHub帳號。要標其他佔位符時，加到`extra.js`的`PLACEHOLDER`。
- 目錄樹：用` ``` `不標語言，畫成`├──` `└──` `│`的樹狀。只要區塊裡有這些符號就會自動上色：線條和`<-- 註解`、`(括號說明)`是灰色，**以`/`結尾的目錄**是藍色，檔案是一般文字顏色；***寫在目錄後面的註解***是青綠色粗體，比檔案的註解明顯。所以目錄名稱後面一定要加`/`。

### 數學公式

- 用LaTeX寫：行內用`$…$`，獨立一行用`$$`上下包住。網站用KaTeX畫（`zensical.toml`的`extra_javascript`載入KaTeX，`javascripts/katex.js`啟動），GitHub上也能顯示。金額之類的一般`$`要寫成`\$`（例如`\$1000`），否則會被當成公式。
- 獨立一行的公式***靠左、上下間距很小***（`extra.css`的`div.arithmatex`、`.katex-display`）。
- 放在提示框裡時，`$$`前面要有一行只有`>`的空行，否則會被併進上一段文字，公式不會被畫出來。

### 提示框

用GitHub的alert寫法，兩邊都能顯示：

```markdown
> [!NOTE]
> **簡答**：……

> [!TIP]
> 💡 **一句話總結**
>
> ……
```

- **`[!NOTE]`**：簡答、判斷方法、補充說明。
- **`[!TIP]`**：每一節最後的總結（「一句話總結」「一句話記憶」）。
- **`[!WARNING]`**：需要特別注意的地方。
- **`[!IMPORTANT]`**：重要的提醒，標題是「Important」。紫色框（`#9333ea`，底色`#9333ea14`，標題字`#7e22ce`）加警告三角形圖示，樣式在`extra.css`。
- **長的提示框自動折疊**：高度超過420px的提示框，網站上只顯示前280px，底部淡出，下面加一個「展開全部」按鈕，和長程式碼的折疊一樣。數值在`extra.js`的`BOX_MIN` / `BOX_SHOW`。
- 不要用Material的`!!! note`寫法，GitHub上會顯示成純文字。

### 表格

- 分隔線寫成`| --- | --- |`（兩邊有空格），避免編輯器的Markdown警告。
- 第一欄常作為「列標題」，可以整格加粗。
- ***表格不要包`<div>`***：`extra.css`有`.row-header-table`樣式（第一欄用表頭底色），但要把表格包在`<div class="row-header-table" markdown>`裡。Office Viewer存檔時會把div裡的表格和`</div>`一起刪掉，只剩開頭那行div，後面的內容也可能被截掉。所以不要用。
- ***表格不要在Markdown裡縮排到bullet底下***：Office Viewer存檔時會刪掉表格前面的空行，表格就接到bullet那一行後面，變成一串`|`。表格屬於某個bullet時，照下面寫，`extra.js`會在網頁上把它搬進那個bullet裡，看起來就是縮排在bullet底下：
  - **表格**：bullet寫完（例如「見下表。」），空一行，表格放在***最外層***，任一格加一個空的`<span class="in-bullet"></span>`，例如`| target<span class="in-bullet"></span> | 做什麼 |`。
  - **圖片**：一樣放在最外層，在後面的屬性加`.in-bullet`，例如`![…](images/x.svg){ width="100%" .in-bullet }`。bullet有子清單、圖片要和子bullet的文字對齊時，再加`.in-sub`，例如`{ width="60%" .in-bullet .in-sub }`（Ch-2 NTP的Stratum & Delay）。
  - **提示框**：一樣放在最外層，在提示框文字裡任一處加一個空的`<span class="in-bullet"></span>`，例如Ch-2 Broadcast「② 問題2」表格後面的NOTE。同一個bullet先有表格、再有提示框時，照Markdown的順序搬進去。
  - **圖片放在bullet的文字和它的子清單中間**：圖片寫在bullet文字的***下一行***，縮排和文字對齊，中間不空行，也不要寫成`- ![…]`（會多一個點）。CSS（`li > img`）會讓它自己一行。
  - **只會搬進前面那個list的最後一個bullet**。表格屬於中間的bullet時，就在那個bullet後面結束list，放表格，再接著寫剩下的bullet，`extra.js`會把前後兩個list接回一個。例如Ch-11「table、chain、rule、target」的target表格。
- ***提示框裡的表格不要用`<br>`***：Office Viewer存檔時會把`<br>`刪掉，同一格的兩段內容就黏在一起。一格只放一項，放不下就拆成兩列。
- 可以用 ✅ / ❌ 表示可以 / 不行。
- **整列highlight**：在那一列任一格加一個空的`<span class="row-hl"></span>`，例如`| **local和cloud一致**<span class="row-hl"></span> |`，整列會用淡橘色底色（`--doc-row-hl-bg`）。Ch-0的Docker和Cloud Foundry比較表就用了這個寫法，標出決勝的那一列。
- **分組表格**：第一欄是組名，每組只在第一列寫一個彩色標籤，並加上`doc-group`，例如`<span class="doc-tag doc-tag-cloud doc-group">Volume</span>`，同一組的其他列第一欄留空。`extra.js`會把整組的第一欄填上標籤的淡底色，並拿掉組內的格線，看起來像一個合併的儲存格。不要用HTML的`rowspan`。第二欄的名字（例如plugin名字）自動變成粗體、本組的顏色；標籤下面的短說明寫成`<br><span class="doc-group-note">…</span>`，和標籤一樣大小、淺灰色。表格外面（例如NOTE裡）再提到同一個名字時，寫成`<span class="doc-name doc-name-managed">NodeResourcesFit</span>`，顏色和表格裡那一組一樣。
- **彩色標籤**：表格裡重複出現的分類值（平台、類型、誰管理），寫成`<span class="doc-tag doc-tag-linux">Linux</span>`這種小標籤，***相同的值用相同的顏色***，不要用行內`code`。目前有的顏色：`linux`、`macos`、`windows`、`cloud`、`self`（self-managed）、`managed`、`official`、`local`、`light`（輕量）；新增的值要在`extra.css`加一組淺色、深色模式的顏色。Ch-3的「各種工具的比較」就用了這個寫法。
- **短的欄位貼齊內容**：某一欄的內容很短（例如數字、✅ / ❌），欄寬卻很大時，在那一欄的表頭加一個空的`<span class="col-fit"></span>`，例如`| 保證？<span class="col-fit"></span> |`。`extra.js`會把整欄標成`doc-col-fit`，欄寬只夠放內容、不換行，多出來的寬度讓給長的欄位。例如Ch-2的「Reliable delivery的三種做法」。
- **不想斷行的行內`code`**：窄欄裡的範例（例如`nodeName: node-a`）會被拆成兩行，在後面加`{ .nowrap }`：`` `nodeName: node-a`{ .nowrap } ``。樣式在`extra.css`的`code.nowrap`。
- 表格裡的程式碼如果含有`|`，不能寫`\|`（反斜線會原樣顯示），要改寫成HTML：`<code>MS_REC &#124; MS_PRIVATE</code>`。

### 圖片

- **依章節分資料夾**：圖片放在文章同層`images/`底下的章節資料夾，例如第1章放`docs/k8s-deep-dive/images/ch01/`、第2章放`images/ch02/`。不要另外建`image/`。
- **VS Code貼圖**：`.vscode/settings.json`把Office擴充（`vscode-office`）的貼圖位置設成`images/{文章名}-{時間}.{副檔名}`，貼上後要把圖搬進對應的`chNN/`，並改文章裡的路徑。
- **命名**：貼上後如果檔名是數字，改成看得出內容的名字，例如`container-layers.png`。
- **沒用到的圖要刪掉**：換圖或刪段落後，檢查`images/`裡有沒有文章不再引用的檔案。
- **可以展開的大圖**：很寬、縮小後字太小的圖（例如mindmap），在屬性加`.expandable`：`![…](images/ch02/mindmap.svg){ width="100%" .expandable }`。網頁上會包一個有邊框的區塊，右上角有展開按鈕，點了用全螢幕顯示；按Esc、點背景或✕關掉（`extra.js`的`openExpanded`、`extra.css`的`.doc-expand`）。整張圖也可以點；圖片的title會變成外框下方的圖說，例如`![…](images/ch02/mindmap.svg "本章mindmap"){ .expandable }`顯示「🗺️ 本章mindmap · 點圖放大」。再加`.toc-side`，圖會放在開頭目錄的右邊（目錄在左、圖在右，窄螢幕改回上下）；「目錄」兩個字留在上面，外框從第一個連結對齊到最後一個連結，圖填滿外框、只顯示中間的部分，左右兩側淡出，點了才看全圖（`object-fit: cover`）。GitHub上就是一般的圖。
- **大小**：需要調整時用`<img src="…" alt="…" width="…">`；圖片本身的白邊先裁掉，避免和上下文之間空太多。
- **元件用實心底、淺色字**：圖裡的box、圓圈等元件，用實心的顏色填滿，上面的字用白色或很淺的同色系（例如藍底配`#dbe7f7`、橘底配`#fff4e0`）；不要用淺色底加深色字。外框（把幾個元件框在一起的虛線框）維持淺色背景。配色要有變化，多用粉紅（`#d6457f`）、莓紅（`#b8336a`）、紫色（`#6d4fc2`）、金黃（`#c99a00`）、亮黃（`#ffd23f`，小色塊用），不要每張圖都用橘色；固定的慣例：etcd綠色（`#2f9e6e`）、API Server深藍（`#1a3f78`）。範本是Ch-7的`images/ch07/event-handlers.svg`：紫色（`#6d4fc2`）、粉紅（`#d6457f`）、綠色（`#1f9d76`）、亮黃（`#ffd23f`，亮黃底配深褐色字`#4a3600`），畫新圖時照這個風格。
- **形狀要符合它是什麼**：不要每樣東西都畫成box。DB、etcd、disk用圓柱；queue用一排格子；informer、controller這種loop用帶環狀箭頭的圓；一連串的步驟用箭形（chevron）；過濾用漏斗；放行／拒絕這種判斷用菱形或閘門；optional或async的部分用虛線。***實際存在的東西要畫成像實物的圖示***：desktop畫螢幕、主機和鍵盤，laptop畫掀開的螢幕和鍵盤，phone畫機身、螢幕和home鍵，router畫帶交叉箭頭的圓柱，switch畫正面有一排port的立體盒子（有Wi-Fi AP的話加天線和訊號弧線），firewall用磚牆花紋，Internet用雲；網卡、switch、router的硬體畫成露出RJ45 / SFP接口的立體設備。範本是Ch-11的`images/ch11/home-network.svg`和`images/ch11/network-devices.svg`。box只留給一般的元件或程序。
- **軟體和抽象的東西也用圖示**：機器用有標題列的外框，裡面分user space、kernel，各加淡底色；process用app視窗；指令用terminal；packet用包裹；網卡用接在機器邊上的小晶片；規則用清單板，再加幾張實際的規則例子。範本是Ch-11的`images/ch11/netfilter-hooks.svg`。***不要硬套比喻***，例如把packet的路徑畫成馬路、收費站，看起來像大雜燴。
- **同類的元件一樣大、要對齊**：例如同一張圖裡的hook框都一樣大，並排的視窗一樣大、上下對齊。***位置要有意義***：元件放在它連接的東西中間，圖示貼近它所屬的線。
- **顏色不能撞圖例**：圖例用過的顏色（例如綠色 =「送給本機」），其他無關的東西不能再用。
- **箭頭要看得見**：箭頭的線要明顯比箭頭頭長，大約20px以上；太短的話只剩一個三角形，看不出是箭頭。
- **不能誤導**：不要畫出暗示錯誤事實的東西，例如同一張網卡畫兩次、「寫規則」只連到其中一個hook；規則例子的條件要寫完整。圖畫不出來的，用NOTE補充。
- **文字和圖的編號對應**：圖裡有①②③這種編號時，圖下面的文字也用同樣的編號，寫成bullet `- **① X**：`，***不要用`1.` `2.`的ordered list***，並且***label顏色和圖裡的編號顏色一致***：`**<span class="doc-c doc-c-orange">① Quartz crystal</span>**：…`。可用的顏色class有`doc-c-orange` `doc-c-purple` `doc-c-green` `doc-c-gold` `doc-c-teal` `doc-c-pink` `doc-c-magenta`（`#c026d3`）`doc-c-rose`（`#db2777`）`doc-c-violet`（`#5b4fe9`）`doc-c-amber`（`#d97706`）`doc-c-slate`（`#64748b`）`doc-c-sky`（`#0284c7`）`doc-c-red`（`#dc2626`，用在✗不保證、不行），定義在`extra.css`，有dark mode的值。
- **一排好幾格的圖**：每格的title用不同顏色，對應的文字label（bullet或表格第一欄）用同一個`doc-c-*`顏色，例如Ch-2 Broadcast的`broadcast-group.svg`和`broadcast-algorithms.svg`。每格的寬度照內容算，外框和裡面的框都貼齊內容；圖裡不要用看不懂的縮寫，例如寫`middleware`，不寫`MW`。
- **新規則只用在新圖**：上面這些規則用在之後畫的圖，之前的圖先不動。
- **箭頭和線同色**：每種顏色的線都要有自己同色的`<marker>`，不要讓彩色的線配灰色的箭頭。箭頭的終點要落在目標元件的外面，不要被元件蓋住。線有轉彎或是曲線時，***最後一段直線要比箭頭長***，線才會從三角形底邊的中間出來；太短的話箭頭會落在轉角上，看起來變形。壓縮圖的間距之後要再檢查一次。
- **SVG的文字不能被線蓋住**：文字靠近或壓在線上時，***文字要畫在line圖層上面***（SVG裡寫在line之後），再加一圈白邊：`<g paint-order="stroke" stroke="#ffffff" stroke-width="4" stroke-linejoin="round">…文字…</g>`。重疊沒關係，不用為了避開線而移動文字。

### 交叉連結

- 提到文章裡其他地方的內容時，***一律用錨點連結***，不要寫「前面說的」「剛才提到」這種沒有指向的說法；被引用的段落刪掉後，這種句子就會變成空引用。
- 文章裡有完整的implementation（例如`mini_container.c`）時，其他講到同一步驟的地方都要連過去，例如寫成`對應[implementation](#錨點)的步驟5a`。
- 刪掉或改名標題後，建置並檢查所有錨點連結都還有效。
- **概念先出現、解釋在後面時，連到解釋的位置**：例如前面提到Static Pod，就連到後文解釋Static Pod的地方，讓讀者看不懂時可以直接跳過去。網站裡已經有解釋的概念，一律用這種***自我連結***，不要連到外部文件；只有網站裡沒有解釋的，才連到官方文件。
- **internal和external link會自動區分**：寫文章時不需要手動加符號。
  - **internal link**（連到這個網站，包括同一頁的`#錨點`和其他chapter）：靛藍、正體、點狀底線，後面加小↘；
  - **external link**（連到其他網站）：紫色、斜體、實線底線，後面加小↗；
  - 標題的¶、按鈕、圖片連結、footnote、首頁的chapter列表不加符號。
- **連到段落中間**：要連的地方不是標題時，在那裡加一個`<a id="英文名稱"></a>`當錨點，例如`**④ …Static Pod YAML**：<a id="static-pod"></a>`。

### Emoji

- **適量**，讓頁面不平淡就好。
- 常用位置：h3小標題的開頭（例如`### 🔍 1. 根本原因`）、條列小標題前、總結提示框的標題（💡 🧠）。
- **h3一律加emoji**：全站每個h3開頭都有emoji；同一個h2底下的h3依順序編號`1.` `2.` `3.`（例如`### 🌐 1. Source of Truth：NTP (UTC)`），原本就有①、Step N、Q1的照原本的編號。h4不加emoji。
- h2大標題**不加**emoji，因為開頭目錄的連結依賴h2的錨點。

## 每篇文章的固定結構

```markdown
---
icon: lucide/container      # 必填，每篇用不同的圖示
---

# 文章標題

**目錄**

- [第一個大標題](#第一個大標題的錨點)
- [第二個大標題](#第二個大標題的錨點)

## 第一個大標題
……
```

- **`icon`**：每篇文章都要有，而且**盡量不同**。它會同時顯示在左側導覽列和文章h1前面；首頁上連到這篇的連結也會自動帶這個圖示。可用`lucide/…`（線條圖示）或`simple/…`（品牌標誌），圖示檔在`.venv/lib/python3.14/site-packages/zensical/templates/.icons/`。
- **開頭目錄**：只列h2大標題，用`**目錄**`加條列。
- **長標題要拆成主標題＋副標題**：h2只放***精簡的主標題***，完整的長問句放在下一行，寫成`*斜體*`。網站上會顯示成淡草綠底（`#e6f4d7`）、深墨藍（`#23395d`）的斜體粗體副標題，中文用宋體、英文維持無襯線體（`extra.css`的`--doc-subtitle-color`）；開頭目錄和右側目錄都只顯示主標題。例如：

    ```markdown
    ## 容器隔離的極限與補強

    *容器靠namespace做隔離，為什麼說這種隔離「不徹底」？業界又是怎麼補強的？*
    ```
- **錨點**：保留中文。規則是轉小寫、去掉標點、空白換成`-`，例如`## mount常用命令總結` → `#mount常用命令總結`。不確定時建置後到HTML裡查`<h2 id="…">`。
- **h4顏色**：h4字級`1.08em`（比內文大一點），用深墨藍色`#23395d`（dark mode `#a9c1e6`，和h2副標題同色），並且和h5一樣用`skewX`斜整行（中文和英文一起斜），和黑色的h3區分；token是`--doc-h4-color`，樣式在`extra.css`。
- **右側目錄**：全站顯示三層（h2、h3、h4），h5以下不顯示。h5本身是灰色、斜體（用`skewX`斜整行，中文和英文一起斜），大小只比h4小一點，不轉成全大寫；h5和它下面的第一個區塊（例如程式碼）之間只留0.4em，上方留1.1em，樣式在`extra.css`。h3和h4都可以折疊：一開始全部收起，只看到h2，點`>`展開下一層、再點收起（不會隨捲動自動展開）。implementation在`extra.js`和`extra.css`。
- **思考題**：每章最後一個h2是`## 思考題`（也列進開頭目錄），放在最後一個section的「一句話總結」後面。題目由使用者自己寫，用編號清單，Claude只建空的h2、不出題；全部文章完成後再統一整理格式和分類。每一題都寫成可折疊的（還沒有答案就先寫「答案稍後補上。」）：***不用編號清單***，寫成`??? question "8. 題目"`（編號寫在題目裡），下一行空一行，答案縮排4格；點題目才展開答案。不要放進`1.`清單：編輯器會把清單裡的縮排改成3格，折疊就壞了。答案裡的圖***用Markdown寫法***`![說明](images/…svg){ width="75%" }`，不要用`<img>`：編輯器會把折疊框裡縮排的HTML刪掉。單數題很淡的紫色、雙數題淺灰色，沒有❓icon，右邊的`>`是紫色；題目是灰色字（`#6b7280`），答案是一般的黑字，而且比題目***多縮排1.6rem***，間距在`extra.css`最後面。
- **待辦不寫在文章裡**：「撰寫中」「這一節還沒寫」這類提醒，***不要放進文章***，記在各分類的`draft/todo.md`：K8S Deep Dive是`docs/k8s-deep-dive/draft/todo.md`，Distributed System是`docs/distributed-system/draft/todo.md`。還沒寫的章節只留空的h2。
- **導覽列**：新文章要加到`zensical.toml`的`nav`裡對應的分類。
- **h2改名時**：記得同步更新開頭目錄的文字和錨點。

已經使用的圖示：

| 頁面 | 圖示 |
| --- | --- |
| Home | `lucide/house` |
| Get Started | `lucide/rocket` |
| Markdown in 5min | `simple/markdown` |
| GitHub相容寫法 | `simple/github` |
| 網站排版風格 | `lucide/palette` |
| Claude Code入口 | `simple/claude` |
| Reference | `lucide/book-open` |
| Ch-0 History | `lucide/history` |
| Ch-1 Container基礎：NS / Cgroups | `lucide/container` |
| Ch-2 Container基礎：FS / Security | `lucide/layers` |
| Ch-3 K8s Architecture & Ops | `simple/kubernetes` |
| Ch-4 Orchestration之Pod篇 | `lucide/ship-wheel` |
| Ch-5 Orchestration之Controller篇 | `lucide/refresh-cw` |
| Ch-6 Declarative API | `lucide/file-code` |
| Ch-7 CRD & Operator | `lucide/puzzle` |
| Ch-8 Scheduler | `lucide/calendar-clock` |
| Ch-9 Storage & Volume | `lucide/hard-drive` |
| Ch-10 Container Runtime | `lucide/cpu` |
| Ch-11 Network | `lucide/network` |
| Ch-12 Monitoring & Logging | `lucide/activity` |
| Go：Ch-1 Concurrency基礎 | `lucide/split` |
| Go：Ch-2 Goroutine & Runtime | `lucide/zap` |
| Go：Ch-3 Channel & Select | `lucide/arrow-right-left` |
| Go：Ch-4 sync pkg：WaitGroup / Mutex | `lucide/lock` |
| Go：Ch-5 Concurrency Patterns | `lucide/workflow` |
| DS：Reference | `lucide/library` |
| DS：Ch-1 Distributed System基礎 | `lucide/share-2` |
| DS：Ch-2 Time, Clock & Order | `lucide/clock` |
| DS：Ch-3 Replication | `lucide/copy` |
| DS：Ch-4 Partitioning & Sharding | `lucide/boxes` |
| DS：Ch-5 Consistency Models & CAP | `lucide/scale` |
| DS：Ch-6 Consensus：Raft / Paxos | `lucide/vote` |
| DS：Ch-7 Distributed Transactions | `lucide/handshake` |

## Implementation位置

| 檔案 | 負責什麼 |
| --- | --- |
| `zensical.toml` | 網站config、`nav`、Markdown擴充、`extra_css` / `extra_javascript`、`custom_dir`、中文錨點（`toc.slugify`）、GitHub alert（`github-callouts`） |
| `docs/stylesheets/extra.css` | 所有顏色和間距。顏色都是檔案開頭的CSS var，淺色 / 深色模式各一組 |
| `docs/javascripts/extra.js` | 把頁面圖示移到h1前、首頁連結加圖示、程式碼語言標籤、shell指令上色、C語法補強（函式呼叫 / 參數 / #define）、目錄樹上色、標記青綠色小標題 、長程式碼折疊 、右側目錄折疊、左側導覽列每個section都可以折疊（首頁全部收起；只有1個section時展開；2個以上時只展開目前page所在的section。這是第一次載入或refresh時的default；換page時每個section都保持viewer上一頁看到的狀態，refresh之後才回到default；目前page所在的section一定展開） |
| `overrides/main.html` | 覆寫主題樣板：輸出頁面圖示、首頁標記 |
| `.github/workflows/docs.yml` | GitHub Actions：安裝`zensical`和`markdown-callouts`，建置並發佈到Pages |

### 目前的顏色（淺色模式）

| var | 用途 | 色碼 |
| --- | --- | --- |
| `--doc-strong-color` | `***非常重要***` | `#74513a`灰褐 |
| `--doc-label-color` | `**小標題**：` | `#3d6b66`灰青綠 |
| `--doc-label2-color` | 第二層條列的`**小標題**：` | `#8a4f7d`灰紫紅 |
| `--doc-label3-color` | 第三層以下條列的`**小標題**：`（例如`- **解法a**：`） | `#4a6491`灰藍 |
| `--md-typeset-a-color` | internal link（連到這個網站，包括同一頁和其他chapter）：靛藍、正體、點狀底線、後面自動加小↘ | `#4f46e5`靛藍 |
| `--doc-ext-link-color` | external link（連到其他網站）：紫色、斜體、實線底線、後面自動加小↗ | `#7e22ce`紫 |
| `--doc-code-color` / `--doc-code-bg` | 行內`code`：玫紅字、淺灰底 | `#c2185b` / `#eef0f2` |
| `--doc-h2-bg` / `--doc-h2-bar` | h2大標題背景 / 左邊細邊 | `#fff8e1` / `#f2b600` |
| `--doc-th-bg` | 表格標題列 | `#f2f3f5` |
| `--doc-sh-cmd` / `--doc-sh-arg` / `--doc-sh-comment` | shell指令 / 參數 / 註解（所有語言的註解） | `#1a4fae` / `#2e7d32` / `#8a8f98` |
| `--doc-hl-keyword` / `--doc-hl-function` / `--doc-hl-string` | 語法：關鍵字 / 函式 / 字串 | `#9333b0` / `#2f5fd0` / `#2e7d32` |
| `--doc-hl-number` / `--doc-hl-param` | 語法：數字和常數 / 參數 | `#0e7c86` / `#b85c00` |
| `--doc-code-block-bg` | 程式碼區塊背景 | `#f6f7f8` |
| `--doc-em-line` | `*小提醒*`的黃色虛線底線 | `#e0a800` |
| `--doc-analogy` / `--doc-analogy-bg` | 小比喻的灰字 / 「比喻」小標籤的底色 | `#7a8394` / `#eceff3` |
| `--doc-paren-word` | 括號裡一個詞的比喻（`paren-word`） | `#be185d` |
| `--doc-paren-word` | 括號裡一個詞的比喻（`paren-word`） | `#b45309` |
| `--doc-subtitle-bg` | h2下面的副標題背景（文字用最黑的`--md-default-fg-color`） | `#f3f4f6` |

### 間距

- **內文行高**`1.4`，**程式碼行高**`1.35`。
- **段落間距**`0.7em`，**條列項目間距**`0.2em`。
- **表格格子內距**`0.45em 0.8em`。
- 全形標點用`text-spacing-trim: trim-both`擠壓空白（Chrome支援）。

## 工作流程

```bash
cd ~/zensical-docs
git pull                          # 先同步，避免和GitHub網頁上的修改衝突
source .venv/bin/activate
zensical serve                    # 預覽：http://localhost:8000/tech-docs/
zensical build --clean            # 只建置，檢查有沒有錯誤
git add -A && git commit -m "…"
git push                          # push上去後GitHub Actions自動發佈
```

- **改完樣式看不到效果**：按**Cmd + Shift + R**強制重新整理。GitHub Pages的CSS快取是10分鐘。
- **檢查JS效果**：JS加的效果（圖示、上色、小標題）在建好的HTML裡看不到，要用瀏覽器或無頭Chrome打開頁面才看得到。

## 踩過的坑

- **`page.is_homepage`在Zensical裡沒有值**：判斷首頁要用`not page.url`。
- **Lucide圖示是線條圖示**（`fill="none"`）：CSS不能對它加`fill`，否則會變成實心色塊。
- **zsh的var modifier**：在shell裡寫`$v:a`會被當成路徑修飾符，要寫成`${v}:a`。
- **perl處理中文**：要加`-Mutf8 -CSD`，否則中文比對不到。
- **SSH金鑰**：`~/.ssh/config`裡`github.com`用`~/.ssh/id_ed25519_megleet`，對應GitHub帳號megleet。
- **GitHub網頁上的修改**：push被拒絕時，先`git fetch`看remote改了什麼，再`git rebase origin/main`，**不要force push**。
- **`zensical build`偶爾出現`cache directory could not be removed`**：預覽伺服器開著時同時建置可能會撞到，等一下重跑一次就好。
- **條列之間不能靠空行**：Office Viewer存檔時會刪掉條列之間的空行（或改成`>`），下一條bullet就會被吞進上一條的子清單、NOTE或code block裡，變成原樣顯示的`- **…**`。所以：子清單***緊接在上一行後面，不空行***；NOTE、code block、圖片、表格***只能放在清單的最後一條***，或移到清單外面（例如改成`#### 🧩 小標題`）。
- **巢狀條列縮排2格**：配合VS Code的Office Viewer（它存檔時一律縮2格），`zensical.toml`加了`mdx_truly_sane_lists`（`nested_indent = 2`）。子條列縮2格；縮4格反而會被攤平成同一層。條列下面的code block縮2、3格都可以。
- **標題裡的`-`會保留在錨點裡**：`## mount --bind技術`的錨點是`#mount---bind技術`（空白變`-`，加上原本的`--`），不是`#mount-bind技術`。
- **`(c)`會變成©**：`smartsymbols`擴充會把`(c)`轉成版權符號（`(r)`、`(tm)`也一樣）。用`(a)`、`(b)`、`(c)`編號時，要寫成`\(c)`。
- **新文章忘了加到首頁**：`nav`會自動出現在左側導覽列，但首頁`index.md`的清單要手動加，兩邊都要更新。
- **短頁面的左側導覽列被footer擠掉**：頁面內容很短時（例如首頁），footer緊接在內容下面，左側導覽列的高度被壓縮，後面的項目要在導覽列裡捲動才看得到。`extra.css`用`.md-main__inner { min-height: 100vh; }`讓footer一定在第一個畫面之外。新增文章後，用寬而矮的視窗（例如`--window-size=1400,700`）截首頁確認最後一章看得到。
- **左側導覽列的section標題點不動**：主題對section標題（例如「K8S Deep Dive」）設了`pointer-events: none`，JS加的click event不會觸發。要讓它可以點，CSS要改回`pointer-events: auto`。無頭Chrome只能截圖、不能點擊，這類互動要在瀏覽器裡實際點一次確認。
