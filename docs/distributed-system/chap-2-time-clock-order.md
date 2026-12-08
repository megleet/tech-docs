---
icon: lucide/clock
---
# Ch-2 Time, Clock & Order

**目錄**

- [Basic Concepts](#basic-concepts)
- [Physical Time：Time Systems](#physical-timetime-systems)
- [Logical Time：Events Order Clock](#logical-timeevents-order-clock)
- [Computer Time](#computer-time)
- [Order](#order)
- [思考題](#思考題)
- [Reference](#reference)

![Ch-2 Time, Clock & Order的mindmap。右邊三個分支：Basic Concepts（Sync & Coordination：same state vs who decides；Why Need Time：schedule、timeout、TTL、order、log；How Time Goes Wrong：leap second、time hole）、Physical Time（UT1：Earth rotation；TAI & GPS：atomic clocks；UTC & Unix Timestamp：leap seconds、smear）、Logical Time（Why Logical Time：capture causality；Causality & Concurrency：e1 → e2、e1 ∥ e2；Lamport Clock：e1 → e2 ⟹ T(e1) < T(e2)；Vector Clock：detects concurrent）。左邊兩個分支：Computer Time（NTP (UTC)：stratum、delay、leap indicator；Oscillator：quartz pulse → tick；NTP + Oscillator：drift、slew / step / panic；Time-of-Day vs Monotonic：elapsed time → monotonic）、Order（Concepts：why order matters；Broadcast：reliable、FIFO / causal / total；Total Order Broadcast：single leader、Lamport clocks）。每張卡片旁邊有手繪小圖。](images/ch02/mindmap.svg "本章mindmap"){ width="100%" .expandable .toc-side }

## Basic Concepts

*Distributed system裡的節點要互相配合，為什麼需要時間？時間又會怎麼出錯？*

### 🔄 1. Synchronization與Coordination

Distributed system裡需要time的兩個核心概念：***Synchronization***和***Coordination***。

![Synchronization與Coordination](images/ch02/sync-coordination.svg){ width="80%" }

- **Synchronization**：**讓節點之間的狀態一致**，可以是執行的步調，也可以是資料<span class="analogy">比喻：廚房裡每個廚師的步調和手上的菜單都要對得上</span>。
  - **Process synchronization**：*一個process等另一個做完<span class="paren-word">（排隊）</span>*。distributed system裡只能靠**timeout**判斷對方是不是掛了。
  - **Data synchronization**：*讓每個replica的內容一樣<span class="paren-word">（一致）</span>*。兩邊同時被改時，要知道**誰先誰後**。
- **Coordination**：**讓節點對「who does what, what is allowed」有共識**，大家照同一套規則行動<span class="analogy">比喻：廚房要有人說了算，也要有大家都守的規矩</span>。
  - **Leader election**：*選一個leader統一做決定<span class="paren-word">（總統）</span>*，靠heartbeat和lease確認它還活著。
  - **Global constraint**：*整個cluster都要遵守的規則<span class="paren-word">（法律）</span>*，例如ID不能重複、distributed lock、全域遞增的編號。

兩類的差別：***Synchronization管是否一樣，Coordination管誰說了算***。所以[時間不可靠](#-3-how-time-could-go-wrong)時，它們都會出問題。

### ⏰ 2. Why Need Time

1. **定時**：***scheduler***在指定的時間執行工作。
2. **重試**：用***timeout***判斷對方是不是***failure***，再決定要不要***retry***。
3. **TTL**：***cache validity*** -- 判斷cache還在不在有效期限內。
4. **協調**：cross-nodes ***DB/Txn/order***
5. **記錄**：***profiling / performance measuring / monitoring / logs***

![Why Need Time](images/ch02/why-need-time.svg){ width="86%" }

### 💥 3. How Time Could Go Wrong

![How Time Could Go Wrong](images/ch02/time-go-wrong.svg){ width="58%" }

- **多了--Leap second**：complicated ***definitions of time*** and
  how computers use time
- **少了--Time hole**：因為***GC、context switch***等原因，process會被暫停，時間出現***time hole/pause***。process恢復後並不知道自己停過，還以為時間是連續的。原因有四種：
  ![Time hole的四種原因](images/ch02/pause-reasons.svg){ width="85%" }
  - **① GC pause**：GC可能**stop-the-world**做garbage collection，所有thread都停住。
    - **解法a**：**mark GC as planned downtime**，GC前先通知其他節點，reroute requests to other nodes
    - **解法b**：**rolling restart nodes to avoid long GC pause:** 在需要長時間GC之前就輪流重啟。
  - **② I/O stall**：**CPU idle time due to waiting on slow I/O tasks**，例如page fault（paging / disk swapping），或disk I/O本身就很慢。
  - **③ Context switch**：多個VM共用同一顆CPU時，一個VM在跑的期間，其他VM可能被暫停幾十ms。花在其他VM上的時間叫***steal time***。
  - **④ VM Live migration**：**suspend → snapshot → 在另一台host上resume**，process會被暫停很久，而且***沒有上限***。

> [!TIP]
> 💡 **一句話總結**
>
> Distributed system靠時間做schedule、timeout、TTL、ordering和logging，但時間並不可靠：leap second讓clock不連續，GC、I/O stall、context switch、live migration會讓process在不知情的情況下被暫停。

## Physical Time：Time Systems

*Time system是一個counter of seconds，讓所有節點的時間有TOTAL ORDER across nodes；最常用的是UTC。*

![3類time system：天文宏觀時間UT1，看地球自轉；物理微觀時間TAI和GPS time，數原子鐘的振動；調和時間UTC和Unix timestamp，用原子鐘的秒加上leap second對齊地球自轉](images/ch02/time-kinds.svg){ width="80%" }

![5種time system的比較表。欄位依序是：每天固定秒數、和地球自轉一致、每秒長度恆定、是否使用原子鐘、Epoch Starting Time、和UTC之間相差時間、Counter單調遞增。UT1（宏觀／天文）：86,400 UT1秒；和地球自轉一致；每秒長度不恆定（地球自轉速度不constant）；不用原子鐘（用VLBI觀測quasar量地球自轉）；沒有epoch（用地球自轉角度表示）；DUT1 = UT1 − UTC，保持在±0.9秒以內；單調遞增。TAI（微觀／原子）：86,400 SI秒；和地球自轉不一致；每秒長度恆定；用原子鐘（約450座原子鐘的加權平均）；起點1958-01-01T00:00:00 TAI（當時和UT對齊）；比UTC快37秒（2017年起）；單調遞增。GPS Time：86,400 SI秒；和地球自轉不一致；每秒長度恆定；用原子鐘；起點1980-01-06T00:00:00 UTC；比UTC快18秒（= TAI − 19秒，固定）；單調遞增。UTC（統一／現代）：每天86,400、86,401或86,399 SI秒，依leap second；大致和地球自轉一致（靠leap second，和UT1差距小於0.9秒）；每秒長度恆定（1972年起）；用原子鐘（TAI + leap seconds）；1972-01-01T00:00:00 UTC起是現在的形式（1961年開始用）；和UTC相差0；單調遞增（leap second記成23:59:60）。Unix/POSIX Epoch Timestamp（kernel的系統時間）：每天固定86,400秒，leap second那天實際有86,401 SI秒；大致和地球自轉一致（跟著UTC）；每秒長度不恆定（有些NTP server會smear leap second，其他的由電腦自己處理）；間接使用原子鐘（電腦用石英晶體，透過NTP同步到UTC）；起點1970-01-01T00:00:00 UTC；跟著UTC但不算leap seconds（POSIX本身不smear）；不單調遞增（leap second重複，NTP或手動校時會往前或往後撥）。註解：SI秒像一把鋼尺，刻度永遠一樣長；UT1秒像一條橡皮筋尺，兩端固定在地球轉一圈的起點和終點，中間永遠畫86,400格。電腦上的時間：kernel內部存的是Unix timestamp，顯示給人看時，換算成UTC再加上時區。2022年CGPM決議：最晚2035年起停止插入leap second，UTC和UT1的差距之後可以超過0.9秒。](images/ch02/time-systems.svg){ width="100%" }

### 🌍 1. UT1

*UT1是看地球自轉算出來的時間：太陽回到同一個位置，就是一天。*

![左圖Transit of the sun：Day 1正午時太陽在正上方；地球自轉一圈23 h 56 m後，再對著同一顆遠方的星星（sidereal day），但地球也沿公轉軌道前進了，要多轉約4分鐘，太陽才回到正上方，共24 h，就是一個solar day（實際每天只前進約1°，圖中放大）。右圖Greenwich Mean Time (GMT, solar time)：it's noon when the sun is in the south, as seen from the Greenwich meridian。地球儀上標出經度0°的Greenwich meridian，圓形放大圖標出倫敦；平均太陽正對這條經線時是12:00 GMT。GMT看的是平均太陽，不是當天實際的太陽。](images/ch02/ut1-solar-day-gmt.svg){ width="100%" }

- **① Transit of the sun -- *Noon time***：The highest point of the sun in the sky。兩次transit之間是一個**solar day**。
- **② Mean solar day -- *地球公轉速度不平均和傾斜***：Earth's elliptical orbit and axial tilt。使用mean solar day，模擬等速移動的平均太陽。太陽transit時刻最大差16分鐘。
- **③ Earth's rotation speed wobbles -- *not constant speed***：Tidal friction slows Earth's rotation over the long term, while earthquakes, the atmosphere, and changes in Earth's core make it irregular. 差別ms級別。
- **④ 現在怎麼量 -- *用VLBI電波望遠鏡觀測quasar***：計算出地球的自轉角度和速度（quasar：超亮超遠、位置穩定的電波源）。

### ⚛️ 2. TAI & GPS

*TAI和GPS time都是數原子鐘的振動算出來的：每一秒都一樣長，但和地球自轉無關。*

- **TAI**（International Atomic Time）：
  - **Atomic clock**：Cesium-133原子振動9,192,631,770次 = 1秒
  - **Constant second duration**：每秒一樣長，一天固定86,400秒
  - **事後才算出來的紙上時間**：BIPM收集全世界約80個實驗室、約450個原子鐘的資料，***加權平均後每個月公布一次，沒有任何一個時鐘當下就在輸出TAI***
- **GPS time**：
  - **GPS和TAI的起點不同，但時差永遠恆定**：GPS time在1980-01-06和UTC對齊，那時TAI已經比UTC快19秒，所以***GPS = TAI − 19 s***。兩者都是atomic clock在數秒，都不插leap second，所以19秒永遠不變。另外，**現在GPS比UTC快18秒，但這個差距會根據leap second的插入而改變**。
  - **GPS as time source**：receiver收到至少4顆衛星的訊號，解出位置和自己的時鐘誤差，就拿到精確的時間；data center在屋頂裝天線，接到機房的GPS clock，其他server再用NTP / PTP向它對時。和TAI不同，***GPS time當下就拿得到***：衛星每一刻都在廣播。

![GPS as time source：大約30顆衛星，每顆都帶著原子鐘，廣播目前的時間和位置。訊號穿過ionosphere和troposphere到達屋頂的天線；距離 = 光速 × delay，收到至少4顆衛星就能解出x、y、z和clock offset，另外要修正大氣和相對論的影響。data center要在屋頂裝天線](images/ch02/gps-time-source.svg){ width="80%" .in-bullet }

### 🕛 3. UTC & Unix Timestamp

![UTC和其他time system的關係：UTC based on TAI，用TAI的SI秒；再用leap seconds對齊UT1（地球自轉）。現在UTC = TAI − 37 s（2017年起）。Unix timestamp based on UTC，從1970-01-01 UTC開始數秒，但ignores leap seconds，每天固定86,400秒。](images/ch02/utc-relations.svg){ width="80%" }

- **UTC**：
  - **Based on TAI**, but would **adjust to UT1** using *LEAP SECONDS*
  - **Time zones** and **daylight saving time** are *offset* to UTC

![Leap second的三種情況：negative leap second跳過23:59:59，那一分鐘59秒；正常情況60秒；positive leap second多出23:59:60，那一分鐘61秒。同一秒用同一個底色，看得出後面的秒往前或往後移一格。IERS大約提前6個月公告；1972到2016年共插入27次，全部是positive。](images/ch02/leap-second-cases.svg){ width="75%" .in-bullet }

- **Unix timestamp**（*Could conceptually think of Unix the SAME as UTC time*）：

  - A ***date and time*** representation widely used in computing
  - Measures time by the number of ***non-leap seconds*** that have elapsed **since the** <span class="doc-c doc-c-teal">Unix EPOCH</span>：**1970-01-01 00:00:00 UTC**
  - **Displayed time**：同一個epoch timestamp因為leap seconds，可能會translate成兩個displayed time。例如2016-12-31的leap second：
    ![同一個Unix timestamp 1483228800，系統忽略leap second時顯示為2017-01-01T00:00:00+00:00，系統考慮leap second時顯示為2016-12-31T23:59:60+00:00。下面是ISO 8601的格式：日期YYYY-MM-DD、分隔T、時間hh:mm:ss、時區offset（Z或±hh:mm）；Z = +00:00（UTC），秒可以寫60（leap second）](images/ch02/unix-displayed-time.svg){ width="62%" }
  - **SMEAR**：One pragmatic way to deal with leap seconds is to "***SMEAR***" it
    - **Step & Smear**：***Step***是在23:59:59之後多插一秒23:59:60，OS kernel預設這樣做，Unix timestamp會重複一秒；***Smear***是由NTP server（例如Google、AWS）把這1秒平均攤到前後各12小時（**12 hours BEFORE & AFTER the insertion point**），client跟著slew，時鐘不會跳。
      ![Step和Smear的比較：Step（一次插入）在12/31 23:59:60多停1秒；Smear（平均攤開）把這1秒平均分給前後各12小時，從12/31 12:00:00（−12 h）到01/01 12:00:00（+12 h），每一秒 +11.6 μs。兩條線之間 = 1小時，每小時分到1/24秒（≈ 41.7 ms）。](images/ch02/leap-smear.svg){ width="75%" }
    - **Second Offset**：1 s / 86,400 s ≈ ***11.6 ppm***，smear期間每秒多約11.6 µs。

      > [!NOTE]
      > <span id="ppm"></span>**ppm**（parts per million）是百萬分之一，11.6 ppm就是每秒差約11.6 µs。
      >

> [!TIP]
> 💡 **一句話總結**
>
> Time system是counter of seconds：UT1看地球自轉，每秒長度不固定；TAI和GPS數原子鐘，每秒一樣長；UTC用TAI的秒，再加上leap second對齊UT1。電腦用的Unix timestamp跟著UTC但不算leap second，碰到leap second會重複一秒，或用smear攤開。

## Logical Time：Events Order Clock

*Events order clock是一個counter of events，讓所有節點的event有TOTAL ORDER across nodes，同時保留causality和concurrent的關係。*

### 🤔 1. Why Need Logical Time

下圖對比兩種counter：**Physical Time**（Time Systems）數的是秒，**Logical Time**（Events Order Clock）數的是event。physical clock分不出causality和concurrent，所以需要logical clock。

![Time Systems和Events Order Clock的對比。Time Systems（Physical Time）：counter of seconds，TOTAL ORDER across nodes，UTC is people's favorite，例如2026-12-03T10:30:00Z。Events Order Clock（Logical Time）：counter of events，TOTAL ORDER across nodes，to preserve causality && concurrent。中間的箭頭：physical clock could NOT capture CAUSALITY / CONCURRENT relationship，we need LOGICAL CLOCKS。](images/ch02/time-vs-event-clock.svg){ width="85%" }

### 🔢 2. 兩種Logical Time

#### Causality & Concurrency

![Lamport clock和Vector clock的比較：可以檢測concurrent events嗎？Lamport clock：Total Order with Causality（所有event排成一條線），e1 → e2 ⟹ T(e1) < T(e2)，反向不一定成立（e1 → e2 ⇍ T(e1) < T(e2)，也可能是concurrent）；不能檢測concurrent events，less storage、more compact。Vector clock：Partial Order with Causality（會分岔的圖，沒有路徑相連的event是concurrent），e1 → e2 ⟺ T(e1) < T(e2)、e1 = e2 ⟺ T(e1) = T(e2)、e1 ∥ e2 ⟺ T(e1) ∥ T(e2)；可以檢測concurrent events，more storage、more info。](images/ch02/lamport-vs-vector.svg){ width="70%" }

| 符號           | 意思                           | 說明                                                                                               |
| -------------- | ------------------------------ | -------------------------------------------------------------------------------------------------- |
| **→**   | ***happened‑before*** | e1 → e2表示e1發生在e2之前，而且e1可能影響e2，例如同一個process裡的先後，或是e1送出message、e2收到 |
| **∥**   | ***concurrent***       | e1 ∥ e2表示兩者互相沒有happened-before的關係，誰也影響不了誰                                      |
| **⟹**   | 單向推出                       | 如果左邊成立，右邊一定成立，反過來不一定                                                           |
| **⟺**   | 雙向                           | 左右兩邊一定同時成立或同時不成立                                                                   |
| **T(e)** | timestamp                      | event e的timestamp                                                                                 |

#### Lamport Clock

- **e1 → e2 ⟹ T(e1) < T(e2)**：***只能單向推論***。e1在e2之前，T(e1)一定比較小；但反過來不成立，T(e1) < T(e2)時，e1可能在e2之前，也可能和e2 concurrent，但***不可能在e2之後***，為什麼見[思考題2](#思考題)。

![Lamport clock的message例子：P1、P2、P3三個process的時鐘速度不同（每次加6、8、10）。m1～m5是process之間的message，收到message時，如果自己的時鐘比message上的時間小，就改成message的時間 + 1（例如m4：60+1 = 61，m5：69+1 = 70），修正過的時鐘另外標出。Lamport Clock：T1 < T2 ⇒ concurrent or causality；causality ⇒ T1 < T2。Vector Clock：causality ⇔ T1 < T2。Problem：T_rcv(m1) < T_snd(m2)不能表達causality，也就是說無法判斷event(16) → event(20)，也有可能是concurrent；如果我們希望Time(event A) < Time(event B)一定推出event A cause event B，就要使用vector clock。](images/ch02/lamport-clock-messages.svg){ .in-bullet }

#### Vector Clock

- **雙向（⟺）都成立**：只看timestamp就能判斷兩個event的關係，見下表。例子是3個process的vector clock，每個entry是一個process的counter。

| 公式<span class="in-bullet"></span>  | 意思                                                         | 例子                   |
| ------------------------------------ | ------------------------------------------------------------ | ---------------------- |
| **e1 → e2 ⟺ T(e1) < T(e2)**  | **每個entry都 ≤**，而且至少一個entry <                | [1, 0, 0] < [2, 1, 0]  |
| **e1 = e2 ⟺ T(e1) = T(e2)**   | **每個entry都==**，是同一個event                       | [2, 1, 0] = [2, 1, 0]  |
| **e1 ∥ e2 ⟺ T(e1) ∥ T(e2)** | **有的entry大、有的entry小**，不能比大小，是concurrent | [2, 0, 0] ∥ [0, 1, 0] |

![Vector clock in motion：capturing potential causality when exchanging messages。Vᵢ = array，Vᵢ[j] = Vᵢ眼中j的時間。例子(a)和(b)都有P1、P2、P3三個process，每個vector裡自己那一格標成金色。(a)：P2的(0,1,0)送m1給P1得到(1,1,0)；P1的(2,1,0)送m2給P3得到(2,1,1)；P1的(4,1,0)送m3給P2得到(4,2,0)；P2的(4,3,0)送m4給P3，和(2,1,1)合起來得到(4,3,2)。(b)：P1的(2,1,0)送m3給P2得到(2,2,0)；P2的(2,3,0)送m4給P3得到(2,3,1)；P1的(4,1,0)送m2給P3，和(2,3,1)合起來得到(4,3,2)。右邊的counter / ts算式：(4,1,0)和(2,3,1)每一格取max，P3自己那一格再+1，得到(4,3,2)。](images/ch02/vector-clock-messages.svg){ width="85%" .in-bullet }

> [!NOTE]
> **Version vector**和vector clock長得一樣，都是「每個節點一格counter」的array，比較和合併的規則也一樣：合併時每一格取max；每一格都 ≤ 就是比較舊，有的大、有的小就是concurrent。差別在***數的東西不同***：
>
> ![Vector clock vs version vector。Vector Clock：events causality / concurrent relationship，比較兩個event有3種結果：Event(A) → Event(B)、B → A、or A ∥ B。Version Vector：replica (data) version tracker，比較兩個replica有3種結果：synchronized、outdated (overwrite)、or in conflict。](images/ch02/vector-clock-vs-version-vector.svg){ width="85%" }
>
> - **Vector clock**：數***event***。process的send、receive、local event都+1，用來判斷任兩個event之間的causality。
> - **Version vector**：數***資料的版本***。只有replica***寫入資料***時才+1，replica之間同步時合併，用來判斷同一份資料的兩個版本誰比較新。
> - **用途**：***標記conflict***，然後使用app邏輯處理。
>   ![Version vector：replica A、B、C holding the SAME DATA，每個replica接受兩種events：① Update ② SYNC from other replicas。一開始三個都是(A:0,B:0,C:0)。A accepts update變成(A:1,B:0,C:0)，SYNC到B和C，兩邊都變成(A:1,B:0,C:0)。之後B accepts update變成(A:1,B:1,C:0)，C accepts update變成(A:1,B:0,C:1)。Happen-before / causality：對每個i，V_A[i] ≤ V_B[i]，且V_A ≠ V_B ⟺ V_A < V_B，例如(A:1,B:0,C:0) < (A:1,B:1,C:0)。Concurrent：otherwise，例如(A:1,B:1,C:0) ∥ (A:1,B:0,C:1)，是conflict。](images/ch02/version-vector.svg){ width="75%" }

> [!TIP]
> 💡 **一句話總結**
>
> Physical clock分不出causality和concurrent，所以改用數event的logical clock。Lamport clock把所有event排成一條total order，e1 → e2 ⟹ T(e1) < T(e2)，但看不出concurrent；vector clock每個process一格counter，雙向都成立，能判斷concurrent。

## Computer Time

![Computer time的4個部分：Source of Truth是NTP（UTC），periodic sync到hardware；My Own Pace是oscillator，local tick到hardware；Combined | Hardware是NTP + Oscillator，exposed as software；Bugfree | Software分成Time-of-Day Clock vs Monotonic Clock，most OS/Lang provide both clocks。](images/ch02/computer-time.svg){ width="100%" }

### 🌐 1. Source of Truth：NTP (UTC)

**NTP**（Network Time Protocol）是電腦取得UTC的方式：最上層的server接著原子鐘或GPS，一層一層把時間傳下去，client透過網路向server對時。

#### NTP如何取得Real Time

- **① UTC**：可以把NTP看成UTC的***Reliable Time Provider***。
- **② TAI / GPS**：NTP從原子鐘或GPS時鐘sync time（見[TAI &amp; GPS](#-2-tai--gps)）。
- **③ 調整**：GPS receiver根據秒數差（GPS比UTC快18秒），把GPS time調整成UTC；NTP同時考慮leap seconds，在合適的時機通知client。

#### NTP如何處理Leap Seconds

- **① Leap second通知**：NTP server透過特定的flag（**Leap Indicator**），提前幾小時到幾天，通知NTP client即將發生的leap second。
- **② Leap second調整**：leap second發生時（通常在6月30日或12月31日的最後一秒），client的kernel在當天的最後一秒插入（或刪除）一秒。
- **③ 時間同步**：NTP client收到leap second的通知後，會在指定時間按照NTP protocol調整時間，確保時鐘和UTC保持同步。

#### Stratum & Delay

- **Delay**：client送request、server回response，總共記下4個timestamp：t1 client送出、t2 server收到、t3 server回覆、t4 client收到。
  - **Round-trip delay**：δ = (t4 − t1) − (t3 − t2)，扣掉server處理的時間。
  - **Clock skew**：θ = (t2 − t1 + t3 − t4) / 2，假設去程和回程的delay一樣。
  - **精準度**：去回程不對稱時，誤差最多δ/2，所以***NTP sync could be as good as the network delay***：internet上約幾ms，LAN約1ms以下。

![Estimating time over a network：NTP client在t1送出request: t1，NTP server在t2收到，在t3送出response: (t1, t2, t3)，client在t4收到。client這邊經過t4 − t1，server這邊經過t3 − t2。Round-trip network delay：δ = (t4 − t1) − (t3 − t2)。Estimated server time when client receives response：t3 + δ/2。Estimated clock skew：θ = t3 + δ/2 − t4 = (t2 − t1 + t3 − t4) / 2。](images/ch02/ntp-delay-offset.svg){ width="60%" .in-bullet .in-sub }

- **Stratum**：NTP server分層，數字越大，離時間來源越遠：
  - **<span class="doc-c doc-c-amber">Stratum 0</span>**：reference clock（原子鐘、GPS），本身不在網路上。
  - **<span class="doc-c doc-c-rose">Stratum 1</span>**：直接接reference clock的primary server。
  - **<span class="doc-c doc-c-violet">Stratum 2～15</span>**：向上一層對時的secondary server。
  - **<span class="doc-c doc-c-slate">Stratum 16</span>**：unsynchronized，還沒對到時間。

![NTP stratum：最上面是Authoritative clock（Stratum 0），往下依序是Primary servers（Stratum 1）、Secondary servers（Stratum 2）、Tertiary servers（Stratum 3）、Quaternary servers（Stratum 4）。上一層是server、下一層是client；同一層的server之間是symmetric peers；Stratum 3用broadcast/multicast把時間傳給Stratum 4。](images/ch02/ntp-stratum.svg){ width="66.5%" .in-bullet .in-sub }

### 💎 2. My Own Pace：Oscillator

![How computer uses quartz crystal oscillation to track time：① Quartz crystal以穩定的頻率振動，頻率由crystal kind、cut、physical pressure決定，產生pulses from oscillator。② Each pulse DECREMENT counter by ONE：input pulses送進micro-controller的counter，每個pulse讓counter −1。③ counter == 0時產生INTERRUPT，也就是一次clock tick。④ Counter從holding register重新載入值X（val == X），重新開始倒數。](images/ch02/quartz-oscillation.svg){ width="76%" }

- **<span class="doc-c doc-c-orange">① Quartz crystal</span>**：通電後以固定頻率振動（頻率由crystal kind、cut、physical pressure決定），每振動一次送出一個pulse。
- **<span class="doc-c doc-c-magenta">② Counter −1</span>**：每個pulse讓counter −1。
- **<span class="doc-c doc-c-rose">③ Interrupt</span>**：counter減到0就產生一次interrupt，也就是一個**clock tick**。OS每收到一個tick，就把自己維護的時間加上一個tick的長度。
- **<span class="doc-c doc-c-violet">④ Reload</span>**：counter從holding register reload值X，重新倒數。X決定tick的頻率，例如oscillator是1 MHz、X = 10,000，就是每秒100個tick。

Crystal的頻率會隨溫度和製造誤差稍微偏移，所以每台電腦的tick速度都不完全一樣，這就是[Combined Hardware](#-3-combined-hardwarentp--oscillator)要處理的clock drift。

### 🔧 3. Combined Hardware：NTP + Oscillator

#### What's the Problem

- **Clock drift**：*The **PHENOMENA** of speed difference*，clock error slowly increase。
- **Clock skew**：*The **OFFSET** between two clocks at a point in time*。

#### Clock Drift有多大

Clock drift用ppm衡量（見[ppm](#ppm)）：

![Clock drift有多大：1 ppm = 每秒差1 µs ≈ 86 ms/day ≈ 32 s/year；most computers drift 50–100 ppm，每秒差0.050–0.100 ms。例子：drift speed = 80 ppm，多久sync一次，就決定要修正多大的skew：每分鐘4.8 ms（60,000 ms × 80 / 10⁶），每小時288 ms（4.8 ms × 60），每天6.9 s（288 ms × 24 = 6,912 ms）。](images/ch02/clock-drift.svg){ width="62%" }

#### Solution：Slew, Step, Panic

Client算出clock skew θ之後，依大小決定怎麼修正（以ntpd為例），見下圖。***Systems that rely on clock sync need to monitor clock skew!***

![依clock skew θ的大小修正：θ < 125 ms用Slew，slightly speed it up or slow it down by up to 500 ppm（約5分鐘內同步）；125 ms ～ 1,000 s用Step，suddenly reset client clock to estimated server timestamp；θ ≥ 1,000 s用Panic，do nothing，leave the problem for a human operator。](images/ch02/clock-slew.svg){ width="65%" }

Slew依clock比server快或慢，決定調快還是調慢，見下表：

|           | clock比server | 做法           | 真實過1秒，clock讀數前進   |
| --------- | ------------- | -------------- | -------------------------- |
| Clock落後 | 慢了θ        | 調快 +500 ppm  | 1.0005 s（每秒追上0.5 ms） |
| Clock超前 | 快了θ        | 調慢 −500 ppm | 0.9995 s（每秒讓回0.5 ms） |

#### 保持一致：過程總結

每台電腦都有leap seconds和clock drift，***to avoid sudden jump (back or forth)***，這樣和real time保持一致：

![和real time保持一致的過程：Computer裡有RTC、System clock（kernel, in memory）、NTP client和Oscillator。① Store：開機時從battery-backed的RTC讀一次時間到System clock，之後每11分鐘或關機時write back到RTC。② Oscillator：quartz crystal產生tick，每個tick讓clock前進。③ Drift：oscillator有50–100 ppm的drift，造成skew θ。④ Fetch：NTP client定期向外面的NTP server（time.apple.com）取得offset θ。⑤ Adjust：NTP client調整System clock，θ小時slew，θ大時step。](images/ch02/keep-in-sync.svg){ width="95%" }

- **<span class="doc-c doc-c-violet">① Store</span>**：OS stores the current **timestamp** as a num locally；關機時由主機板上用電池供電的RTC（Real-Time Clock）繼續數。
- **<span class="doc-c doc-c-orange">② Oscillator</span>**：OS uses crystal oscillator to track **LOCAL second beats**（counter / holding register / clock tick interrupt，見[My Own Pace](#-2-my-own-paceoscillator)）。
- **<span class="doc-c doc-c-rose">③ Drift</span>**：Quartz crystal oscillators have **DRIFT** and **clock SKEW**（offset）。
- **<span class="doc-c doc-c-sky">④ Fetch</span>**：OS periodically fetches more **ACCURATE** timestamp from **NTP** server（including leap seconds），e.g. macOS預設用`time.apple.com`。
- **<span class="doc-c doc-c-teal">⑤ Adjust</span>**：
  - **a. Smear / Slew**：kernel調快或調慢時鐘的速度：
    - ***Smear*** would span **24 hours** for a leap second
    - ***Slew*** would span **5 minutes** for a clock skew < 125 ms
    - Reduce skew to ***a few milliseconds*** in good network（could be worse in bad network）
  - **b. Step or Panic**：if NTP / local offset too large。

![⑤ Adjust的兩種做法。a. Smear / Slew：kernel調快或調慢時鐘的速度；Smear spans 24 hours for a leap second；Slew spans 5 minutes for a clock skew < 125 ms；skew down to a few ms in good network（worse in bad network）。b. Step or Panic：if NTP / local offset too large；Step = jump to server time，Panic = leave it to a human。](images/ch02/clock-adjust.svg){ width="78%" .in-bullet .in-sub }

> [!NOTE]
> **Skew、Slew、Smear**長得很像，但一個是問題、兩個是解法：
>
> - **Skew**：***問題***。兩個clock在同一時刻讀到的時間差，也就是offset θ，由[clock drift](#clock-drift有多大)累積而來。
> - **Slew**：***修正skew的方法***。不跳時間，暫時把clock調快或調慢（最多500 ppm）；θ < 125 ms時用，約5分鐘內追上，見[Solution：Slew, Step, Panic](#solutionslew-step-panic)。
> - **Smear**：***處理leap second的方法***。事先把多出來的1秒平均攤到24小時（每秒約11.6 µs），clock就不會出現23:59:60，見[UTC &amp; Unix Timestamp](#-3-utc--unix-timestamp)。可以看成***事先排好的slew***。

### 💻 4. Bugfree Software：Time-of-Day Clock vs Monotonic Clock

#### Clock Comparison

***Most OS/Lang provide both clocks***：量「現在幾點」用time-of-day clock，量「經過多久」用monotonic clock。

![Time-of-Day Clock和Monotonic Clock的比較。別名：Time-of-Day Clock是real time clock（Unix/POSIX epoch timestamp）；Monotonic Clock是counter，monotonically increasing。起點：time since a fixed date（e.g. 1 January 1970 epoch）；time since arbitrary point（e.g. when machine booted up）。Move backwards：time-of-day clock may suddenly move forwards or backwards（NTP stepping），subject to leap second adjustments，小圖的線會往回掉；monotonic clock always moves forwards at near-constant rate，小圖的線一直往上。用途：timestamps can be compared across nodes（if synced）；good for measuring elapsed time on a single node。Java：System.currentTimeMillis()；System.nanoTime()。Linux：clock_gettime(CLOCK_REALTIME)；clock_gettime(CLOCK_MONOTONIC)。](images/ch02/clock-comparison.svg){ width="85%" }

#### Measuring Elapsed Time

Timeout、lease、failure detection都要量「經過多久」，***一定要用monotonic clock***。

##### Bad Code

<!-- hl: 2 4 -->

```java
// BAD: 用time-of-day clock量經過時間
long startTime = System.currentTimeMillis();
doSomething();   // NTP client steps the clock during this
long endTime = System.currentTimeMillis();
long elapsedMillis = endTime - startTime;
// elapsedMillis may be negative!
```

##### Good Code

<!-- hl: 2 4 -->

```java
// GOOD: 用monotonic clock量經過時間
long startTime = System.nanoTime();
doSomething();   // NTP client steps the clock: no effect
long endTime = System.nanoTime();
long elapsedMillis = (endTime - startTime) / 1_000_000;
// elapsedMillis is never negative
```

為什麼`System.nanoTime()`比較好：

- **① 單位更小**：單位是ns，適合量測很短的時間。
- **② 不受系統時間調整影響**：`System.nanoTime()`回傳的是相對時間，和系統時間無關，NTP或手動校時都不會讓它往回跳。
- **③ 適合時間間隔計算**：它的設計目的就是量測經過時間，因此比`System.currentTimeMillis()`更可靠。

> [!TIP]
> 💡 **一句話總結**
>
> 電腦靠quartz oscillator自己數時間，但有clock drift，所以要用NTP向UTC校正：skew小就slew慢慢追，大就step直接跳，太大就panic停下來。Step會讓time-of-day clock往前或往後跳，所以量經過時間要用monotonic clock。

## Order

### 📨 1. Concepts

#### Communication Basics

![通訊的基本概念，三欄是Name、解釋、圖，分成三組。Network layer（一個packet怎麼送）：Unicast：Sent to 1 host, e.g. a normal TCP connection，圖是A送1個packet給B。Multicast：Sent to hosts that joined a group, 1 packet sent, router copies it，圖是sender送1個packet給router，router複製給2台機器。Broadcast：Sent to all hosts on the LAN, e.g. ARP，圖是sender送進LAN，其他機器都收到。Distributed system layer（process之間怎麼溝通）：One-to-One：One process sends to another process, based on TCP unicast connection，圖是A和B之間1條TCP connection。Group comm（又叫broadcast）：One node sends to all members in a group, over unicast / multicast (mostly implemented in middleware)，圖是sender經過middleware送給group裡每個member。Timing model（msg latency有沒有上限）：Async: NO UPPER BOUND on latency；Partially-Sync: bound exists, unknown，圖是A送msg給B，delay是? ms。](images/ch02/comm-concepts.svg){ width="80%" }

#### Why Order is Important

兩個client同時更新replicated DB裡同一個帳戶（\$1000）：Update 1加\$100，Update 2加10%利息。兩個replica收到的順序不同，算出來的結果就不同，見下圖。

![Replicated DB的兩個replica都從$1000開始。Update 1：add $100；Update 2：increase by 10%。兩個client都把update送到兩個replica。Replica 1先做Update 1再做Update 2：$1000 + $100 = $1100，$1100 × 1.1 = $1210。Replica 2先做Update 2再做Update 1：$1000 × 1.1 = $1100，$1100 + $100 = $1200。兩個replica的結果不同（≠），inconsistent。](images/ch02/replicated-db-order.svg){ width="55%" }

***每個replica都要用同樣的順序套用update***，結果才會一致，所以broadcast除了送到，還要保證order。

### 📢 2. Broadcast

#### What is Broadcast

**Broadcast**（在distributed system裡也叫multicast）就是**group communication**：

- **<span class="doc-c doc-c-rose">Deliver to all</span>**：一個node送出msg，group裡***all nodes would DELIVER the msg***，包括sender。
- **<span class="doc-c doc-c-sky">Membership</span>**：group members可以是***fixed(static) || dynamic***，node可以隨時加入或離開。
- **<span class="doc-c doc-c-magenta">Fault tolerance</span>**：有一個node faulty時，***其他members carry on***，不會整個group停下來。
- **<span class="doc-c doc-c-amber">不是IP multicast</span>**：這裡的broadcast比IP multicast更general。***它建立在point-to-point messaging上***（例如TCP），由middleware對每個member各送一次，不需要network支援multicast（見[Concepts](#-1-concepts)的Multicast）。

![Broadcast的四個特性，一排四格。Deliver to all（incl. the sender）：sender送msg給group裡每個member，也deliver給自己。Membership（join / leave anytime）：一個node加入group，另一個node離開。Fault tolerance（others carry on）：group裡一個node crash，sender照樣送msg給其他members。Not IP multicast（1 send per member）：sender的middleware用TCP對每個member各送一次。](images/ch02/broadcast-group.svg){ width="90%" }

#### Receiving vs Delivering

Broadcast algorithm是夾在application和network中間的**middleware**，上面和application溝通，下面和network溝通，見下圖。

![Node A和Node B各有Application和Broadcast algorithm（middleware），下面共用Network（point-to-point send / receive）。① broadcast：Node A的Application把msg交給Broadcast algorithm。② send：Broadcast algorithm把msg送進Network。③ receive：Node B的Broadcast algorithm從Network收到msg。④ buffer：msg先放進Node B middleware裡的queue。⑤ deliver：Broadcast algorithm把msg交給Node B的Application。](images/ch02/receive-vs-deliver.svg){ width="70%" }

- **<span class="doc-c doc-c-orange">① broadcast</span>**：Node A的application把msg交給broadcast algorithm，要送給group裡所有node。
- **<span class="doc-c doc-c-rose">② send</span>**：broadcast algorithm用network提供的point-to-point send，對每個node各送一次。
- **<span class="doc-c doc-c-purple">③ receive</span>**：Node B的broadcast algorithm從network收到msg。
- **<span class="doc-c doc-c-amber">④ buffer</span>**：msg先放進queue，等條件滿足，例如排在它前面的msg都到了。
- **<span class="doc-c doc-c-sky">⑤ deliver</span>**：broadcast algorithm把msg交給Node B的application，application到這時才看得到這個msg。

***Receive和deliver是兩件事***：network送到的順序沒辦法控制，broadcast algorithm能控制的是**deliver的順序**。

#### Broadcast Algorithms

##### Safety & Liveness

Distributed system的property分成**<span class="doc-c doc-c-rose">safety</span>**和**<span class="doc-c doc-c-green">liveness</span>**兩種，見下圖。出問題時，***犧牲<span class="doc-c doc-c-green">liveness</span>，保全<span class="doc-c doc-c-rose">safety</span>***。

![Safety和Liveness。Safety（bad thing never happens）：時間軸上某一刻出現違反（X），violated → can't undo，例如deliver twice、wrong order。Liveness（good thing eventually happens）：時間軸上一路都是not yet，最後eventually完成（✓），例如msg delivered at last。下面一條：Trouble? Sacrifice liveness, keep safety。](images/ch02/safety-liveness.svg){ width="60%" }

##### Broadcast algorithm要解決的兩個問題

- **① 問題1 Reliable delivery**：***msg要送到每一個node***。就算中途有node crash，也不能有的node收到、有的沒收到。
  - **<span class="doc-c doc-c-rose">Safety</span>**：no DUPLICATE msgs, no FAKE msgs.
  - **<span class="doc-c doc-c-green">Liveness</span>**：if ONE correct node delivers a msg, ALL correct nodes EVENTUALLY deliver it.
- **② 問題2 Ordered delivery**：每個node deliver msg的順序要符合規定。這是***<span class="doc-c doc-c-rose">safety</span>***：用錯的順序deliver之後，就沒辦法收回。做法是[Receiving vs Delivering](#receiving-vs-delivering)的④：middleware先把msg留在buffer，等排在前面的msg都到了才deliver。***有三種Order Type： Fifo / Causal / Total***，見下表。

| Order<span class="in-bullet"></span> | 保證                                                                                              | 不保證                                                    |
| ------------------------------------ | ------------------------------------------------------------------------------------------------- | --------------------------------------------------------- |
| **FIFO**                       | 同一個node先broadcast的msg，每個node都先deliver                                                   | 不同node送的msg，每個node的順序可以不一樣                 |
| **Causal**                     | m1 → m2（[happened-before](#causality--concurrency)，可以是不同node送的），每個node都先deliver m1 | 互相concurrent（m1 ∥ m2）的msg，每個node的順序可以不一樣 |
| **Total order**                | 所有node deliver的順序***完全一樣***                                                      | 這個順序不一定符合FIFO或causal                            |

> [!NOTE]
> - **① FIFO vs Causal**：Causal包含FIFO，因為同一個node先後送的msg一定是m1 → m2。但兩個都管不到互相concurrent的msg，例如[Why Order is Important](#why-order-is-important)的Update 1和Update 2是兩個client各自送的。
> - **② Total order**：保證的範圍見下面三點。另外，在data sync中，***只有total order能保證兩個replica用一樣的順序套用***，replicated DB的結果才會一致。
>   - **<span class="doc-circ doc-c doc-c-green">2.1</span> <span class="doc-c doc-c-green">✓ 每個node的順序一樣</span>**：所有node deliver msg的順序完全相同。
>   - **<span class="doc-circ doc-c doc-c-green">2.2</span> <span class="doc-c doc-c-green">✓ Cross-node的順序保留</span>**：B deliver m1之後才送m2，所有node都是m1在前。
>   - **<span class="doc-circ doc-c doc-c-red">2.3</span> <span class="doc-c doc-c-red">✗ FIFO不保留</span>**：A先送m1、再送m2，所有node都可能先deliver m2、再deliver m1。
> - **③ 兩種都要**：用**FIFO-total order**，每個node的順序一樣，而且同一個node送的msg不會倒過來。它也一定符合causal：cross-node的順序total order已經保留（<span class="doc-circ">2.2</span>），同一個node的順序再由FIFO補上。<span class="in-bullet"></span>

##### Reliable delivery的三種做法

![Reliable delivery的三種做法，三格並排。① Best-effort：A、B、C三條時間線，A送m1給C成功，送給B的途中A crash，B沒收到。② Eager flooding：A送m1給B和C；B、C第一次收到m1時，各自re-broadcast給另外兩個node。③ Gossip：從一個node開始，每個node第一次收到msg時隨機forward給3個node，一輪一輪擴散到所有node。](images/ch02/broadcast-algorithms.svg){ width="90%" }

| 做法<span class="col-fit"></span>                                | 怎麼送                                                                             | 總msg數<span class="col-fit"></span> | 保證？<span class="col-fit"></span> | 問題                            |
| ---------------------------------------------------------------- | ---------------------------------------------------------------------------------- | ------------------------------------ | ----------------------------------- | ------------------------------- |
| **<span class="doc-c doc-c-rose">① Best-effort</span>**   | *sender直接送msg給每個node*，用***reliable link (retry+dedup)***         | n − 1                               | ❌                                  | sender中途crash，部分node收不到 |
| **<span class="doc-c doc-c-sky">② Eager flooding</span>** | *node**第一次**收到msg時*，re-broadcast給***所有nodes***           | O(n²)                               | ✅                                  | node多時msg太多                 |
| **<span class="doc-c doc-c-magenta">③ Gossip</span>**     | *node**第一次**收到msg時*，forward給***隨機k個node***（例如k = 3） | 約k × n                             | ⚠️ 高機率                         | 適合node很多的時候              |

- **<span class="doc-c doc-c-rose">Reliable link不夠</span>**：**reliable link** -- 就是msg掉了會retry、收到重複的會dedup。所以只能處理msg LOST或DUPLICATE，處理不了sender自己crash。例如A送給C之後、送給B之前crash，C deliver了m1，B永遠收不到。
- **<span class="doc-c doc-c-sky">Flooding怎麼補救</span>**：C第一次收到m1時，會再送給A和B。所以只要有一個正常的node收到，最後所有正常的node都會收到。順序要***先轉送、再deliver***：先deliver的話，node可能deliver之後就crash，msg沒有傳出去。
- **<span class="doc-c doc-c-magenta">Gossip為什麼要隨機</span>**：隨機挑node，msg會像傳染病一樣擴散，大約log n輪就傳遍整個group，不用每個node都送給所有人。

> [!NOTE]
> **In practice**：實務上幾乎***不直接用② Eager flooding***，因為O(n²)個msg太多。常見的是下面兩種：
>
> ![實務上的三種broadcast，三格並排。Leader + replicated log（majority ack → commit）：Leader把log append給三個follower，兩個打勾確認，第三個還缺一格。Gossip + anti-entropy（spread fast, then repair）：一個node用gossip傳給三個node；anti-entropy讓兩個replica互相比對（diff & fill），補上缺的那一格。Eager flooding (BFT)（all-to-all re-broadcast）：四個node兩兩相連，O(n²) msgs，其中一個是malicious node。](images/ch02/broadcast-in-practice.svg){ width="90%" }
>
> - **<span class="doc-c doc-c-violet">少數node（3～7個）、要強保證</span>**：用**leader + replicated log**。所有msg先交給leader，leader送給每個follower，一直retry到對方確認收到；大多數node確認後才算commit。例如Raft（etcd）、ZAB（ZooKeeper）、Kafka的partition replication。
>   - **Leader crash**：會選出新的leader，大多數node確認過的msg新leader一定有，所以不會遺失。msg數只有O(n)。
>   - **順便有total order**：leader決定了順序，所以它同時也是total order broadcast，也就是consensus在做的事。
> - **<span class="doc-c doc-c-green">大量node、可以接受eventual consistency</span>**：用**gossip + anti-entropy**。gossip先很快傳出去，**anti-entropy**再定期兩兩比對資料、補上漏掉的部分，最後做到reliable。例如Cassandra（用Merkle tree比對）、Consul（SWIM）、Redis Cluster。
> - **<span class="doc-c doc-c-rose">Eager flooding用在哪</span>**：node不多、又要防惡意node的BFT protocol，例如Bracha's reliable broadcast，這時O(n²)個msg還可以接受。

### 🪜 3. Total Order Broadcast

#### Atomic Multicast（Total Order Broadcast）

##### Reliable + Total Order

**<span class="doc-c doc-c-purple">Total order / Atomic</span> <span class="doc-c doc-c-sky">Broadcast / Multicast</span>**：前後各選一個組起來，都是同一個東西。它把[Broadcast algorithm要解決的兩個問題](#broadcast-algorithm要解決的兩個問題)一起解決：

- **Reliable**：msg送到***每一個正常的node***，不會有的收到、有的沒收到（**問題1**）。
- **Total order**：每個node deliver的***順序完全一樣***（**問題2**）。

Reliable delivery分別加上不同的order，可以組出6種multicast，見下圖。前3種只保證reliable；後3種再加上total order，就是**atomic multicast**。

![6種multicast。中間是Basic msg ordering：None、FIFO-ordered delivery、Causal-ordered delivery，每一種往左右各分出一個branch。左邊是TO delivery? No（order may differ per node）：Reliable multicast、FIFO multicast、Causal multicast。右邊是TO delivery? Yes（same order at all nodes）：Atomic multicast、FIFO atomic multicast、Causal atomic multicast，atomic用紫框標出。](images/ch02/multicast-six-versions.svg){ width="85%" }

##### Reliable vs Atomic Multicast

|                          | Reliable multicast                                                               | Atomic multicast                              |
| ------------------------ | -------------------------------------------------------------------------------- | --------------------------------------------- |
| **Delivery**       | All correct nodes deliver the **same set of msgs**                         | Same                                          |
| **Order**          | No guarantee                                                                     | **Same order** at all nodes             |
| **Implementation** | Easy: each node re-broadcasts ([flooding / gossip](#reliable-delivery的三種做法)) | Hard: nodes must **agree on one order** |

***兩者的差別只在order***：「每個node都deliver同一組msg」兩種都保證。Atomic multicast要讓所有node排出同一個順序，常見的做法有下面兩種。

#### Total Order Implementation

![Total order的兩種做法，金色圓點是deliver。① Single leader：all msgs go through the leader。A送m1、C送m2給leader，leader再依序把m1、m2送給A和C，所有node都是deliver m1 → m2。② Lamport clocks：sort by (timestamp, node ID)。A送出(1,A)、B送出(1,B)；C先收到(1,B)，但還沒收到A的msg，所以先wait；(1,A)到了之後，照(timestamp, node ID)排序，所有node都是deliver (1,A) → (1,B)。](images/ch02/total-order-impl.svg){ width="75%" }

##### 方法1：Single Leader

- **Leader（sequencer）**：指定***一個node當leader***，由它決定順序。
- **怎麼broadcast**：要broadcast的node先把msg送給leader，leader再用**FIFO broadcast**送給所有node。所有msg都經過同一個leader，***leader送出的順序就是所有node deliver的順序***。
- **<span class="doc-c doc-c-rose">問題1 Leader crash</span>**：leader crash之後，***沒有msg能再被deliver***，整個group停住。
- **<span class="doc-c doc-c-rose">問題2 換leader很難</span>**：要讓所有node同意誰是新leader，而且舊leader送到一半的msg不能漏、也不能重複，這需要***consensus***。

##### 方法2：Lamport Clocks

- **Timestamp**：每個msg帶上[Lamport timestamp](#lamport-clock)；timestamp一樣時用node ID比大小，所以所有msg能排成**一條total order**。
- **Deliver**：每個node照timestamp由小到大deliver。
- **<span class="doc-c doc-c-rose">問題：怎麼知道沒有更小的timestamp</span>**：deliver timestamp是T的msg之前，要確定所有小於T的msg都已經收到。做法是用**FIFO link**，並且等***每一個node***都送來一個timestamp ≥ T的msg。因為是FIFO，那個node之後不會再送來更小的timestamp。
- **<span class="doc-c doc-c-rose">代價</span>**：只要有一個node crash，或很久不送msg，***所有node都卡住不能deliver***，也就是犧牲liveness、保全safety（見[Safety &amp; Liveness](#safety--liveness)）。

#### FIFO / Causal Order Implementation

FIFO和causal不需要所有node協調，每個node看msg上帶的資訊，***自己就能決定***：

- **FIFO**：*每個sender替自己送的msg編**seq number***（1、2、3…）。receiver替每個sender記住「*下一個該deliver的seq*」，例如已經deliver到2，就記3；收到的號碼不是3（中間缺號），就先放進buffer，等3到了再依序deliver。
- **Causal**：*msg帶上sender的[vector clock](#vector-clock)*，記錄它依賴哪些msg。receiver等這些msg都deliver了，才deliver它。

> [!TIP]
> 💡 **一句話總結**
>
> Replica要用同樣的順序套用update，結果才會一致，所以broadcast除了***reliable***（送到每一個正常的node），還要保證***order***（FIFO、causal、total）。**Total order broadcast兩個都保證**，其中total order可以用single leader或Lamport clock實作，但遇到node crash都會卡住，**要靠consensus解決**。

## 思考題

??? question "1. 為什麼GPS和TAI不使用同一個時間？"

    **TAI**（International Atomic Time）：從1958年開始，全世界的原子鐘一起數秒。TAI是***事後才算出來的時間***：BIPM每個月收集全世界大約80個實驗室、400多個原子鐘的資料，加權平均後，計算出來的。所以TAI是一個「紙上的時間」，沒有任何一個時鐘當下就在輸出TAI。

    GPS衛星需要的是每一刻都能廣播出去的時間，不能等一個月後才知道準確值。所以GPS只能自己維護一套原子鐘（衛星和地面控制站），算出自己的**GPS time**，再向UTC(USNO)校正（不算leap second）。GPS time在1980-01-06啟用，選擇和那一刻的UTC對齊，而那時TAI已經領先19秒，所以***GPS = TAI − 19 s***。

??? question "2. Lamport clock裡T(e1) < T(e2)時，為什麼e1不可能發生在e2之後？"

    用反證法：***假設e1發生在e2之後***，也就是e2 → e1。

    - **Lamport clock的保證**：只要e2 → e1，T(e2)就一定比T(e1)小。因為從e2一路影響到e1的每一步，timestamp只會往上加：同一個process裡每個event都比前一個大；收到message時，取「自己的時鐘」和「message的時間」的max再+1，一定比送出的時間大。
    - **矛盾**：這樣會得到T(e2) < T(e1)，和題目的T(e1) < T(e2)相反，所以假設不成立。

    所以T(e1) < T(e2)時，只排除了「e2 → e1」，剩下兩種可能：e1 → e2，或e1 ∥ e2。

    **例子**：m1～m5那張圖裡，P2收到m1時是16，P3送出m2時是20，16 < 20。

    - **20不可能影響16**：P3在20之後送出的任何message，到了P2都會被改成比20大的值，不可能回頭變成16。
    - **16也沒有影響20**：P3送出m2之前沒有收到過P2的消息，所以兩者是concurrent。

??? question "3. 為什麼電腦不連網很久，時間會錯？如何更正？更正的過程中，會不會影響server的時間？"

    **為什麼會錯**：電腦自己的時間靠quartz oscillator數tick，關機時靠主機板上用電池供電的RTC繼續數，兩者都有**clock drift**（一般50–100 ppm）。不連網就沒有NTP校正，誤差會***一直累積***：80 ppm時每天差約6.9 s，一個月差約3.5分鐘（見[Clock Drift有多大](#clock-drift有多大)）。RTC電池沒電的話，開機時甚至會回到很久以前的時間。

    **如何更正**：重新連網後，NTP client向server取時間，算出clock skew θ，依θ的大小處理（見[Solution：Slew, Step, Panic](#solutionslew-step-panic)）：

    - **θ小**：slew，把時鐘調快或調慢（最多500 ppm），慢慢追上，時間不會跳。
    - **θ大**：step，直接跳到server的時間。不連網很久通常是這種情況。
    - **θ非常大**：ntpd預設會panic、停下來等人處理。所以開機時的第一次對時通常***允許直接step***：例如`ntpd -g`允許第一次調整超過panic的門檻，chrony用`makestep`設定只在前幾次更新時step。

    **會不會影響server的時間**：

    - **NTP server不受影響**：client / server模式下，時間是***單向***的。client只讀server的時間、只調整自己的clock，server不會因為client的時間而改變。互相對時的symmetric peers也會用演算法排除誤差大的來源，而沒對到時間的機器（Stratum 16）不會被當成時間來源。
    - **被更正的這台機器如果是server，上面的app會受影響**：step時time-of-day clock會突然往前或往後跳，app看到的時間不連續；slew時時間連續，只是速度稍微不同。monotonic clock兩種情況都不會往回跳。跳動會造成什麼bug，見第4題。

??? question "4. Distributed system deal with NTP step (time jump back/forwards)時間調整？會不會有bug？"

    **會**。NTP step讓time-of-day clock突然往前或往後跳，凡是依賴「現在幾點」的邏輯都可能出錯：

    - **量經過時間**：用time-of-day clock算elapsed time，結果可能變成負數或突然很大，timeout提早觸發或永遠不觸發（見[Measuring Elapsed Time](#measuring-elapsed-time)）。
    - **Lease和lock**：node用自己的時鐘判斷lease有沒有過期。時鐘往前跳，leader以為lease還在，其他node卻已經選出新leader，兩個node同時認為自己是leader（***split brain***）。
    - **Last write wins（LWW）**：用timestamp決定哪個write勝出。時鐘往回跳的node寫入的timestamp比較小，新的write反而被舊的蓋過，***資料默默遺失***。
    - **排序和排程**：log的順序錯亂；cron或scheduled job重複執行或被跳過；token、TLS憑證的有效期驗證失敗。

    **怎麼處理**：

    - **量時間用monotonic clock**：Java的`System.nanoTime()`、Linux的`CLOCK_MONOTONIC`，step不會影響它。
    - **盡量slew，不要step**：NTP config限制只在開機時step；leap second用smear攤開。
    - **跨node的順序不靠physical time**：用logical clock（Lamport clock、vector clock，見[Logical Time](#logical-timeevents-order-clock)），或像Google Spanner的TrueTime，承認誤差範圍並等待誤差過去。
    - **Lease留安全邊際**：lease的時間扣掉最大可能的clock skew，再加上fencing token，讓舊leader的請求被拒絕。
    - **監控clock skew**：偏差太大的node就移出cluster，例如CockroachDB的node和其他node的時間差超過設定的max offset時，會自己停止。

## Reference

- **[Distributed Systems lecture series](https://www.youtube.com/playlist?list=PLeKd45zvjcDFUEv_ohr_HdUFe97RItdiB)**（Martin Kleppmann）：3.1 Physical time、3.2 Clock synchronization、3.3 Causality and happens-before、4.1 Logical time、4.2 Broadcast ordering、4.3 Broadcast algorithms
- **更多參考資料**：見Distributed System的[Reference](reference.md)頁
