---
icon: lucide/clock
---
# Ch-2 Time, Clock & Order

**目錄**

- [Basic Concepts](#basic-concepts)
- [Physical Time：Time Systems](#physical-timetime-systems)
- [Logical Time：Events Order Clock](#logical-timeevents-order-clock)
- [Computer Time](#computer-time)
- [思考題](#思考題)
- [Reference](#reference)

## Basic Concepts

*Distributed system裡的節點要互相配合，為什麼需要時間？時間又會怎麼出錯？*

### Synchronization與Coordination

Distributed system裡需要time的兩個核心概念：***Synchronization***和***Coordination***。

![Synchronization與Coordination](images/ch02/sync-coordination.svg){ width="80%" }

- **Synchronization**：**讓節點之間的狀態一致**，可以是執行的步調，也可以是資料<span class="analogy">比喻：廚房裡每個廚師的步調和手上的菜單都要對得上</span>。
  - **Process synchronization**：*一個process等另一個做完<span class="paren-word">（排隊）</span>*。distributed system裡只能靠**timeout**判斷對方是不是掛了。
  - **Data synchronization**：*讓每個replica的內容一樣<span class="paren-word">（一致）</span>*。兩邊同時被改時，要知道**誰先誰後**。
- **Coordination**：**讓節點對「who does what, what is allowed」有共識**，大家照同一套規則行動<span class="analogy">比喻：廚房要有人說了算，也要有大家都守的規矩</span>。
  - **Leader election**：*選一個leader統一做決定<span class="paren-word">（總統）</span>*，靠heartbeat和lease確認它還活著。
  - **Global constraint**：*整個cluster都要遵守的規則<span class="paren-word">（法律）</span>*，例如ID不能重複、distributed lock、全域遞增的編號。

兩類的差別：***Synchronization管是否一樣，Coordination管誰說了算***。所以[時間不可靠](#how-time-could-go-wrong)時，它們都會出問題。

### Why Need Time

1. **定時**：***scheduler***在指定的時間執行工作。
2. **重試**：用***timeout***判斷對方是不是***failure***，再決定要不要***retry***。
3. **TTL**：***cache validity*** -- 判斷cache還在不在有效期限內。
4. **協調**：cross-nodes ***DB/Txn/order***
5. **記錄**：***profiling / performance measuring / monitoring / logs***

![Why Need Time](images/ch02/why-need-time.svg){ width="86%" }

### How Time Could Go Wrong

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

![5種time system的比較表。欄位依序是：每天固定秒數、和地球自轉一致、每秒長度恆定、是否使用原子鐘、Epoch Starting Time、和UTC之間相差時間、Counter單調遞增。UT1（宏觀／天文）：86,400 UT1秒；和地球自轉一致；每秒長度不恆定（地球自轉速度不constant）；不用原子鐘（用VLBI觀測quasar量地球自轉）；沒有epoch（用地球自轉角度表示）；DUT1 = UT1 − UTC，保持在±0.9秒以內；單調遞增。TAI（微觀／原子）：86,400 SI秒；和地球自轉不一致；每秒長度恆定；用原子鐘（約450座原子鐘的加權平均）；起點1958-01-01T00:00:00 TAI（當時和UT2一致）；比UTC快37秒（2017年起）；單調遞增。GPS Time：86,400 SI秒；和地球自轉不一致；每秒長度恆定；用原子鐘；起點1980-01-06T00:00:00 UTC；比UTC快18秒（= TAI − 19秒，固定）；單調遞增。UTC（統一／現代）：每天86,400、86,401或86,399 SI秒，依leap second；大致和地球自轉一致（靠leap second，和UT1差距小於0.9秒）；每秒長度恆定（1972年起）；用原子鐘（TAI + leap seconds）；1972-01-01T00:00:00 UTC起是現在的形式（1961年開始用）；和UTC相差0；單調遞增（leap second記成23:59:60）。Unix/POSIX Epoch Timestamp（kernel的系統時間）：每天固定86,400秒，leap second那天實際有86,401 SI秒；大致和地球自轉一致（跟著UTC）；每秒長度不恆定（有些NTP server會smear leap second，其他的由電腦自己處理）；間接使用原子鐘（電腦用石英晶體，透過NTP同步到UTC）；起點1970-01-01T00:00:00 UTC；跟著UTC但不算leap seconds（POSIX本身不smear）；不單調遞增（leap second重複，NTP或手動校時會往前或往後撥）。註解：SI秒像一把鋼尺，刻度永遠一樣長；UT1秒像一條橡皮筋尺，兩端固定在地球轉一圈的起點和終點，中間永遠畫86,400格。電腦上的時間：kernel內部存的是Unix timestamp，顯示給人看時，換算成UTC再加上時區。2022年CGPM決議：最晚2035年起停止插入leap second，UTC和UT1的差距之後可以超過0.9秒。](images/ch02/time-systems.svg){ width="100%" }

### UT1

*UT1是看地球自轉算出來的時間：太陽回到同一個位置，就是一天。*

![左圖Transit of the sun：Day 1正午時太陽在正上方；地球自轉一圈23 h 56 m後，再對著同一顆遠方的星星（sidereal day），但地球也沿公轉軌道前進了，要多轉約4分鐘，太陽才回到正上方，共24 h，就是一個solar day（實際每天只前進約1°，圖中放大）。右圖Greenwich Mean Time (GMT, solar time)：it's noon when the sun is in the south, as seen from the Greenwich meridian。地球儀上標出經度0°的Greenwich meridian，圓形放大圖標出倫敦；平均太陽正對這條經線時是12:00 GMT。GMT看的是平均太陽，不是當天實際的太陽。](images/ch02/ut1-solar-day-gmt.svg){ width="100%" }

- **① Transit of the sun -- *Noon time***：The highest point of the sun in the sky。兩次transit之間是一個**solar day**。
- **② Mean solar day -- *地球公轉速度不平均和傾斜***：Earth's elliptical orbit and axial tilt。使用mean solar day，模擬等速移動的平均太陽。太陽transit時刻最大差16分鐘。
- **③ Earth's rotation speed wobbles -- *not constant speed***：Tidal friction slows Earth's rotation over the long term, while earthquakes, the atmosphere, and changes in Earth's core make it irregular. 差別ms級別。
- **④ 現在怎麼量 -- *用VLBI電波望遠鏡觀測quasar***：計算出地球的自轉角度和速度（quasar：超亮超遠、位置穩定的電波源）。

### TAI & GPS

*TAI和GPS time都是數原子鐘的振動算出來的：每一秒都一樣長，但和地球自轉無關。*

- **TAI**（International Atomic Time）：
  - **Atomic clock**：Cesium-133原子振動9,192,631,770次 = 1秒
  - **Constant second duration**：每秒一樣長，一天固定86,400秒
  - **事後才算出來的紙上時間**：BIPM收集全世界約80個實驗室、約450個原子鐘的資料，***加權平均後每個月公布一次，沒有任何一個時鐘當下就在輸出TAI***
- **GPS time**：
  - **GPS和TAI的起點不同，但時差永遠恆定**：GPS time在1980-01-06和UTC對齊，那時TAI已經比UTC快19秒，所以***GPS = TAI − 19 s***。兩者都是atomic clock在數秒，都不插leap second，所以19秒永遠不變。另外，**現在GPS比UTC快18秒，但這個差距會根據leap second的插入而改變**。
  - **GPS as time source**：receiver收到至少4顆衛星的訊號，解出位置和自己的時鐘誤差，就拿到精確的時間；data center在屋頂裝天線，接到機房的GPS clock，其他server再用NTP / PTP向它對時。和TAI不同，***GPS time當下就拿得到***：衛星每一刻都在廣播。

![GPS as time source：大約30顆衛星，每顆都帶著原子鐘，廣播目前的時間和位置。訊號穿過ionosphere和troposphere到達屋頂的天線；距離 = 光速 × delay，收到至少4顆衛星就能解出x、y、z和clock offset，另外要修正大氣和相對論的影響。data center要在屋頂裝天線](images/ch02/gps-time-source.svg){ width="80%" .in-bullet }

### UTC & Unix Timestamp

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
    - **Step & Smear**：*OS would **slow down** or **speed up** the clock* ticking speed to accommodate leap seconds by spreading the leap second out through a day（**12 hours BEFORE & AFTER the insertion point**）
      ![Step和Smear的比較：Step（一次插入）在12/31 23:59:60多停1秒；Smear（平均攤開）把這1秒平均分給前後各12小時，從12/31 12:00:00（−12 h）到01/01 12:00:00（+12 h），每一秒 +11.6 μs。兩條線之間 = 1小時，每小時分到1/24秒（≈ 41.7 ms）。](images/ch02/leap-smear.svg){ width="75%" }
    - **Second Offset**：1 million / 86400 = ***11 ppm per second*** during SMEARING period

      > [!NOTE]
      > **ppm**（parts per million）是百萬分之一，11 ppm就是每秒差約11 µs。
      >

## Logical Time：Events Order Clock

*Events order clock是一個counter of events，讓所有節點的event有TOTAL ORDER across nodes，同時保留causality和concurrent的關係。*

### Why Need Logical Time

下圖對比兩種counter：**Physical Time**（Time Systems）數的是秒，**Logical Time**（Events Order Clock）數的是event。physical clock分不出causality和concurrent，所以需要logical clock。

![Time Systems和Events Order Clock的對比。Time Systems（Physical Time）：counter of seconds，TOTAL ORDER across nodes，UTC is people's favorite，例如2026-12-03T10:30:00Z。Events Order Clock（Logical Time）：counter of events，TOTAL ORDER across nodes，to preserve causality && concurrent。中間的箭頭：physical clock could NOT capture CAUSALITY / CONCURRENT relationship，we need LOGICAL CLOCKS。](images/ch02/time-vs-event-clock.svg){ width="85%" }

### 2種Logical Time

#### Causality & Concurrency

![Lamport clock和Vector clock的比較：可以檢測concurrent events嗎？Lamport clock：Total Order with Causality（所有event排成一條線），e1 → e2 ⟹ T(e1) < T(e2)，反向不一定成立（e1 → e2 ⇍ T(e1) < T(e2)，也可能是concurrent）；不能檢測concurrent events，less storage、more compact。Vector clock：Partial Order with Causality（會分岔的圖，沒有路徑相連的event是concurrent），e1 → e2 ⟺ T(e1) < T(e2)、e1 = e2 ⟺ T(e1) = T(e2)、e1 ∥ e2 ⟺ T(e1) ∥ T(e2)；可以檢測concurrent events，more storage、more info。](images/ch02/lamport-vs-vector.svg){ width="70%" }

| 符號 | 意思 | 說明 |
| --- | --- | --- |
| **→** | ***happened‑before*** | e1 → e2表示e1發生在e2之前，而且e1可能影響e2，例如同一個process裡的先後，或是e1送出message、e2收到 |
| **∥** | ***concurrent*** | e1 ∥ e2表示兩者互相沒有happened-before的關係，誰也影響不了誰 |
| **⟹** | 單向推出 | 如果左邊成立，右邊一定成立，反過來不一定 |
| **⟺** | 雙向 | 左右兩邊一定同時成立或同時不成立 |
| **T(e)** | timestamp | event e的timestamp |

#### Lamport Clock

- **e1 → e2 ⟹ T(e1) < T(e2)**：***只能單向推論***。e1在e2之前，T(e1)一定比較小；但反過來不成立，T(e1) < T(e2)時，e1可能在e2之前，也可能和e2 concurrent，但***不可能在e2之後***，為什麼見[思考題2](#思考題)。

![Lamport clock的message例子：P1、P2、P3三個process的時鐘速度不同（每次加6、8、10）。m1～m5是process之間的message，收到message時，如果自己的時鐘比message上的時間小，就改成message的時間 + 1（例如m4：60+1 = 61，m5：69+1 = 70），修正過的時鐘另外標出。Lamport Clock：T1 < T2 ⇒ concurrent or causality；causality ⇒ T1 < T2。Vector Clock：causality ⇔ T1 < T2。Problem：T_rcv(m1) < T_snd(m2)不能表達causality，也就是說無法判斷event(16) → event(20)，也有可能是concurrent；如果我們希望Time(event A) < Time(event B)一定推出event A cause event B，就要使用vector clock。](images/ch02/lamport-clock-messages.svg){ .in-bullet }

#### Vector Clock

- **雙向（⟺）都成立**：只看timestamp就能判斷兩個event的關係，見下表。例子是3個process的vector clock，每個entry是一個process的counter。

| 公式<span class="in-bullet"></span>  | 意思                                                    | 例子                   |
| ------------------------------------ | ------------------------------------------------------- | ---------------------- |
| **e1 → e2 ⟺ T(e1) < T(e2)**  | **每個entry都 ≤**，而且至少一個entry <           | [1, 0, 0] < [2, 1, 0]  |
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

## Computer Time

![Computer time的4個部分：Source of Truth是NTP（UTC），periodic sync到hardware；My Own Pace是oscillator，local tick到hardware；Combined | Hardware是NTP + Oscillator，exposed as software；Bugfree | Software分成Time-of-Day Clock vs Monotonic Clock，most OS/Lang provide both clocks。](images/ch02/computer-time.svg){ width="100%" }

### Source of Truth：NTP (UTC)

**NTP**（Network Time Protocol）是電腦取得UTC的方式：最上層的server接著原子鐘或GPS，一層一層把時間傳下去，client透過網路向server對時。

#### NTP如何取得Real Time

- **① UTC**：可以把NTP看成UTC的***Reliable Time Provider***。
- **② TAI / GPS**：NTP從原子鐘或GPS時鐘sync time（見[TAI & GPS](#tai--gps)）。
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
  - **Stratum 0**：reference clock（原子鐘、GPS），本身不在網路上。
  - **Stratum 1**：直接接reference clock的primary server。
  - **Stratum 2～15**：向上一層對時的secondary server。
  - **Stratum 16**：unsynchronized，還沒對到時間。

![NTP stratum：最上面是Authoritative clock（Stratum 0），往下依序是Primary servers（Stratum 1）、Secondary servers（Stratum 2）、Tertiary servers（Stratum 3）、Quaternary servers（Stratum 4）。上一層是server、下一層是client；同一層的server之間是symmetric peers；Stratum 3用broadcast/multicast把時間傳給Stratum 4。](images/ch02/ntp-stratum.svg){ width="60.5%" .in-bullet .in-sub }

### My Own Pace：Oscillator

![How computer uses quartz crystal oscillation to track time：① Quartz crystal以穩定的頻率振動，頻率由crystal kind、cut、physical pressure決定，產生pulses from oscillator。② Each pulse DECREMENT counter by ONE：input pulses送進micro-controller的counter，每個pulse讓counter −1。③ counter == 0時產生INTERRUPT，也就是一次clock tick。④ Counter從holding register重新載入值X（val == X），重新開始倒數。](images/ch02/quartz-oscillation.svg){ width="80%" }

### Combined Hardware：NTP + Oscillator

### Bugfree Software：Time-of-Day Clock vs Monotonic Clock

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

## Reference

- **[Distributed Systems lecture series](https://www.youtube.com/playlist?list=PLeKd45zvjcDFUEv_ohr_HdUFe97RItdiB)**（Martin Kleppmann）：3.1 Physical time、3.2 Clock synchronization、3.3 Causality and happens-before、4.1 Logical time、4.2 Broadcast ordering、4.3 Broadcast algorithms
- **更多參考資料**：見Distributed System的[Reference](reference.md)頁
