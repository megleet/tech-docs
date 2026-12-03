---
icon: lucide/clock
---
# Ch-2 Time, Clock & Order

**目錄**

- [Basic Concepts](#basic-concepts)
- [Physical Time：Time Systems](#physical-timetime-systems)
- [Logical Time：Events Order Clock](#logical-timeevents-order-clock)
- [思考題](#思考題)
- [Reference](#reference)

## Basic Concepts

*Distributed system裡的節點要互相配合，為什麼需要時間？時間又會怎麼出錯？*

### Synchronization與Coordination

Distributed system裡需要time的兩個核心概念：***Synchronization***和***Coordination***。

![Synchronization與Coordination](images/ch02/sync-coordination.svg){ width="80%" }

- **Synchronization**：**讓節點之間的狀態一致**，可以是執行的步調，也可以是資料<span class="analogy">比喻：廚房裡每個廚師的步調和手上的菜單都要對得上</span>。
  - **Process synchronization**：*一個process等另一個做完*。distributed system裡只能靠**timeout**判斷對方是不是掛了。
  - **Data synchronization**：*讓每個replica的內容一樣*。兩邊同時被改時，要知道**誰先誰後**。
- **Coordination**：**讓節點對「who does what, what is allowed」有共識**，大家照同一套規則行動<span class="analogy">比喻：廚房要有人說了算，也要有大家都守的規矩</span>。
  - **Leader election**：*選一個leader統一做決定（總統）*，靠heartbeat和lease確認它還活著。
  - **Global constraint**：*整個cluster都要遵守的規則（法律）*，例如ID不能重複、distributed lock、全域遞增的編號。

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

![Time Systems和Events Order Clock的對比。Time Systems：counter of seconds，TOTAL ORDER across nodes，UTC is people's favorite，例如2026-12-03T10:30:00Z。Events Order Clock：counter of events，TOTAL ORDER across nodes，to preserve causality && concurrent。中間的箭頭：physical clock could NOT capture CAUSALITY / CONCURRENT relationship，we need LOGICAL CLOCKS。](images/ch02/time-vs-event-clock.svg){ width="85%" }

## 思考題

??? question "1. 為什麼GPS和TAI不使用同一個時間？"

    **TAI**（International Atomic Time）：從1958年開始，全世界的原子鐘一起數秒。TAI是***事後才算出來的時間***：BIPM每個月收集全世界大約80個實驗室、400多個原子鐘的資料，加權平均後，計算出來的。所以TAI是一個「紙上的時間」，沒有任何一個時鐘當下就在輸出TAI。

    GPS衛星需要的是每一刻都能廣播出去的時間，不能等一個月後才知道準確值。所以GPS只能自己維護一套原子鐘（衛星和地面控制站），算出自己的**GPS time**，再向UTC(USNO)校正（不算leap second）。GPS time在1980-01-06啟用，選擇和那一刻的UTC對齊，而那時TAI已經領先19秒，所以***GPS = TAI − 19 s***。

## Reference

- **[Distributed Systems lecture series](https://www.youtube.com/playlist?list=PLeKd45zvjcDFUEv_ohr_HdUFe97RItdiB)**（Martin Kleppmann）：3.1 Physical time、3.2 Clock synchronization、3.3 Causality and happens-before、4.1 Logical time、4.2 Broadcast ordering、4.3 Broadcast algorithms
- **更多參考資料**：見Distributed System的[Reference](reference.md)頁
