---
icon: lucide/calendar-clock
---
# Ch-8 Scheduler

**目錄**

- [資源模型](#資源模型)
- [QoS和eviction](#qos和eviction)
- [Scheduler怎麼選Node](#scheduler怎麼選node)
- [Scheduling framework](#scheduling-framework)
- [Priority和preemption](#priority和preemption)
- [GPU和Device Plugin](#gpu和device-plugin)
- [思考題](#思考題)

## 資源模型

*Pod要用多少CPU和mem，怎麼告訴Kubernetes？*

### 📦 1. 資源寫在Pod上

[Pod是Kubernetes最小的排程單位](chap-4-container-orchestration-pod.md#-4-為什麼排程單位是pod)，所以***和排程、資源管理有關的欄位，都寫在Pod上***。其中最重要的是**CPU**和**mem**：

<!-- hl: 9 10 11 12 13 14 15 18 19 20 21 22 23 24 -->

```yaml
apiVersion: v1
kind: Pod
metadata:
  name: frontend
spec:
  containers:
  - name: web                 # app
    image: nginx
    resources:
      requests:
        cpu: "250m"
        memory: "64Mi"
      limits:
        cpu: "500m"
        memory: "128Mi"
  - name: log-agent           # 收log的sidecar
    image: fluent/fluent-bit
    resources:
      requests:
        cpu: "50m"
        memory: "32Mi"
      limits:
        cpu: "100m"
        memory: "64Mi"
```

- **resources寫在每個container上**：`resources`在`containers[]`底下，每個container各寫一份。
- **Pod的總量由scheduler算出來**：scheduler看的不是單純的加總，而是：
  - **一般container**：全部加起來，例如上面的Pod，`requests.cpu`是250m + 50m = **300m**，`requests.memory`是64Mi + 32Mi = **96Mi**；
  - **[init container](chap-4-container-orchestration-pod.md#-1-init-container啟動前的準備)**：一個一個依序執行，所以只取**最大的那一個**，再和一般container的總和比，取大的；
  - **[sidecar](chap-4-container-orchestration-pod.md#-2-sidecar和app一起執行)**（`restartPolicy: Always`的init container）：和一般container一起跑，所以***要加進總和***。

<img src="images/ch08/pod-requests-formula.svg" alt="Pod的requests（scheduler用的值）= max(Σ一般container + Σsidecar, 最大的init container)。一般container和sidecar一起跑，全部加起來；init container依序跑，一次只跑一個，所以只取最大的。例子：log-agent改寫成sidecar，再加一個要400m的init container，400m = max(web的250m + log-agent的50m, init container的400m)" width="100%">

**resources也可以寫在Pod這一層**：在`spec.resources`寫整個Pod的額度，由Pod裡所有container共用，不用逐一allocate。這是**Pod-level resources**，只支援CPU、mem和hugepages：

```yaml
spec:
  resources:              # 整個Pod共用
    requests:
      cpu: "500m"
      memory: "128Mi"
    limits:
      cpu: "1"
      memory: "256Mi"
  containers:
  - name: web
    image: nginx
  - name: log-agent
    image: fluent/fluent-bit
```

### 🧮 2. CPU和mem的單位

#### 🖥️ CPU：以「CPU的個數」為單位

- **`1`是1個CPU**：等於1個vCPU，或physical core上的1個hyperthread，看Node的硬體決定。
- **可以寫小數**：`500m`就是500 millicpu，也就是**0.5個CPU**。最小單位是`1m`。
- ***寫`500m`，不要寫`0.5`***：兩者完全一樣，API Server會把`0.5`統一存成`500m`，`kubectl get`看到的也是`500m`。

#### 💾 mem：以bytes為單位

有兩組單位：

| 寫法                                     | 進位     | 例子                                                                                |
| ---------------------------------------- | -------- | ----------------------------------------------------------------------------------- |
| **`Ki`、`Mi`、`Gi`、`Ti`** | 2的次方  | `1Mi` = 1024 × 1024 = 1,048,576 bytes；上面例子的`64Mi`就是2²⁶ bytes         |
| **`K`、`M`、`G`、`T`**     | 10的次方 | `1M` = 1000 × 1000 = 1,000,000 bytes，比`1Mi`少大約5%；`1G`比`1Gi`少大約7% |

- **統一用`Mi`、`Gi`**：和`free`、`top`這些工具看到的數字一致。
- **YAML裡不寫`B`**：寫`64Mi`，不是`64MiB`，後者會被API Server拒絕。
- **mem不要寫小寫`m`**：`m`的意思是「千分之一」，和CPU的`500m`一樣。所以`memory: 128m`是128 × 0.001 = ***0.128 bytes***，不是128MiB；mem請寫`128Mi`。

### 🗜️ 3. 可壓縮和不可壓縮資源

Kubernetes用`requests`和`limits`管理的資源有三種：**CPU**、**mem**，以及**`ephemeral-storage`**（Pod在Node disk上用的空間）。scheduler排程時三者都會檢查，但用到上限時，結果完全不同：

| 資源                        | 類型                                 | 用到上限時                                                                                                                                               |
| --------------------------- | ------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **CPU**               | **compressible**（可壓縮）     | kernel限制它能用的CPU時間（**throttling**），container只會**變慢，不會被殺掉**                                                               |
| **mem**               | **incompressible**（不可壓縮） | kernel的**OOM killer**殺掉container裡的process；kubelet再依`restartPolicy`重啟container，`kubectl get pod`會看到`OOMKilled`和restart次數增加 |
| **ephemeral-storage** | **incompressible**             | Node的disk空間，例如[emptyDir、log、container的writable layer](chap-9-volume.md#storage的分類)；用量超過limit時，Pod會被**evict**                   |

- **被殺的是container，不是Pod**：mem超過limit時，OOM kill的是container裡的process，Pod還在，container會被重啟。
- **Node的mem不夠是另一回事**：scheduler只看`requests`，所以一台Node上所有Pod的`limits`加起來可以超過Node的mem（見[overcommit](#-4-requests和limits)）。例如4Gi的Node上有4個Pod，每個`requests`是1Gi、`limits`是2Gi；每個Pod都用1.5Gi，***沒超過自己的limit***，但加起來**6Gi**，Node的mem不夠了。這時kubelet會主動**evict** Pod，見[QoS和eviction](#qos和eviction)。

### ⚖️ 4. requests和limits

#### 🎯 requests和limits的差別

每種資源都分成`requests`和`limits`：

- **`requests`**：保證能從scheduler拿到的量。
  - **scheduler只看`requests`**：決定Pod能不能放進一台Node。它***不看`limits`，也不看實際用量***。
  - **CPU緊張時依比例allocate**：`requests.cpu`會寫進cgroup。
  - **mem緊張時evict**：Node的mem不夠時，用量超過`requests`越多的Pod，越先被evict。
- **`limits`**：不能超過的上限。寫進cgroup。
  - CPU用到上限會被throttle，mem超過上限會被OOM kill。

#### 🗂️ 對應到cgroup的檔案

這些值最後都變成cgroup v2的檔案，原理見[Ch-1的cgroups](chap-1-container-namespace-cgroups.md#-3-實際建立一個cgroup)：

| 欄位                                                  | cgroup v2的檔案 | 效果                                                              |
| ----------------------------------------------------- | --------------- | ----------------------------------------------------------------- |
| `requests.cpu`                                      | `cpu.weight`  | CPU不夠用時，各container依這個比例allocate                            |
| `limits.cpu`                                        | `cpu.max`     | `500m`寫成`50000 100000`：每100ms最多用50ms                   |
| `requests.memory`                                   | 不寫進cgroup    | 只給scheduler和eviction用                                         |
| `limits.memory`                                     | `memory.max`  | `128Mi`寫成`134217728`，超過就OOM kill                        |
| `requests.cpu`（[Guaranteed](#-1-guaranteed)、整數） | `cpuset.cpus` | static CPU manager policy時才有：只能在這幾個核上跑，不和別人共用 |

> [!TIP]
> 💡 **共享和綁核**
>
> 限制container用CPU有兩種方式：一種是**共享**，container不固定在哪個核，和別人一起用所有的核，CPU不夠時照`cpu.weight`的比例allocate；另一種是**綁核**，用cgroup的`cpuset.cpus`指定container***只能在哪幾個核上跑***，這幾個核不和別人共用。在Kubernetes裡，綁核由kubelet的CPU Manager處理，不用自己設`cpuset`。

#### 🧮 實際寫進cgroup的值怎麼算

- **`limits.cpu` → `cpu.max`**：這個檔案裡有兩個數字，用空格隔開，例如`50000 100000`，單位都是微秒（µs）：
  - **週期（第二個數字）**：多久重新計算一次，kubelet default設成100000µs（100ms），一般不會改；
  - **quota（第一個數字）**：每個週期內，最多能用多少CPU時間：
    - **quota = `limits.cpu` × 週期**：`500m`是0.5 × 100000 = 50000，寫成`50000 100000`，每100ms最多用50ms，也就是***半個CPU***；`2`寫成`200000 100000`，每100ms可以用200ms，因為同時跑在2個CPU上。

<img src="images/ch08/cpu-max-quota.svg" alt="cpu.max的quota和週期。limits.cpu: 500m寫成cpu.max 50000 100000：每個100ms的週期裡，前50ms（quota）可以跑，後50ms被throttled，等下一個週期，0到300ms重複三次。limits.cpu: 2寫成cpu.max 200000 100000：每個週期裡CPU 1和CPU 2各跑100ms，2個CPU × 100ms = quota 200ms，可以一直跑" width="100%">

其他幾個值比較單純：

- **`limits.memory` → `memory.max`**：直接換算成bytes。`128Mi`是128 × 1024 × 1024 = `134217728`。
- **`requests.memory`**：不寫進cgroup，只給scheduler和eviction用。
- **`requests.cpu` → `cpu.weight`**：`cpu.weight`是***搶CPU時的allocation比例***，只在CPU不夠用時才有作用。
  - **例子**：Node只有1個CPU，A、B兩個container都想用滿。A的`cpu.weight`是100、B是300，就照100：300的比例allocate，A拿到25%、B拿到75%；B閒著時，A可以用滿100%。
  - **和`cpu.max`的差別**：`cpu.max`是硬上限，CPU閒著也不能超過；`cpu.weight`平常不限制任何人，只決定搶CPU時誰拿得多。
  - **為什麼分兩步**：Kubernetes最早是照cgroup v1設計的，v1用`cpu.shares`表示權重，約定**1個CPU = 1024 shares**，所以kubelet到現在還是先算出**shares** = millicpu × 1024 ÷ 1000，例如`250m` → 256；cgroup v2改用`cpu.weight`，範圍變成1～10000、default 100，所以container runtime（例如runc）再把shares換算成`cpu.weight`，過程見下圖。

<img src="images/ch08/cpu-weight-conversion.svg" alt="requests.cpu換算成cpu.weight的過程：寫在Pod YAML的requests.cpu，① kubelet乘以1024再除以1000，得到shares（cgroup v1的約定：1 CPU = 1024）；② runc做非線性換算，得到cgroup v2的cpu.weight（範圍1～10000）。例子：沒寫 → 最小值2 → 1，最低，幾乎搶不到CPU；250m → 256 → 35；500m → 512 → 59，比250m多，但不到2倍；1 → 1024 → 100，等於default，和系統service一樣" width="100%">

換算的目標是讓**`requests.cpu: 1`剛好等於`cpu.weight`的default 100**，和Node上不歸Kubernetes管的process（例如systemd的service）一樣重。換算不是線性的，所以`250m`和`500m`大約是35：59，不是剛好1：2。

> [!NOTE]
> runc 1.3.2、crun 1.23以後，換算的非線性公式如下：
>
> $$
> \text{cpu.weight} = \left\lceil 10^{\frac{L^2}{612} + \frac{125L}{612} - \frac{7}{34}} \right\rceil, \quad L = \log_2(\text{shares})
> $$

#### ✏️ 沒寫requests或limits時

- **只寫`limits`**：`requests`自動補成和`limits`一樣。
- **兩個都不寫**：CPU的權重是***最低值***，CPU一緊張，這個container最先被擠掉。

#### 🚫 requests > limits：不允許

`limits`不能小於`requests`，例如`requests.cpu`是500m、`limits.cpu`是250m，API Server會***直接拒絕這個Pod***。

#### 📈 requests < limits：overcommit

`requests`可以比`limits`小，例如上面的`web`，`requests.cpu`是250m、`limits.cpu`是500m。scheduler只用`requests`計算，所以一台4個CPU的Node，可以放下16個這樣的container，即使它們的`limits`加起來是8個CPU。這叫**overcommit**：平常大家用不滿，Node的使用率比較高。

代價是大家***同時用到接近`limits`***時，Node的資源就不夠：

- **CPU**：互相搶，有starvation，大家都變慢。
- **mem**：Node的mem被用完，kubelet開始evict Pod，或kernel直接OOM kill。`requests`和`limits`差得越多，越容易被選中。

> [!NOTE]
> **實務上怎麼設**
>
> - **mem**：`requests`和`limits`設成**一樣**，避免Node的mem被超賣，最後被OOM kill或evict。
> - **CPU**：一定要設`requests`。`limits`可以不設，或設大一點：CPU超過只會變慢、不會被殺掉，不設limit反而能用到Node閒置的CPU。

> [!TIP]
> 💡 **一句話總結**
>
> ***`requests`給scheduler看，`limits`給cgroup用***。CPU是可壓縮資源，超過只會變慢；mem是不可壓縮資源，超過就OOM kill。

## QoS和eviction

*Node的資源不夠時，Kubernetes先犧牲誰？*

`requests`和`limits`怎麼設，決定了Pod的**QoS（Quality of Service）等級**。QoS的***主要用途是eviction***：Node的資源緊張、kubelet要回收資源時，依這個等級決定先犧牲哪些Pod，見[Node資源不夠時](#-4-node資源不夠時eviction和oom)。等級由Kubernetes自動算出來，寫在Pod的`status.qosClass`，不是在`spec`裡自己填的。

<img src="images/ch08/qos-classes.svg" alt="三種QoS等級，Node資源不夠時evict、OOM kill的順序由後到先是Guaranteed、Burstable、BestEffort。Guaranteed：每個container的CPU和mem requests = limits，oom_score_adj是-997，保證拿得到，最後才被動到。Burstable：不是Guaranteed，但至少設了一個requests或limits，requests比limits小，可以burst，oom_score_adj是2～999，大多數Pod都在這一級。BestEffort：所有container都沒設requests和limits，requests當成0、沒有上限，oom_score_adj是1000，沒有任何保證，最先被犧牲" width="100%">

三種QoS各適合什麼app：

<img src="images/ch08/qos-use-cases.svg" alt="三種QoS適合的app。Guaranteed（穩定第一：掛掉代價很大）：DB例如CockroachDB、PostgreSQL，etcd、Kafka，對latency敏感的API例如付款；寫法是requests和limits相同，例如cpu: 2、memory: 8Gi。Burstable（平常用一點，偶爾衝高）：web server、一般的API、啟動時CPU用很多的Java app；寫法例如requests cpu: 250m、memory: 512Mi，limits只寫memory: 512Mi。BestEffort（可以重跑、不急：隨時能被犧牲）：batch job例如每日報表、清log，dev／test環境的Pod，臨時debug用的Pod；沒有resources，production少見，因為LimitRange會補上default" width="100%">

### 🛡️ 1. Guaranteed

**條件**：Pod裡***每一個container***（包括init container）的CPU和mem，都設了`requests`和`limits`，而且**兩者相等**。

```yaml
apiVersion: v1
kind: Pod
metadata:
  name: qos-guaranteed
spec:
  containers:
  - name: nginx
    image: nginx
    resources:
      limits:
        memory: "200Mi"
        cpu: "700m"
      requests:
        memory: "200Mi"
        cpu: "700m"
```

建立後確認它的QoS等級：

```bash
kubectl get pod qos-guaranteed -o jsonpath='{.status.qosClass}'
# → Guaranteed
```

- **CPU和mem都要符合**：只有mem相等、CPU沒設，就不算Guaranteed。
- **最後才被evict**：Node的mem不夠時，kubelet***最後才會動Guaranteed的Pod***。
- **可以獨佔CPU**：kubelet開了static CPU manager policy、而且`requests.cpu`是整數（例如`2`）時，這個container會被綁在固定的CPU核心上（kubelet寫進cgroup的[`cpuset.cpus`](#-對應到cgroup的檔案)），不和別人共用，適合延遲敏感的應用。
- **只寫`limits`也算**：`requests`會自動補成和`limits`一樣，所以下面這樣寫也是Guaranteed：

  ```yaml
  resources:
    limits:          # 沒寫requests，自動補成一樣的值
      memory: "200Mi"
      cpu: "700m"
  ```

### 🎈 2. Burstable

**條件**：不符合Guaranteed，但***至少有一個container設了`requests`或`limits`***（CPU或mem都算）。

```yaml
apiVersion: v1
kind: Pod
metadata:
  name: qos-burstable
spec:
  containers:
  - name: nginx
    image: nginx
    resources:
      limits:
        memory: "200Mi"
      requests:
        memory: "100Mi"
```

- **可以「burst」**：平常保證有100Mi，Node有空閒時可以用到200Mi，這就是[overcommit](#-4-requests和limits)。
- **大多數Pod都在這一級**：只設`requests`、或`requests`比`limits`小，都屬於Burstable。**最常見的寫法：只寫`requests`**：例如CPU只設`requests: {cpu: "250m"}`、不設`limits`，也是Burstable，這正是[實務上建議](#-4-requests和limits)的CPU設定。

### 🪶 3. BestEffort

**條件**：Pod裡***所有container都沒設`requests`和`limits`***。

```yaml
apiVersion: v1
kind: Pod
metadata:
  name: qos-besteffort
spec:
  containers:
  - name: nginx
    image: nginx
```

- **沒有任何保證**：scheduler當它的`requests`是0，放到哪台Node都行；CPU的權重是最低值。
- **最先被犧牲**：Node的資源一緊張，***BestEffort的Pod最先被evict***。

### 🚨 4. Node資源不夠時：eviction和OOM

Node的mem或disk快用完時，有三道防線：① kubelet主動evict Pod，順序大致照QoS；② mem真的用完、kubelet來不及反應時，kernel的OOM killer直接殺process（只有mem）；③ Node[暫時不接新的Pod](#③-node有pressure時新的pod排不上來)。

#### ① kubelet主動evict Pod

Node的available mem低於一定值（例如`memory.available<100Mi`）時，kubelet挑Pod刪掉。挑選的順序是：

- **先看用量有沒有超過`requests`**：
- **再看[Priority](#priority和preemption)**：優先度低的先；
- **最後看超過`requests`多少**：超過越多越先。

<img src="images/ch08/evict-order.svg" alt="kubelet挑Pod evict的順序，以Node上5個Pod的mem為例。Pod A（BestEffort）requests 0、用量400Mi、超過400Mi、priority 0；Pod B（Burstable）requests 256Mi、用量512Mi、超過256Mi、priority 0；Pod C（Burstable）requests 256Mi、用量400Mi、超過144Mi、priority 1000；Pod D（Burstable）requests 512Mi、用量300Mi、沒超過、priority 0；Pod E（Guaranteed）requests 1Gi、用量800Mi、沒超過、priority 1000。① 先看用量有沒有超過requests，超過的先被evict：A、B、C一組，D、E一組。② 同一組裡priority低的先被evict：A、B在C前面，D在E前面。③ 超過requests越多越先被evict：A在B前面。結果是A、B、C、D、E，大致是BestEffort → Burstable → Guaranteed" width="100%">

結果就是***BestEffort最先、Burstable其次、Guaranteed最後***。

#### ② kernel的OOM killer

kubelet來不及反應、mem已經真的用完時，kernel直接殺process。kubelet事先依QoS替每個container設好`oom_score_adj`，數字越大越先被殺：

| QoS                  | `oom_score_adj`                               | 被OOM kill的順序 |
| -------------------- | ----------------------------------------------- | ---------------- |
| **BestEffort** | `1000`                                        | 最先             |
| **Burstable**  | 介於`2`到`999`，`requests.memory`越小越大 | 其次             |
| **Guaranteed** | `-997`                                        | 最後             |

#### 🔍 實際看看

把上面三個Pod都建起來，一次列出它們的QoS等級，再看container裡PID 1的`oom_score_adj`：

```bash
kubectl get pod -o custom-columns=NAME:.metadata.name,QOS:.status.qosClass
kubectl exec qos-guaranteed -- cat /proc/1/oom_score_adj
kubectl exec qos-burstable -- cat /proc/1/oom_score_adj
kubectl exec qos-besteffort -- cat /proc/1/oom_score_adj
```

```
NAME             QOS
qos-guaranteed   Guaranteed
qos-burstable    Burstable
qos-besteffort   BestEffort

-997
988
1000
```

- **Burstable的988怎麼來的**：1000 − 1000 × `requests.memory` ÷ Node的mem。這台Node有大約7.65Gi，`qos-burstable`的`requests.memory`是100Mi，算出來大約是988。`requests.memory`越大，數字越小，越晚被OOM kill。

#### ③ Node有pressure時：新的Pod排不上來

除了evict已經在跑的Pod，kubelet還會讓這台Node***暫時不接新的Pod***：

1. kubelet發現mem或disk快不夠，把Node的condition設成`MemoryPressure`或`DiskPressure`。
2. control plane依這個condition替Node加上**taint**（Node上的標記，意思是「沒有對應**toleration**的Pod不要排過來」）：`node.kubernetes.io/memory-pressure:NoSchedule`或`node.kubernetes.io/disk-pressure:NoSchedule`。
3. scheduler看到taint，Pod沒有對應的toleration就不排到這台Node。

兩種pressure擋下的Pod不一樣：

| Node的condition          | 被擋下的新Pod                                                                                     |
| ------------------------ | ------------------------------------------------------------------------------------------------- |
| **DiskPressure**   | 所有新Pod，除了有toleration的                                                                     |
| **MemoryPressure** | **只有BestEffort的Pod**。Guaranteed和Burstable的Pod會被自動加上這個toleration，還是排得上去 |

**DaemonSet的Pod不受影響**：DaemonSet controller會自動替它的Pod加上`memory-pressure`、`disk-pressure`、`pid-pressure`等toleration，所以每台Node上的agent照樣排得上去。

> [!NOTE]
> **DaemonSet的Pod要設好`requests.memory`**
>
> DaemonSet的Pod被evict之後，DaemonSet controller會馬上***在同一台Node上重建***它，等於白回收了，所以要讓它不容易被evict。**DaemonSet跑的多半是Node本身需要的agent，例如CNI、log收集、監控。少了它們，這台Node可能連網路都不通**。依照[kubelet挑Pod的順序](#①-kubelet主動evict-pod)，有效的做法是：
>
> - **`requests.memory`設成接近實際用量**：最好等於`limits.memory`，用量就不會超過`requests`；
> - **設高的PriorityClass**：Node上不可少的agent（例如CNI、log agent）用`system-node-critical`。
>
> 不一定要設成Guaranteed：Guaranteed還要求CPU的`requests`等於`limits`，CPU有limit就會被throttle，agent可能因此變慢。CPU和eviction無關，**不用為了eviction限制CPU**。

> [!TIP]
> 💡 **一句話總結**
>
> ***QoS等級由`requests`和`limits`自動決定***：兩者相等是Guaranteed，有設一部分是Burstable，都沒設是BestEffort。Node資源不夠時，BestEffort最先被犧牲，Guaranteed最後。

## Scheduler怎麼選Node

### 🧭 1. Scheduler是什麼

**default scheduler**（`kube-scheduler`）只做一件事：***替每一個還沒有Node的Pod選一台Node***。

<img src="images/ch08/scheduler-matching.svg" alt="scheduler替Pod配Node。左邊是還沒有Node的Pod：web-1、api-2、db-0，各用一種顏色。三條線匯進中間的default scheduler（配對：Pod → Node），再分出去到cluster裡的Node：api-2配到node-a，web-1配到node-b，db-0配到node-c。結果寫進每個Pod的spec.nodeName（binding）" width="70%">

- **哪些Pod要排**：Pod的`spec.nodeName`是空的，而且`spec.schedulerName`沒寫，或者填了`default-scheduler`。
- **什麼是binding**：scheduler把Pod的`spec.nodeName`填上選好的Node，就算**調度成功**。***注意：真正啟動container的是那台Node上的kubelet。***
- **哪些Pod不需要scheduler**：自己寫了`spec.nodeName`的Pod（見[Ch-4](chap-4-container-orchestration-pod.md#-2-排程nodeselector和nodenamepod-level)），以及kubelet從Node上的檔案直接啟動的**static Pod**。

一個Pod從建立到container啟動，會經過下面這些判斷：

<img src="images/ch08/who-schedules.svg" alt="一個Pod怎麼走到Node上。新的Pod還沒有Node，先判斷spec.nodeName是不是空的：不是空的（① 自己寫了spec.nodeName）就直接到API server，不經過default scheduler；是空的再判斷schedulerName是不是空的或default：不是（② 填了別的名字）就交給其他scheduler；是的話由default scheduler選一台Node，binding寫入spec.nodeName＝node-a，調度成功，寫回API server（背後是etcd）。node-a上的kubelet watch到之後，透過CRI啟動container；真正啟動container的是kubelet。③ static Pod是Node上的yaml檔，kubelet直接啟動，不經過API server和default scheduler。實線是經過default scheduler的路徑，虛線是不經過default scheduler的Pod" width="100%">

### 🔀 2. Scheduler原理：Informer Path和Scheduling Path

#### 🎛️ Scheduler是特殊的controller

**scheduler可以看成一種特殊的controller**：用[Informer](chap-5-container-orchestration-controller.md#-5-控制循環實際怎麼跑) watch Pod和Node，在自己的cache裡存一份，***只在有變化時才做事***。和一般controller不同的是，它只做binding，並不會create/delete object。

**scheduler核心的問題是「SELECT 」**：scheduler要同時考慮資源夠不夠、[taint](#③-node有pressure時新的pod排不上來)、affinity、分散到不同zone等條件，**比較很多台Node才選得出一台**。

> [!TIP]
> 💡 **一句話總結**
>
> ***scheduler是一個專門做「Pod配Node」的controller***：watch還沒有Node的Pod，選一台Node寫進`spec.nodeName`，剩下的交給kubelet。

#### 🛤️ Informer Path和Scheduling Path

scheduler裡有***兩個各自獨立的控制循環***：**Informer Path**負責收資料，**Scheduling Path**負責選Node。兩者***不直接呼叫對方***，*只透過**scheduling queue**和**Scheduler Cache**交接*：

<img src="images/ch08/scheduler-paths.svg" alt="scheduler的兩條path。Informer Path：Informer watch API server（背後是etcd），Enqueue把還沒有Node的Pod放進scheduling queue（activeQ、backoffQ、unschedulable），Update cache把Node和已排好的Pod更新到Scheduler Cache。Scheduling Path分成兩段：Scheduling cycle一次排一個Pod，從queue Pop一個Pod，用cache裡的Node資訊做Filter、Score，再assume，先把結果記進cache；Binding cycle做Bind（async），在背景把nodeName寫回API server，同時排下一個Pod" width="100%">

- **Informer Path**：**負責「看」**，watch API server，把變化放進兩個地方：
  - **Enqueue**：還沒有Node的Pod，放進scheduling queue<span class="analogy">比喻：還單身的Pod，排隊等配對</span>；
  - **Update cache**：Node和已經排好的Pod，更新到Scheduler Cache<span class="analogy">比喻：記下哪些Pod已結婚、嫁到哪台Node，以及每台Node還能再配幾個</span>。
- **Scheduling Path**：**負責「決策」**，從queue一次Pop一個Pod，用cache裡的Node資訊做Filter(初選，進入比賽)、Score（決賽，選出winner），選好Node。
  - **Filter**：***選出所有放得下這個Pod的Node***。<span class="analogy">比喻：像餐廳帶位，先排除坐不下的桌子</span>；
  - **Score**：替filter出的Nodes算score，***選出score最高的一台node***。<span class="analogy">比喻：再從坐得下的桌子裡挑最好的，例如靠窗</span>；
  - **assume**：***先在cache裡記下選好的node***。Assume是**基于“乐观”假设的API对象更新方式**，有助於scheduler的**無鎖化設計**。<span class="analogy">比喻：先在訂位表上把這張桌子劃掉，下一組客人就不會被帶到這裡</span>；
  - **Bind（相對於主迴圈async）**：***在另一個goroutine裡把`nodeName`寫回API server***，主迴圈不等它，直接進入下一個loop，排下一個Pod。 <span class="analogy">比喻：請服務生去擺餐具，帶位的人不等，直接招呼下一組客人</span>。

> [!NOTE]
> 👥 **並行處理**
>
> 排一個Pod時，scheduler會用多個goroutine（default 16個，由`parallelism`設定）並行地對Node跑Filter，找出可以放這個Pod的Node。*大cluster裡不一定會檢查所有Node*：找到夠多可以用的Node（由`percentageOfNodesToScore`決定，至少100個）就停下來，接著進入Score<span class="analogy">比喻：16個服務生分頭找空桌，找到夠多就停，再挑最好的</span>。

#### 🗃️ scheduling queue裡的三個queue

| Queue                   | 放什麼                                                                                                               | 什麼時候離開                                      |
| ----------------------- | -------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------- |
| **activeQ**       | **馬上可以排的Pod**，依priority排序                                                                            | scheduler每次從這裡Pop一個Pod                     |
| **backoffQ**      | **等一段時間就可以retry的Pod**：不是Node不夠，而是過程中出錯，例如呼叫API server失敗、Bind失敗、plugin內部錯誤 | backoff時間到（1秒起加倍，最多10秒），回到activeQ |
| **unschedulable** | **要等cluster變化才值得retry的Pod**：Filter之後沒有任何Node放得下，preemption也救不了                          | cluster有相關變化時移出；最多待5分鐘              |

**三個queue**解決同一個問題：***不讓排失敗的Pod馬上重試，浪費scheduler的時間***。

### 🗂️ 3. Scheduler的「cache狀態管理」和「樂觀assume」

#### ⚡ Scheduler為什麼快

scheduler的效能設計有三個，目標都一樣：***讓Scheduling Path保持non-blocking***。

| 設計                 | 解決什麼                                  | 怎麼做                                                                                              |
| -------------------- | ----------------------------------------- | --------------------------------------------------------------------------------------------------- |
| **cache化**    | 不用每次都向API server要資料              | Informer把Node和Pod存進Scheduler Cache，Filter和Score讀cache                                        |
| **樂觀assume** | 不用等Bind寫回API server，就能排下一個Pod | 選好Node先記進cache，Bind在另一個goroutine做（見[樂觀assume和async Bind](#-樂觀assume和async-bind)） |
| **無鎖化**     | 並行計算Filter、Score時，不用等lock       | 每個scheduling cycle開始時，把cache更新到snapshot，goroutine只讀不寫，也不共用會互相搶的資源        |

無鎖化的原則是***盡量避免設置全局競爭資源***，*就是多個goroutine會同時搶著用的共享資料*。*無鎖化不是完全沒有lock*：存取scheduling queue和Scheduler Cache時還是要加lock，只是這些動作很短，而且不在Filter、Score的計算路徑上。Scheduling Path只有三個地方加lock：

- **Pop Pod from queue**：從scheduling queue Pop一個Pod，這一輪scheduling cycle就是替它找Node；
- **Update snapshot**：每個scheduling cycle開始時，把Scheduler Cache最新的狀態更新到snapshot；
- **Assume back to cache**：assume時寫回Scheduler Cache。

> [!NOTE]
> 📸 **snapshot**
>
> **snapshot是Scheduler Cache的一份副本**，整個scheduler只有一份。每個scheduling cycle開始時，*在上一輪的snapshot上，只更新有變化的Node*。Filter、Score讀的都是這份snapshot，計算過程完全不用lock，所以能用多個goroutine並行地檢查很多台Node。

樂觀assume帶來一個問題：scheduler選好Node就先**assume**，不等API server確認，那Scheduler Cache怎麼分得出哪些是假設、哪些已經確認？核心規則是：***assumed只是暫時的，收到API server的真實事件，就以事件為準***。

#### 🗄️ Cache裡記了什麼

- **`nodes`**：每台Node一份NodeInfo，記著已用資源和Pod清單。Filter和Score讀的就是它的snapshot；
- **`podStates`**：用Pod key查到Pod object；
- **`assumedPods`**：一個set，***只放assumed的Pod key***。Pod在這裡面，就代表「這是scheduler自己的假設，API server還沒確認」。

<img src="images/ch08/scheduler-cache-data.svg" alt="Scheduler Cache只在scheduler的mem裡，有三份資料。nodes：每台Node一張NodeInfo，node-a上有web-1、db-0和虛線的log-4（assumed），node-b上有api-2和虛線的web-3（assumed），assumed Pod的資源已經扣掉；Filter、Score讀的是這份資料的snapshot。podStates：Pod key對應Pod object，log-4和web-3那兩列是虛線。assumedPods：一個set，只放log-4和web-3，代表API server還沒確認。虛線把三處的assumed Pod連起來" width="100%">

圖裡的`log-4`和`web-3`剛被assume：資源已經分別算進node-a和node-b，`podStates`有它們的Pod object，key也在`assumedPods`裡。其他3個Pod已經確認，不在`assumedPods`裡。

#### 🔄 Pod在cache裡的狀態

<img src="images/ch08/scheduler-cache-states.svg" alt="Pod在Scheduler Cache裡的狀態。Initial（cache裡還沒有）經過① AssumePod（選好Node）變成虛線的Assumed（scheduler的假設）；Assumed經過② AddPod（Informer收到Add事件，nodeName不同時改記到實際的Node）變成Added（API server確認了）；Assumed經過③ ForgetPod（Bind失敗）變成Removed；Added經過④ RemovePod（Delete事件）變成Removed，資源還給Node" width="100%">

| 事件                             | cache的動作                                                                                                                                                                        |
| -------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **① 選好Node**            | **<span style="color: #c47400">AssumePod</span>**：把Pod加進那台Node的NodeInfo（資源馬上扣掉），放進`assumedPods`                                                          |
| **② Informer收到Add事件** | **<span style="color: #1f9d76">AddPod</span>**：確認假設，移出`assumedPods`。`nodeName`和假設的不同時（例如另一個scheduler搶先綁了），以API server為準，改記到實際的Node |
| **③ Bind失敗**            | **<span style="color: #b8336f">ForgetPod</span>**：從NodeInfo拿掉、移出`assumedPods`，Pod回到queue重排                                                                     |
| **④ Pod被刪除**           | **<span style="color: #2f6fb8">RemovePod</span>**：從cache移除，資源還給Node                                                                                                 |

只有Assumed是假設。它***不會過期***，只會被② 確認，或被③ 撤銷。

#### ⏩ 樂觀assume和async Bind

選好Node之後，scheduler已經先**assume**：在自己的cache裡把這個Pod算進那台Node的資源。接下來，Bind要把`nodeName`寫回API server，**是整個流程裡最慢的一步**。所以***Bind相對於scheduler主迴圈是async，本身是sync等待***：*scheduler替每個Pod開一個goroutine，依序跑WaitOnPermit → PreBind → Bind → PostBind*，Bind在goroutine裡一直等到API server回應。主迴圈***不等這個goroutine***，直接從activeQ Pop下一個Pod。

<img src="images/ch08/binding-goroutine-wait.svg" alt="主迴圈和binding goroutine。左邊scheduling cycle：主迴圈從activeQ Pop一個Pod，跑Filter、Score、assume，再回到Pop，不等Bind回應，一直轉；裡面紫、玫紅、黃3個圈表示轉了3圈。右邊binding cycle：每圈assume完就開一個goroutine，web-1、api-2、db-0各自對API server發POST binding，sync等回應。web-1和db-0成功，等Informer確認；api-2收到409 Conflict失敗，ForgetPod後回backoffQ" width="85%">

換個角度，***按時間順序***看同一件事：主迴圈一格接一格排下去，每個binding goroutine在下面各自等API server回應。

<img src="images/ch08/binding-goroutine-timeline.svg" alt="同一件事用時間軸看。上排主迴圈，每格是一個scheduling cycle：web-1、api-2、db-0、log-4一格接一格跑Filter、Score、assume，中間沒有空檔，主迴圈不等goroutine。下面每排是一個binding goroutine，跑一個binding cycle：每個Pod assume完就分出一個goroutine，先Bind，再等API server回應，幾個goroutine的等待時間互相重疊。web-1成功，等Informer確認；api-2失敗（409），ForgetPod後回backoffQ；db-0成功" width="100%">

goroutine的第一步**WaitOnPermit**是Bind之前的一道閘門，等[Scheduling framework](#scheduling-framework)圖裡的**Permit** plugin放行。一般Pod直接通過；有些plugin會讓Pod先在這裡等，例如一個訓練任務要4個Pod同時跑，就***等4個都排好才一起放行***，湊不齊就timeout、撤銷。

Bind的結果有兩種：

- **① Bind失敗**：***binding cycle負責收拾***，*撤銷預留（**Unreserve**）、把assume從cache拿掉（**ForgetPod**），再把Pod放回queue（**backoffQ**）*。它不會重試Bind，Pod之後從scheduling cycle重新排，可能選到別的Node。
- **② Bind成功**：***binding cycle負責收尾***，*跑完PostBind就結束*。Informer收到這個Pod已經有`nodeName`的事件，cache裡的assume就被確認，變成正式的記錄。

#### 🏷️ 為什麼要標記assumed Pod

Scheduler Cache用`assumedPods`把assumed的Pod標記出來。

| 好處                                     | 為什麼                                                                               |
| ---------------------------------------- | ------------------------------------------------------------------------------------ |
| **可以放心先扣資源**               | assume可以被rollback，assumed Pod可以馬上算進NodeInfo，下一個Pod就不會拿到同一份資源 |
| **分清「assumed」和「confirmed」** | Add事件來的時候，用assume標記決定是否是API server新增的Pod                           |
| **失敗時精準rollback**             | 只有assumed的Pod能被forget，已確認的Pod不會被誤刪                                    |

### 🧩 4. 多個scheduler：什麼時候不用default

上面講的都是default scheduler（`kube-scheduler`）的implementation。下面看什麼時候需要換成其他scheduler。

***大部分情況用default scheduler就夠了***。真的需要時，在Pod寫`spec.schedulerName: <名字>`，default scheduler就會跳過它，交給那個scheduler排。

#### 🤔 什麼時候才需要其他scheduler

| 情況                                                         | 為什麼default不夠                                                                                           | 常見的選擇                                              |
| ------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------- | ------------------------------------------------------- |
| **AI訓練、MPI這類一組Pod要一起跑**                     | default一次排一個Pod，可能只排上一半，另一半排不上，已經排上的那一半就白白占著資源（gang scheduling的問題） | Volcano、KAI Scheduler、scheduler-plugins的coscheduling |
| **很多團隊共用一個GPU或batch cluster，要分quota、排隊** | default沒有「團隊quota」和「job排隊」的概念                                                                  | Kueue（搭配default scheduler）、YuniKorn、Volcano       |
| **線上服務和batch混合部署，要依實際負載排**            | default只看`requests`，不看實際用量                                                                       | Koordinator、scheduler-plugins的Trimaran                |

#### 🪜 建議的順序

1. 先用default scheduler，再加上affinity、taint、spread這些設定；
2. 需要quota或排隊時，加**Kueue**，scheduler還是用default；
3. 真的需要gang scheduling或GPU的特殊排法，才換成Volcano或KAI這類scheduler。

*換scheduler的代價不小*：要多維護一個元件，兩個scheduler同時運作時也可能互搶資源。所以沒有明確的需求，就不要換。

## Scheduling framework

### 🪝 1. Extension point：每一步都能掛plugin

**和[CRI、CNI、CSI](chap-3-kubernetes-architecture-operations.md#-1-kubelet與各個interface)一樣，scheduler也有可拓展的extension interface**，就是**Scheduling Framework**：***scheduler的每一步，從Enqueue、Filter、Score到Bind，都是可以掛plugin的extension point***。差別在plugin怎麼接上去：

- **CRI、CNI、CSI**：***呼叫另一個獨立的程式***，透過gRPC或執行檔。*不一定使用Go語言*。
- **scheduler的plugin**：***和scheduler compile成同一個執行檔***，所以不走網路、速度快，但新增plugin要重新build scheduler。*需要使用Go語言*。

下面是schedule一個Pod的完整流程。每個箭形都是一個extension point（scheduler內建的一些功能本身也都是plugin）：

<img src="images/ch08/scheduling-framework.svg" alt="Scheduling Framework的extension point，每個都是可以插plugin的箭形。scheduling queue（排隊）：PreEnqueue決定Pod能不能進activeQ，QueueSort決定誰先排，內建例子PrioritySort。Scheduling cycle（一次一個Pod，依序跑）：過濾階段PreFilter先算好、先檢查，Filter刪掉放不下的Node，虛線的PostFilter只在沒有Node放得下時才跑（preemption），內建例子NodeResourcesFit、TaintToleration；打分階段PreScore先算好打分要用的資料，Score替每台Node打分，NormalizeScore把分數縮放到0～100，內建例子ImageLocality；保留階段Reserve預留資源（assume），Permit放行、拒絕或等待（拒絕就回queue），內建例子VolumeBinding。Binding cycle（相對於主迴圈async）：PreBind是Bind前的準備，Bind把nodeName寫回API server，PostBind是成功後的清理，內建例子DefaultBinder。plugin怎麼插進去：用app.WithPlugin(myplugin.Name, myplugin.New)，和scheduler compile成同一個執行檔。最下面橫跨Scheduling cycle和Binding cycle的是CycleState：這個Pod的暫存區，排完就清掉，PreFilter、PreScore寫進去，Filter、Score讀出來" width="100%">

### 🔌 2. 怎麼加plugin

1. **寫plugin**：用Go寫一個struct，implement要掛的extension point的interface，例如Filter、Score、Reserve，***可以同時掛好幾個***。
2. **和scheduler一起compile**：用`app.WithPlugin`註冊這個plugin，build出一個新的scheduler執行檔。
3. **在config裡開啟plugin**：在`KubeSchedulerConfiguration`裡，把plugin的名字寫在對應的extension point下面。**Score plugin還可以加上`weight`，決定它的score在總分裡占多重；**
4. **啟動時指定config**：用`--config`告訴scheduler這個檔案在哪裡，例如`my-scheduler --config=/etc/kubernetes/scheduler-config.yaml`。

<img src="images/ch08/add-plugin.svg" alt="加plugin的四步。① 寫plugin：一個Go struct MyPlugin，implement Filter和Score，也就是要掛的extension point。② 和scheduler一起compile：kube-scheduler和MyPlugin用app.WithPlugin註冊，go build成一個my-scheduler執行檔，裡面有內建plugin和MyPlugin。③ 在config裡打開：KubeSchedulerConfiguration的profiles、plugins、filter、enabled下面寫name: MyPlugin。④ 啟動時指定config：my-scheduler --config=/etc/kubernetes/scheduler-config.yaml，讀③的檔案" width="100%">

不想自己compile的話，可以直接用[scheduler-plugins](https://github.com/kubernetes-sigs/scheduler-plugins)社群已經build好的image。

### 🧰 3. default的plugin：Filter和Score

#### 🧪 Filter：哪些Node放得下

default scheduler內建的Filter plugin，可以分成四組：

1. <span class="doc-tag doc-tag-official">Basic filters</span>：最基本的條件，例如資源夠不夠、`nodeSelector`對不對。*kubelet在Pod啟動前也會再檢查一次*；
2. <span class="doc-tag doc-tag-cloud">Volume filters</span>：和volume相關的Filter plugin，例如PV能不能在這台Node上掛載；
3. <span class="doc-tag doc-tag-linux">Node filters</span>：和Node本身狀態相關的Filter plugin，例如taint、有沒有被cordon；
4. <span class="doc-tag doc-tag-self">Pod filters</span>：和Node上其他Pod相關的Filter plugin，例如Pod affinity、Pod分散。

| 組                                                                                                                         | Filter plugin      | 檢查什麼                                            |
| -------------------------------------------------------------------------------------------------------------------------- | ------------------ | --------------------------------------------------- |
| <span class="doc-tag doc-tag-official doc-group">Basic filters</span><span class="doc-group-note">kubelet也會再檢查</span> | NodeResourcesFit   | CPU、mem、extended resource夠不夠，只看`requests` |
|                                                                                                                            | NodeName           | `spec.nodeName`對不對                             |
|                                                                                                                            | NodePorts          | host port有沒有被占用                               |
|                                                                                                                            | NodeAffinity       | `nodeSelector`、`nodeAffinity`對不對            |
| <span class="doc-tag doc-tag-cloud doc-group">Volume filters</span>                                                        | VolumeRestrictions | 同一顆disk能不能同時被多個Pod掛載                   |
|                                                                                                                            | NodeVolumeLimits   | Node上CSI volume數量有沒有到上限                    |
|                                                                                                                            | VolumeZone         | volume和Node在不在同一個zone                        |
|                                                                                                                            | VolumeBinding      | PV的`nodeAffinity`對不對；找不找得到能用的PV      |
| <span class="doc-tag doc-tag-linux doc-group">Node filters</span>                                                          | TaintToleration    | taint和toleration對不對                             |
|                                                                                                                            | NodeUnschedulable  | Node有沒有被`kubectl cordon`                      |
| <span class="doc-tag doc-tag-self doc-group">Pod filters</span>                                                            | InterPodAffinity   | Pod affinity、anti-affinity                         |
|                                                                                                                            | PodTopologySpread  | 數量差距有沒有超過`maxSkew`                       |

- **怎麼跑**：
  - 用多個goroutine並行檢查Node，default是16個，由`parallelism`設定；
  - 每台Node照***固定的順序***跑plugin，***一個plugin不通過就停***，不跑後面的plugin。順序照意義排：排在前面的filter是後面的基礎和前提，前提不成立就不用往下做；
  - 大cluster裡，找到夠多放得下的Node就停，數量由`percentageOfNodesToScore`決定。
- **kubelet會再檢查一次**：Pod要在Node上啟動前，kubelet的admission會再檢查一次資源、`nodeName`、port和`nodeAffinity`。不通過的話，Pod會變成`Failed`，原因例如`OutOfcpu`。

#### 🏅 Score：從放得下的Node裡選最好的

每個Score plugin先算出0～100的score，再乘上各自的weight後加總，總分最高的Node勝出。

default scheduler內建的Score plugin，可以分成三組，每組回答一個問題：

1. <span class="doc-tag doc-tag-managed">Resource scores</span>：資源要分散還是集中？
2. <span class="doc-tag doc-tag-local">Preference scores</span>：Pod「希望」去哪裡？也就是盡量符合`preferred`的規則；
3. <span class="doc-tag doc-tag-light">Image scores</span>：哪台Node啟動比較快？

| 組                                                                     | Score plugin                    | 怎麼給score                                                                      |
| ---------------------------------------------------------------------- | ------------------------------- | -------------------------------------------------------------------------------- |
| <span class="doc-tag doc-tag-managed doc-group">Resource scores</span> | NodeResourcesFit                | 照`scoringStrategy`：`LeastAllocated`剩越多越高，`MostAllocated`用越滿越高 |
|                                                                        | NodeResourcesBalancedAllocation | CPU和mem的使用比例越接近越高                                                     |
| <span class="doc-tag doc-tag-local doc-group">Preference scores</span> | NodeAffinity                    | 符合的`preferred`規則越多越高                                                  |
|                                                                        | TaintToleration                 | `PreferNoSchedule` taint越少越高                                               |
|                                                                        | InterPodAffinity                | 符合的`preferred` Pod affinity越多越高                                         |
|                                                                        | PodTopologySpread               | Pod越少的Node越高（`ScheduleAnyway`）                                          |
| <span class="doc-tag doc-tag-light doc-group">Image scores</span>      | ImageLocality                   | 已經有這個image的Node越高，image越大加分越多                                     |

> [!NOTE]
> 📐 <span class="doc-tag doc-tag-managed">Resource scores</span>**怎麼算**
>
> <span class="doc-name doc-name-managed">NodeResourcesFit</span>（`LeastAllocated`）：選***空閒資源最多***的Node。CPU和mem分別算，再取平均：
>
> $$
> \text{score} = \frac{\text{allocatable} - \text{requested}}{\text{allocatable}} \times 100
> $$
>
> <span class="doc-name doc-name-managed">NodeResourcesBalancedAllocation</span>：選***CPU和mem用得最平均***的Node，避免CPU用光、mem卻還剩一大堆。fraction = requested ÷ allocatable，兩個比例越接近，標準差越小，score越高：
>
> $$
> \text{score} = \left(1 - \text{std}(\text{cpuFraction}, \text{memFraction})\right) \times 100
> $$
>
> *`requested`是Node上已有Pod的requests，加上這個要排的Pod的requests*，也就是「放進來之後」的狀況。`allocatable`是Node扣掉留給system和kubelet之後，真正能分給Pod的資源。

- **Preference scores和Filter同名**：<span class="doc-name doc-name-official">NodeAffinity</span>、<span class="doc-name doc-name-linux">TaintToleration</span>、<span class="doc-name doc-name-self">InterPodAffinity</span>、<span class="doc-name doc-name-self">PodTopologySpread</span>在Filter裡檢查***必須符合***的條件（`required`、`NoSchedule`、`DoNotSchedule`），在Score裡看***盡量符合***的條件。
- **讓Pod集中到少數Node**：把NodeResourcesFit的`scoringStrategy`改成`MostAllocated`，用得越滿score越高，空出來的Node可以關掉省錢。
- **讓Pod分散到不同Node**：靠內建的**PodTopologySpread**。
  - 沒設定時，它也有default的分散規則：按Node和zone分散，用的是`ScheduleAnyway`，***不會擋住Pod，只影響score***；
  - 要強制分散，就在Pod寫`topologySpreadConstraints`。
- **ImageLocality也看image有多普及**：**加分 = image size × 有這個image的Node比例**。只有少數Node有這個image時，加分很少，避免Pod因為image都擠到同一台。例如下表。

| 500MB的image在<span class="in-bullet"></span> | 算進去的size | score                                    |
| -------------- | ------------ | ---------------------------------------- |
| 10台裡1台      | 50MB         | (50 − 23) ÷ (1000 − 23) × 100 ≈ 3   |
| 10台都有       | 500MB        | (500 − 23) ÷ (1000 − 23) × 100 ≈ 49 |

#### ⚙️ 複雜的plugin需要precompute

##### 大部分plugin很快，複雜的先算好

前面說過，scheduler裡cluster和Pod的資訊都已經在[cache和snapshot](#-scheduler為什麼快)裡，所以***大部分***plugin跑起來都很快。但***比較複雜的plugin***，例如InterPodAffinity、PodTopologySpread，判斷一台Node前，要先看整個cluster。以anti-affinity「***不要和`app=web`的Pod放在同一個zone***」為例：

- **要先知道**：哪些zone裡已經有`app=web`的Pod。這得把cluster裡的Pod全部看一遍才知道；
- **每台Node問的都是同一個問題**：如果檢查每台Node時都重看一遍，1000台Node就看1000遍；
- **所以先算一次**：在Filter之前的**PreFilter**，先列出「***已經有`app=web`的zone***」，存進[CycleState](#算好的結果存在哪裡cyclestate)。Filter檢查每台Node時，只要查這台Node的zone在不在清單裡。

##### 算好的結果存在哪裡：CycleState

[framework大圖](#scheduling-framework)最下面的**CycleState**，是***這個Pod的暫存區，排完就清掉***：PreFilter、PreScore寫進去，Filter、Score讀出來。

CycleState裡存的，是PreFilter或PreScore替這個Pod算好的結果，讓後面的Filter、Score不用每台Node重算。每個plugin存自己的東西，key是plugin的名字。

<img src="images/ch08/cyclestate.svg" alt="CycleState是一個map。左邊PreFilter算1次，Write進CycleState；CycleState是web-4這一輪的暫存區，web-4排完就清掉；key是plugin名字，value是plugin自己的struct：PreFilterNodeResourcesFit對應{CPU: 1, mem: 512Mi}，PreFilterNodePorts對應{hostPorts: [8080]}，PreFilterInterPodAffinity對應{有app=web: zone-a, zone-b}，PreFilterPodTopologySpread對應{zone-a: 3, zone-b: 1, zone-c: 0}。右邊Filter從CycleState Read，每台Node讀1次，1000台就讀1000次" width="100%">

假設要排的Pod是`web-4`，label是`app=web`，有兩個container，各要0.5 CPU，還有一條anti-affinity「不要和`app=web`放在同一個zone」：

| plugin                      | PreFilter算好、存進CycleState的東西                                        | Filter每台Node怎麼用                            |
| --------------------------- | -------------------------------------------------------------------------- | ----------------------------------------------- |
| **NodeResourcesFit**  | `web-4`總共要多少資源：CPU `1`、mem `512Mi`（把每個container加起來） | 和這台Node剩下的資源比                          |
| **NodePorts**         | `web-4`要用哪些host port，例如`8080`                                   | 看這台Node的`8080`有沒有被占用                |
| **InterPodAffinity**  | 哪些zone已經有`app=web`的Pod：`{zone-a, zone-b}`                       | 看這台Node的zone在不在清單裡                    |
| **PodTopologySpread** | 每個zone已經有幾個`app=web`：`zone-a: 3`、`zone-b: 1`、`zone-c: 0` | 放進這台Node的zone後，差距有沒有超過`maxSkew` |

- **只跟這個Pod有關**：這些東西***只跟`web-4`有關***，跟要檢查哪台Node無關。所以每台Node算出來都一樣，算一次就好；
- **算1次，讀很多次**：1000台Node的話，Filter會跑1000次，但這些東西只在PreFilter算1次；
- **排完就丟**：`web-4`排完，CycleState就丟掉。下一個Pod的資源、label都不一樣，要重算。

> [!TIP]
> 💡 **一句話總結**
>
> ***CycleState存的是「這個Pod自己的答案」***；[Scheduler Cache](#-scheduler為什麼快)存的是「cluster現在的樣子」。

## Priority和preemption

*Pod排不上任何Node時，重要的Pod怎麼辦？*

正常情況下，Pod排不上任何Node，就會被放進unschedulable，暫時擱置。要等Pod本身被更新，或cluster有相關變化，scheduler才會retry。

但如果很重要的high priority的Pod，沒有匹配的Node，也不希望「擱置」一直等時，就需要preemption：scheduler在某個Node上擠走一些low priority的Pod，空出資源，讓位給high priority的Pod。

![兩種情況。① 一般情況：Pod排不上任何Node，放進unschedulable擱置，等cluster變化才retry。② 很重要的Pod排不上：preemption。high priority Pod挑一個已滿的Node，evict其中一個low priority Pod，空出的資源給high priority Pod](images/ch08/preemption.svg){ width="100%" }

### 🎖️ 1. PriorityClass：替priority取名字、給值

要使用**preemption**，先在cluster裡建一個**PriorityClass**，替priority取一個名字、給一個值：

<!-- hl: 5 6 -->

```yaml
apiVersion: scheduling.k8s.io/v1
kind: PriorityClass
metadata:
  name: high-priority
value: 1000000
globalDefault: false
description: "This priority class should be used for high priority service pods only."
```

這個YAML定義了一個叫`high-priority`的PriorityClass。兩個重點欄位：

- **`value`**：priority是32 bit整數，***值越大，priority越高***。user自訂的值最大是1,000,000,000（10億），比10億大的值保留給system Pod使用，例如`system-cluster-critical`和`system-node-critical`。這樣user的Pod就***搶不走system Pod***。

![priority的範圍，值越大priority越高。0到1,000,000,000（10億）是user自訂的範圍：沒指定PriorityClass（沒有default時）是0，high-priority是1,000,000；1,000,000,000是user的上限，user的Pod搶不走system Pod。比10億大的值保留給system Pod：system-cluster-critical是2,000,000,000，system-node-critical是2,000,001,000](images/ch08/priority-range.svg){ width="70%" }

- **`globalDefault`**：設成`true`的，是**cluster的default PriorityClass**，之後建立的沒指定PriorityClass的Pod都用這個值。一個k8s cluster只能有一個default PriorityClass。設成`false`，就只有指定`high-priority`的Pod拿到1,000,000。沒指定的Pod，用cluster裡default PriorityClass的值；連default都沒有，priority就是0。

![新Pod的priority怎麼決定。建立Pod時，先看有沒有指定PriorityClass：有，就用指定的PriorityClass，例如high-priority是1,000,000。沒有，再看cluster有沒有default PriorityClass（globalDefault: true，整個cluster只能有一個）：有，就用default的值；沒有，priority是0](images/ch08/priority-global-default.svg){ width="100%" }

### 📝 2. Pod怎麼指定priority

Pod要用這個priority，在`spec.priorityClassName`寫上PriorityClass的名字：

<!-- hl: 9 -->

```yaml
apiVersion: v1
kind: Pod
metadata:
  name: nginx
spec:
  containers:
  - name: nginx
    image: nginx
  priorityClassName: high-priority
```

這個Pod送到API Server時，內建的admission controller **`Priority`**會用`high-priority`這個名字查到PriorityClass，把它的`value`寫進Pod的`spec.priority`，也就是***`spec.priority: 1000000`***。內建admission controller是什麼，見[Admission Control：內建的和Dynamic的](chap-6-declarative-api.md#-2-admission-control內建的和dynamic的)。

### 📶 3. Priority的作用：activeQ照priority排序

scheduler每次都從[scheduling queue](#-scheduling-queue裡的三個queue)裡的**activeQ** Pop一個Pod來排。Pod有了priority之後，activeQ就照priority排序：high priority的Pod排在前面，比low priority的Pod先被Pop出來。

![activeQ照priority排序。由左往右是high t2、high t4、low t1、low t3、low t5，最左邊Pop給scheduler；新來的high t6插在high後面、low前面。priority高的在前；priority一樣，先進queue的在前。t1、t2…是進queue的先後，t1最早](images/ch08/activeq-priority-order.svg){ width="100%" }

### ⚔️ 4. Preemption的作用和流程

當high priority的Pod排不上任何Node時，scheduler的preemption就會被觸發。scheduler在cluster裡找一個Node：只要刪掉這個Node上一個或多個low priority Pod，high priority Pod就排得上去。

![Preemption的流程。Filter之後看每台Node的Status：有1台Success，就走Score → Reserve → Bind；Error就不跑preemption，Pod進backoffQ；全部放不下，就跑PostFilter：preemption。先看有沒有Unschedulable的Node：沒有（全是Unresolvable），Pod直接進unschedulable；有，就模擬evict，看找不找得到victim Pod。找不到，Pod進unschedulable，等cluster變化；找得到，挑影響最小的Node（victim Pod少、priority低），evict victim Pod、寫nominatedNodeName，Pod進unschedulable，victim Pod刪掉就移出](images/ch08/preemption-flow.svg){ width="100%" }

圖中PostFilter的preemption分成兩個過程，各有三步：

- [**挑出最好的Node**](#-挑出最好的node)：
  1. 判斷是否做preemption
  2. 在副本上模擬evict
  3. 挑最合適的Node
- [**真正搶佔**](#-真正搶佔)：
  1. 清掉低priority Pod的提名
  2. 刪除victim Pod
  3. 標記搶佔者，preemptor pod

下面詳細說明。

#### 🎯 挑出最好的Node

Preemption先用三步，挑出一台最適合搶佔的Node：

**1. 判斷是否做preemption。*根據排程失敗的原因，判斷preemption是否有幫助*。** Filter plugin回傳失敗時會標明原因：

- <span class="doc-status doc-status-unschedulable">Unschedulable</span>：evict一些Pod後**可能**放得下，例如CPU不夠。
- <span class="doc-status doc-status-unresolvable">UnschedulableAndUnresolvable</span>：evict再多Pod也沒用，例如Pod的`spec.nodeName`指定了node-a，node-b怎麼刪都不會變成node-a。這種Node直接跳過。

> [!NOTE]
> **Filter回傳的Status**
>
> 每個Filter plugin對**每台Node**回傳一種Status，決定要不要觸發preemption、preemption要考慮哪些Node：
>
> | Status                                                                               | 意思                                                          | 和preemption的關係                                                                                                     |
> | ------------------------------------------------------------------------------------ | ------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
> | <span class="doc-status doc-status-success">Success</span>                           | 這台Node放得下                                                | 只要有1台是<span class="doc-status doc-status-success">Success</span>，就***不觸發***preemption，直接進入Score |
> | <span class="doc-status doc-status-unschedulable">Unschedulable</span>               | 放不下，但evict一些Pod後***可能放得下***，例如CPU不夠 | 這台Node是preemption的candidate                                                                                        |
> | <span class="doc-status doc-status-unresolvable">UnschedulableAndUnresolvable</span> | evict再多Pod也沒用，例如`nodeName`不符                      | preemption直接跳過這台Node                                                                                             |
> | <span class="doc-status doc-status-error">Error</span>                               | plugin本身出錯，例如內部錯誤                                  | ***不觸發***preemption；Pod進backoffQ，稍後retry                                                               |

**2. 在副本上模擬。** 對每台candidate Node，複製一份它的資訊，在副本裡拿掉priority比較低的Pod，再跑一次Filter，看放不放得下。真正的cache不會被改到。放得下的話，scheduler就記下這台Node，以及要evict的victim Pod。

**3. 挑影響最小的Node。** 所有Node都模擬完之後，scheduler從記下來的Node裡挑一台，原則是***對整個cluster的影響越小越好***，例如victim Pod越少越好、priority越低越好。

#### 💥 真正搶佔

選定Node之後，scheduler才真正開始搶佔。下面會講到四種Pod，為了說明清楚，先統一叫法：

![四種Pod的叫法。scheduling queue從左邊Pop，priority由左往右從高到低：pod-hi（nominated Pod）、pod-p（preemptor）、pod-lo（nominated Pod），三個都提名node-a。一條虛線標出pod-p的priority：pod-hi和pod-p在≥ pod-p這邊，pod-lo在< pod-p這邊。node-a上跑著pod-v（victim，要被evict），也在< pod-p這邊](images/ch08/preemption-pod-roles.svg){ width="80%" }

| 名字                                           | 角色          | 說明                                                                                                         |
| ---------------------------------------------- | ------------- | ------------------------------------------------------------------------------------------------------------ |
| <span class="doc-pod doc-pod-p">pod-p</span>   | preemptor     | high priority的Pod，正在搶佔                                                                                 |
| <span class="doc-pod doc-pod-lo">pod-lo</span> | nominated Pod | 和pod-p提名同一台Node、還在queue裡等（activeQ、backoffQ、unschedulable都有可能），**priority < pod-p** |
| <span class="doc-pod doc-pod-hi">pod-hi</span> | nominated Pod | 和pod-p提名同一台Node、還在queue裡等，**priority ≥ pod-p**                                            |
| <span class="doc-pod doc-pod-v">pod-v</span>   | victim Pod    | 跑在這台Node上、要被evict的Pod，**priority < pod-p**                                                   |

真正搶佔分三步：

1. **清掉pod-lo的提名**：在這之前，pod-lo已經在這台Node上搶佔過，還在queue裡等資源，它的`nominatedNodeName`也寫著這台Node。pod-lo的priority比pod-p低，scheduler就清掉它的`nominatedNodeName`，然後把pod-lo放回activeQ重新排。
2. **刪除pod-v**：scheduler開一個goroutine，**在背景做async preemption驅逐pod-v**，***不等刪完，就繼續排下一個Pod***。pod-v照一般流程graceful結束。
3. **標記pod-p**：把pod-p的`nominatedNodeName`寫成這台Node，然後放回queue，等資源空出來再排。

#### 🔁 Reschedule Preemptor Pod：兩遍Filter

pod-p搶佔完，還在queue裡等pod-v結束。等pod-p重排時，pod-lo的提名已經清掉了，**node-a上只剩pod-hi的提名要考慮。如果有pod-hi，Filter就對node-a跑兩遍：**

1. **第一遍，假設pod-hi已經在node-a上**：把pod-hi加進node-a再跑Filter，**不搶pod-hi的位子**。**空出來的資源是留給pod-hi的**，pod-p不能拿走。*如果pod-hi和pod-p之間有InterPodAntiAffinity這類互斥的規則，第一遍就會fail，node-a不能給pod-p*。
2. **第二遍，假設pod-hi沒有排在node-a上**：pod-hi不一定真的排到node-a，例如pod-v還沒結束時，別的Node先空出來，pod-hi就排到那邊去了。所以照node-a現在的樣子再跑一次。*如果pod-hi和pod-p之間有PodAffinity這類要排在一起的規則，而且node-a上只有pod-hi能滿足，第一遍會過，第二遍就會fail，因為pod-hi還沒真的排上node-a，不能當真。等pod-hi真的排上，pod-p就排得上了。*

***兩遍都過***，node-a才算放得下。第一遍沒過，或node-a上沒有pod-hi，就不跑第二遍。簡單說，***第一遍prevent「pod-p和pod-hi放一起會出問題」，第二遍prevent「pod-p和pod-hi沒放一起出問題」***。

> [!NOTE]
> **為什麼pod-hi可能排到node-b**
>
> `nominatedNodeName`只是「優先試這台」，不是「只能去這台」。pod-hi重排的過程：
>
> 1. **Pop**：pod-hi從activeQ被Pop出來。
> 2. **先試node-a**：只對node-a跑Filter，過了就直接用node-a。
> 3. **沒過，照正常流程**：pod-hi搶佔的victim Pod還沒結束，node-a放不下，就對所有Node跑Filter，也就是上面流程圖的流程。
> 4. **找到node-b**：這段時間node-b剛好空出資源，Filter結果是<span class="doc-status doc-status-success">Success</span>，pod-hi就排到node-b。scheduler拿掉pod-hi對node-a的提名，`nominatedNodeName`改成node-b，bind完成後清空。
>
> ![pod-hi重排時可能排到node-b。pod-hi從activeQ被Pop出來，先只試node-a：放得下就直接用；node-a上的victim Pod還在結束，放不下，就對所有Node跑Filter，和上面的流程圖一樣。node-b是Success，pod-hi排到node-b，nominatedNodeName從node-a改成node-b](images/ch08/preemptor-reschedule-node-b.svg){ width="80%" }

## GPU和Device Plugin

*Kubernetes不認得GPU，GPU Pod是怎麼被排上去的？*

Kubernetes內建的資源只有`cpu`、`memory`、`ephemeral-storage`幾種。GPU、FPGA、RDMA NIC等其他硬體device，Kubernetes本身不認得：***不知道Node上有幾個，也不知道怎麼把device交給container***。這兩件事分給兩個機制：

- **Extended Resource**：**用「名字＋整數」記數量**，例如`nvidia.com/gpu: 2`。Pod寫在`resources.limits`，表示要幾個；Node的`status.capacity`和`status.allocatable`記著有幾個（Node中的status來自[device plugin](#-2-device-plugin告訴kubernetes-gpu的數量)）。
- **Device Plugin**：**在Node上回報有幾個device**；Pod排上Node之後，kubelet呼叫device plugin的`Allocate`，***device plugin回傳建立container時要加上的device file、driver lib的mount、env var***，container才用得到device。

下面用最常見的NVIDIA GPU舉例。

### 🎮 1. Extended Resource：GPU怎麼寫在Pod上

GPU和CPU、mem一樣[寫在Pod的`resources`裡](#-1-資源寫在pod上)，例如下面這個Pod要兩張Nvidia GPU：

<!-- hl: 8 9 12 -->

```yaml
apiVersion: v1
kind: Pod
metadata:
  name: gpu-demo
spec:
  containers:
  - name: cuda
    image: nvidia/cuda:12.4.1-base-ubuntu22.04
    command: ["nvidia-smi"]
    resources:
      limits:
        nvidia.com/gpu: 2
```

- **`image`、`command`**：用CUDA的image跑`nvidia-smi`，印出這個container看得到的GPU，確認真的拿到兩張。
- **`nvidia.com/gpu: 2`**：要兩張GPU。名字是`domain/name`的格式，不同廠商的資源才不會撞名，例如AMD是`amd.com/gpu`。
- **只寫`limits`**：Extended Resource***只能寫整數，而且不能overcommit***，所以`requests`會自動等於`limits`；兩個都寫的話，必須相等。

### 🔌 2. Device Plugin：告訴Kubernetes GPU的數量

Device Plugin是[kubelet直接呼叫的interface](chap-3-kubernetes-architecture-operations.md#-1-kubelet與各個interface)之一，每種硬體有自己的device plugin，例如NVIDIA GPU、Intel FPGA、SR-IOV NIC。每台Node上跑一個，通常用**DaemonSet部署**。它做三件事：

1. **註冊Device**：啟動後透過unix socket向kubelet註冊，說「我管`nvidia.com/gpu`」。
2. **回報num和health**：用`ListAndWatch`這個gRPC stream，**持續告訴kubelet這台Node的GPU ID列表和健康狀態：** 例如`GPU0`～`GPU3`，以及哪幾張壞了。*kubelet把ID列表留在自己的mem裡，把數量寫進Node的`status.capacity`和`status.allocatable`*，例如`nvidia.com/gpu: 4`，**scheduler才看得到**。
3. **Allocate**：Pod排上這台Node、container啟動前，***kubelet***從自己的ID列表挑好要給哪幾張GPU，再呼叫plugin的`Allocate`。*plugin回傳**container要用GPU需要的東西：device file（例如`/dev/nvidia0`）、driver lib的mount path、env var（例如`NVIDIA_VISIBLE_DEVICES`）***。kubelet把這些參數寫入container creation request，透過[CRI](chap-3-kubernetes-architecture-operations.md#-1-kubelet與各個interface)交給container runtime。container runtime依據request建立container。这样，container里就会出现 GPU device和driver的path，才可以使用GPU。

![device plugin的三步。gpu-node-a上有device plugin（DaemonSet）和kubelet。① 註冊：device plugin告訴kubelet「我管nvidia.com/gpu」。② ListAndWatch：device plugin持續回報GPU0～3和健不健康，kubelet把GPU ID列表留在mem裡，只把數量寫進API server裡Node的status（nvidia.com/gpu: 4），scheduler就看得到4張。③ kubelet挑GPU1，呼叫Allocate(GPU1)，device plugin回傳device file、lib、env var，kubelet建立container時把它們加上，container裡就有GPU1](images/ch08/device-plugin-flow.svg){ width="100%" }

在有kubectl的機器上，可以確認Node有沒有回報GPU：

```bash
kubectl describe node gpu-node-a | grep -A6 Allocatable
```

看得到`nvidia.com/gpu: 4`，就代表device plugin正常；看不到的話，要GPU的Pod會一直`Pending`。

> [!TIP]
> `-A6`的意思是：印出找到`Allocatable`的那一行，再加上它***後面（After）的6行***。

Device Plugin只負責記帳和allocate，Node上還要有另外兩個元件：

| 元件                                                                                                                    | 作用                                               |
| ----------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------- |
| <span class="doc-gpu-num doc-gpu-plugin">1</span><span class="doc-gpu doc-gpu-plugin">Device Plugin</span>              | 向kubelet註冊、回報、allocate GPU                       |
| <span class="doc-gpu-num doc-gpu-driver">2</span><span class="doc-gpu doc-gpu-driver">GPU driver</span>                 | host上的驅動程式，沒有它GPU不能用                  |
| <span class="doc-gpu-num doc-gpu-toolkit">3</span><span class="doc-gpu doc-gpu-toolkit">NVIDIA Container Toolkit</span> | 讓container runtime把GPU和driver的lib帶進container |

![GPU Node上的三個元件。① Device Plugin：和kubelet用gRPC相連，負責註冊、回報、allocate GPU。② GPU driver：host這一層的驅動程式，壓在所有東西底下，沒有它GPU不能用。③ NVIDIA Container Toolkit：裝在container runtime（例如containerd）上，把GPU和lib帶進container。kubelet透過CRI叫container runtime建立container，container裡有/dev/nvidia1和driver lib；/dev/nvidia1對應最下面的GPU1](images/ch08/gpu-node-components.svg){ width="90%" }

***三個缺一不可***。通常用**NVIDIA GPU Operator**一次裝好，它還會裝**GPU Feature Discovery**，替Node加上GPU型號的label，例如`nvidia.com/gpu.product`。

> [!NOTE]
> ✍️ **kubelet回報Node上的device數量**
>
> `status.capacity`和`status.allocatable`都是***kubelet***寫的。kubelet定期把Node的狀態回報給API server，GPU的數量就是從device plugin的`ListAndWatch`來的：
>
> - **`capacity`**：這台Node總共有幾張，例如`4`。
> - **`allocatable`**：能分給Pod的有幾張。壞掉的GPU，device plugin回報成不健康，kubelet就從`allocatable`扣掉，例如變成`3`。

### 🧭 3. Scheduler怎麼排GPU Pod

- **如何匹配GPU數量：NodeResourcesFit只比數量**：拿Pod的`nvidia.com/gpu: 2`，和Node還沒分出去的GPU數量比，***不知道這是GPU，也不知道是哪一型***。見[Filter：哪些Node放得下](#-filter哪些node放得下)。
- **如何挑GPU型號**：靠GPU Feature Discovery加的label，用`nodeSelector`或`nodeAffinity`指定，由NodeAffinity檢查。
- **如何預防一般Pod占用GPU Node**：GPU Node加上taint，例如key是`nvidia.com/gpu`、effect是`NoSchedule`。只有加了toleration的Pod才排得上，由TaintToleration檢查。如果開了`ExtendedResourceToleration` admission plugin的話，要`nvidia.com/gpu`的Pod會自動加上toleration。
- **排不上時的狀態**：Pod停在`Pending`，event會寫`Insufficient nvidia.com/gpu`。

<!-- hl: 2 3 4 5 6 7 -->

```yaml
spec:
  nodeSelector:
    nvidia.com/gpu.product: NVIDIA-H100-80GB-HBM3
  tolerations:
  - key: nvidia.com/gpu
    operator: Exists
    effect: NoSchedule
  containers:
  - name: train
    image: my-train:1.0
    resources:
      limits:
        nvidia.com/gpu: 2
```

### 🍰 4. 一張GPU給多個Pod

default一張GPU只能給一個container，`nvidia.com/gpu`也不能寫0.5。inference這類用不滿一張GPU的工作，可以用下面三種方式共用：

| 方式                                     | 怎麼共用                                        | 隔離                                     |
| ---------------------------------------- | ----------------------------------------------- | ---------------------------------------- |
| **Time-slicing**                   | 多個Pod/process**輪流**用同一張GPU        | 差：沒有mem隔離，一個用光，別人就OOM     |
| **MPS**<br />Multi-Process Service | 多個Pod/process**同時**在同一張GPU上跑    | 中：可以限制每個Pod/process的mem和運算量 |
| **MIG**<br />Multi-Instance GPU    | A100、H100這類GPU在硬體上切成幾個獨立的instance | 好：硬體隔離，各自有mem和運算單元        |

![Time-slicing：輪流用。運算那一排沿著時間是A、B、C、A、B、C，同一時間只有一個Pod在跑；mem那一排A、B、C連在一起，大家共用，沒有界線](images/ch08/gpu-share-timeslicing.svg){ width="80%" }

![MPS：同時跑，軟性上限。運算和mem都被A、B、C同時各用一部分，中間用虛線隔開，虛線是可以設定的上限，不是硬體隔離](images/ch08/gpu-share-mps.svg){ width="80%" }

![MIG：硬體切開。A100切成3g.20gb、2g.10gb、1g.5gb、1g.5gb四塊，各自有運算和mem（20GB、10GB、5GB、5GB），中間是黑色的硬體牆；A、B、C各用一塊，最後一塊空著](images/ch08/gpu-share-mig.svg){ width="80%" }

- **Time-slicing、MPS**：在device plugin的config裡打開，plugin把1張GPU回報成好幾份，例如4份。Pod照樣寫`nvidia.com/gpu: 1`，拿到的是其中一份。
- **MIG**：切好的每一種規格是一種Extended Resource，Pod寫例如`nvidia.com/mig-1g.10gb: 1`。

> [!NOTE]
> **MIG怎麼切A100**
>
> A100的運算單元分成7份（compute slice），mem分成8份。MIG就是從這兩樣各拿幾份，組成一個獨立的GPU instance。規格名稱寫成「幾份運算.多少mem」：
>
> | 規格（A100 40GB） | 運算 | mem  | 一張最多切幾個 |
> | ----------------- | ---- | ---- | -------------- |
> | `1g.5gb`        | 1/7  | 5GB  | 7              |
> | `2g.10gb`       | 2/7  | 10GB | 3              |
> | `3g.20gb`       | 3/7  | 20GB | 2              |
> | `4g.20gb`       | 4/7  | 20GB | 1              |
> | `7g.40gb`       | 整張 | 40GB | 1              |
>
> - **可以混著切**：例如一張切成`3g.20gb`＋`2g.10gb`＋`1g.5gb`＋`1g.5gb`，但要符合NVIDIA規定的擺放位置，不是任意組合都行。
> - **A100 80GB**：mem每份變成10GB，所以規格是`1g.10gb`、`2g.20gb`、`3g.40gb`、`4g.40gb`、`7g.80gb`。H100的切法也類似。

### 🧬 5. 解決Device Plugin的限制：DRA

**Device plugin只知道數量**，比如「這台Node有4張`nvidia.com/gpu`」，**說不出更細緻的需求，** 比如下面幾點是device plugin無法支援的feature：

- **GPU特別的屬性**：device plugin只回報ID，沒有屬性。要「mem至少40GB的GPU」，只能靠Node label繞過去，而且只能挑Node，不能挑哪一張GPU。
- **scheduler只能挑Node，不能挑哪一張GPU**：**哪一張GPU是kubelet在Node上挑的**，scheduler只看數量，沒辦法在排程時就考慮整個cluster的GPU怎麼分最好，例如讓同一個訓練job的GPU都在同一個NVLink上。
- **Sharing GPU**：同一個Pod裡的兩個container要共用同一張GPU，做不到。

> [!NOTE]
> **NVLink是什麼**
>
> NVLink是NVIDIA的高速連線，用來把***同一台機器裡的幾張GPU直接連在一起***，GPU之間傳資料不用經過CPU和PCIe：

要解決上面提到的限制，就要讓Kubernetes看得到每張GPU的屬性，這就是DRA。 ***DRA（Dynamic Resource Allocation）把GPU當成有屬性的device來描述***，它有三種API object：

| API object                               | 誰寫                             | 描述什麼                                                                                                     |
| ---------------------------------------- | -------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| ResourceSlice                            | DRA driver，廠商提供，跑在Node上 | 這台Node有哪些device，每個device的屬性，例如型號、mem<span class="analogy">比喻：像PV，實際存在的資源</span> |
| DeviceClass                              | cluster admin                    | 一類device，例如「NVIDIA GPU」<span class="analogy">比喻：像StorageClass</span>                              |
| ResourceClaim<br />ResourceClaimTemplate | user                             | Pod要什麼device：哪個DeviceClass、條件是什麼<span class="analogy">比喻：像PVC，Pod提出的需求</span>          |

下面這個Pod要一張mem至少40GB的GPU：

<!-- hl: 10 11 12 13 14 21 22 23 29 30 -->

```yaml
apiVersion: resource.k8s.io/v1
kind: ResourceClaimTemplate
metadata:
  name: big-gpu
spec:
  spec:
    devices:
      requests:
      - name: gpu
        exactly:
          deviceClassName: gpu.nvidia.com
          selectors:
          - cel:
              expression: device.capacity["gpu.nvidia.com"].memory.compareTo(quantity("40Gi")) >= 0
---
apiVersion: v1
kind: Pod
metadata:
  name: dra-demo
spec:
  resourceClaims:
  - name: gpu
    resourceClaimTemplateName: big-gpu
  containers:
  - name: cuda
    image: nvidia/cuda:12.4.1-base-ubuntu22.04
    command: ["nvidia-smi"]
    resources:
      claims:
      - name: gpu
```

- **`ResourceClaimTemplate`**：每個Pod用它產生自己的ResourceClaim，Pod刪掉，claim也跟著刪。
- **`selectors`的`cel`**：用CEL寫條件，這裡是GPU的mem ≥ 40Gi。device plugin只能比數量，***DRA可以比屬性***。
- **Pod的`resourceClaims`**：列出這個Pod要用的claim；container在`resources.claims`寫名字，才拿得到。兩個container寫同一個名字，就共用同一張GPU。

**scheduler怎麼排**：用DRA的Pod，由scheduler內建的**DynamicResources** plugin處理。它和其他plugin一樣，掛在[Scheduling framework](#-1-extension-point每一步都能掛plugin)的幾個extension point上，位置和那張framework大圖一樣：

![DynamicResources plugin掛在哪些extension point，排法和Scheduling framework的圖一樣。Scheduling cycle：PreFilter、Filter、PostFilter，PreScore、Score、NormalizeScore，Reserve、Permit；Binding cycle：PreBind、Bind、PostBind。深色的三個是重點：Filter找device夠的Node，Reserve在mem裡記下device，PreBind寫進ResourceClaim](images/ch08/dra-extension-points.svg){ width="76%" }

- **Filter**：看哪台Node的ResourceSlice裡有符合條件的device。
- **Reserve**：在scheduler的mem裡記下選好的device，預留起來，下一個Pod就拿不到。和[assume](#-樂觀assume和async-bind)記下選好的Node類似。
- **PreBind**：才把選好的device寫進ResourceClaim的`status`。

Pod排上之後，kubelet再請DRA driver把device準備好、交給container。

> [!TIP]
> 💡 **實際上LLM怎麼用**
>
> - **大部分還是device plugin**：NVIDIA GPU Operator default裝的是device plugin；vLLM、KServe這些常見的部署方式，Pod寫的也都是`nvidia.com/gpu`。一個Pod用一張或幾張完整的GPU，device plugin就夠用。
> - **跨Node的NVLink要用DRA**：GB200 NVL72這類機櫃，好幾台Node的GPU用NVLink連成一個domain。NVIDIA的DRA driver用一種叫**ComputeDomain**的資源來管理它，device plugin做不到。
> - **其他用DRA的共用方式還在早期**：用DRA allocate整張GPU、事先切好的MIG已經可以用；dynamic切MIG、MPS還是alpha。
> - **二選一**：GPU Operator可以裝device plugin，也可以裝DRA driver，但同一個cluster只能選一種。

## 思考題

??? question "1. 要怎麼知道container的`requests.cpu`設多少才夠用？"

    答案稍後補上。

??? question "2. 什麼情況下，要把container綁在固定的CPU核上（`cpuset.cpus`），而不是和別人共享（`cpu.weight`）？在Kubernetes裡要怎麼做到？"

    答案稍後補上。

??? question "3. eviction後，是不是scheduler需要繼續look for最合適的node來schedule這個pod？"

    答案稍後補上。

??? question "4. 為什麼叫scheduling cycle和binding cycle？為什麼用cycle這個詞？"

    **cycle在這裡是「一輪」的意思，不是「迴圈」。**

    每個Pod都要走一輪固定的步驟：

    - **Scheduling cycle**：這個Pod走一輪Pop → Filter → Score → assume，選出Node。
    - **Binding cycle**：同一個Pod再走一輪[WaitOnPermit](#-樂觀assume和async-bind) → PreBind → Bind → PostBind，把結果寫回API server。

    ![左邊scheduling cycle（主迴圈，一次排一個Pod）：起點是Pop，從activeQ Pop一個Pod，依序跑Filter、Score、assume，再回到Pop。右邊binding cycle（每個Pod一個goroutine，走完就結束）：assume之後進來，起點是WaitOnPermit，依序跑PreBind、Bind、PostBind](images/ch08/cycle-rings.svg){ width="75%" }

    兩輪各走一次就結束，裡面不會繞圈；Bind失敗時，Pod回queue，下次再從新的scheduling cycle開始。

    會一直繞圈的是**主迴圈**：它每轉一圈，就是一個Pod的scheduling cycle。

    ![主迴圈一直轉，第1圈web-1、第2圈api-2、第3圈db-0，每一圈是一個Pod的scheduling cycle；每圈往下分出同色的binding cycle：PreBind、Bind、PostBind，各走一輪就結束，不繞圈，web-1和db-0成功，api-2失敗](images/ch08/cycle-main-loop.svg){ width="80%" }

??? question "5. cluster發生可能影響排程結果的變化時，例如加了新Node、Node的label改了、新增PV，scheduler會把unschedulable裡相關的Pod移出來，放回activeQ或backoffQ。為什麼？"

    ***因為這些Pod排不上，是cluster當時的狀態造成的；cluster變了，它們可能就排得上了。***

    Pod進unschedulable，是因為Filter發現「現在沒有Node放得下」。但這個結論只對**當時的cluster**成立：

    - **加了新Node**：之前資源不夠的Pod，新Node可能放得下。
    - **Node的label改了**：之前`nodeAffinity`不符的Pod，現在可能符合了。
    - **新增PV**：之前找不到PV、VolumeBinding不通過的Pod，現在可能找得到。

    如果不移出來，這些Pod要在unschedulable裡等到最多5分鐘才會被retry，***明明排得上卻白等***。

    **只移相關的Pod，不是全部**：每個Filter plugin會登記自己在意哪些event，再用**QueueingHint**判斷這次的變化會不會讓被它擋下的Pod排得上。例如被NodeAffinity擋下的Pod，只有Node的label改了、而且新label符合時才移出；新增PV跟它無關，就繼續留著。這樣可以避免一個event把一大堆Pod全部叫醒，retry了還是排不上，白白浪費scheduler的時間。

    **移去哪裡**：backoff時間已經到的進activeQ，還沒到的先進backoffQ。見[scheduling queue裡的三個queue](#-scheduling-queue裡的三個queue)。

??? question "6. Scheduler Cache只存在scheduler的mem裡。如果scheduler在assume之後、Bind寫回API server之前突然斷電或重啟，cache裡的資料不見了，這個Pod會怎麼樣？會不會被排兩次，或者永遠排不上？"

    答案稍後補上。

??? question "7. Scheduler Cache裡的Pod，有些已經真的寫回API server，有些只是assume。scheduler分得出哪些是assumed的嗎？如果分得出，它要拿這個資訊做什麼？"

    ***分得出***：cache用`assumedPods`這個set標記哪些Pod是assumed，也就是scheduler自己的假設，API server還沒確認。

    這個標記讓下一個Pod馬上看到資源被占用、讓Informer事件來時分清是確認還是新增、讓Bind失敗時只forget assumed的Pod。詳細見[Scheduler的「cache狀態管理」和「樂觀assume」](#-3-scheduler的cache狀態管理和樂觀assume)。

??? question "8. scheduler的assume和Bind都沒有加lock。如果兩個scheduler同時把同一個Pod綁到不同的Node，會發生什麼事？"

    答案稍後補上。

??? question "9. extension point是不是都有default的plugin？比如Score有沒有default的打分方式？如果user沒有提供自己的plugin，會怎麼樣？"

    ***大部分extension point都有default plugin，但不是全部。***

    ![每個extension point的規則，排法和Scheduling framework的圖一樣。有default plugin的標紫色「✓ default」：PreEnqueue、QueueSort、PreFilter、Filter、PostFilter、PreScore、Score、Reserve、PreBind、Bind；NormalizeScore跟著Score plugin；Permit和PostBind標黑色「✗ 沒有default」。QueueSort右上角黃色標籤「剛好1個」，Bind右上角「至少1個」；沒有標數量的，plugin可以開0個、1個或很多個](images/ch08/extension-point-defaults.svg){ width="100%" }

    - **有default plugin的**：PreEnqueue、QueueSort、PreFilter、Filter、PostFilter、PreScore、Score、Reserve、PreBind、Bind。例如PreEnqueue的SchedulingGates、QueueSort的PrioritySort、PostFilter的DefaultPreemption、Bind的DefaultBinder；
    - **沒有default plugin的**：**Permit和PostBind**。default沒有掛plugin，這一步直接通過。

    ***user不寫plugin，scheduler就用default照常運作；自己寫的plugin是加進去一起跑，不是取代。*** 以Score為例：

    - **Score的default**：TaintToleration、NodeAffinity、NodeResourcesFit（`LeastAllocated`）、ImageLocality等，詳見[default的plugin：Filter和Score](#-3-default的pluginfilter和score)；
    - **停用default plugin**：自己寫的plugin是**加在default後面**；要停用某個default plugin，得在`KubeSchedulerConfiguration`裡寫`disabled`。

    ![Score單獨拿出來：每個plugin替每台Node打分數，乘上weight後加總。綠色的default plugin有TaintToleration、NodeAffinity、NodeResourcesFit等，用加號連起來；灰色刪除線的ImageLocality用disabled關掉；最後是洋紅虛線的＋MyPlugin，用enabled加進來。下面是對應的KubeSchedulerConfiguration：score底下enabled寫name: MyPlugin，disabled寫name: ImageLocality。旁邊說明：default照跑，MyPlugin的分數一起加進總分，不是取代；不要的default寫在disabled下面關掉；同一個MyPlugin也可以掛在Filter等其他extension point](images/ch08/score-add-myplugin.svg){ width="85%" }

    *QueueSort只能開一個，Bind至少要有一個*，所以這兩個不能全部關掉。

??? question "10. 一個已經排上的Pod被更新時，例如label改了，scheduler會把unschedulable裡和這個Pod有PodAffinity或InterPodAntiAffinity關係的Pod移出來。為什麼？"

    ***因為PodAffinity和InterPodAntiAffinity看的是「Node上已經有哪些Pod、它們的label是什麼」。已經排上的Pod一改label，這些規則的結果就可能跟著變。***

    兩個例子：

    - **PodAffinity**：pod-x要求和`app=cache`的Pod排在同一台Node，但cluster裡沒有`app=cache`的Pod，pod-x被InterPodAffinity擋下，進了unschedulable。後來node-a上一個已經排上的Pod，label改成`app=cache`，pod-x就有地方去了。
    - **InterPodAntiAffinity**：pod-y不能和`app=db`的Pod排在同一台Node，而每台Node上都有`app=db`的Pod，pod-y進了unschedulable。後來其中一台Node上的Pod，label從`app=db`改掉了，那台Node就不再和pod-y互斥。

    這兩種情況，Node和資源都沒變，***只有已經排上的Pod的label變了***。如果scheduler只看Node的event，pod-x和pod-y就要白等到最多5分鐘。

    **只移有關係的Pod**：InterPodAffinity的QueueingHint會檢查，改過的label有沒有符合unschedulable裡那些Pod的PodAffinity或InterPodAntiAffinity條件。符合的才移出；其他Pod，例如因為CPU不夠而進來的，和這個label變化無關，就繼續留著。

??? question "11. High priority Pod找不到Node，放到backoffQ還是unschedulable？"

    排程失敗後，搶佔者通常被放進**unschedulable**。但如果排程期間cluster已經有相關變化，例如有Pod被刪掉，scheduler會判斷「現在retry可能就排得上」，就不會放進unschedulable，而是放進**backoffQ**，等backoff時間到再retry。

    一般情況下，preemption成不成功都先放進unschedulable，差別在於之後多快被移出來：

    - **preemption成功**（找到Node，evict了victim Pod）：先放unschedulable。victim Pod被刪掉時，會產生和這個Pod有關的Pod delete event，Pod馬上被移出unschedulable、回到activeQ，下一輪通常排到`nominatedNodeName`那台Node
    - **preemption失敗**（evict誰都放不下）：先放unschedulable。等cluster有相關變化才移出，例如加了新Node、有Pod結束；最多待5分鐘

    - **為什麼是unschedulable**：兩種情況Filter的結果都是「沒有Node放得下」，屬於「要等cluster變化才值得retry」，不是呼叫API server失敗這類錯誤。見[scheduling queue裡的三個queue](#-scheduling-queue裡的三個queue)。
    - **preemption成功，為什麼還要先進unschedulable**：victim Pod還在graceful結束，資源還沒空出來，馬上retry也排不上。等victim Pod真的刪掉，event自然會把它叫回來，不用空轉。
    - **backoffQ也可能經過**：被event移出unschedulable時，如果這個Pod的backoff時間還沒到，會先進backoffQ等一下，再回activeQ。所以backoffQ不只放出錯的Pod。
