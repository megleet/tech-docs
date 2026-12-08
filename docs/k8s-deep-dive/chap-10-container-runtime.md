---
icon: lucide/cpu
---
# Ch-10 Container Runtime

**目錄**

- [kubelet：Node上的controller](#kubeletnode上的controller)
- [CRI（Container Runtime Interface）](#cricontainer-runtime-interface)
- [shim：containerd和low-level runtime之間](#shimcontainerd和low-level-runtime之間)
- [OCI（Open Container Initiative）](#ociopen-container-initiative)
- [RuntimeClass](#runtimeclass)
- [思考題](#思考題)

## kubelet：Node上的controller

*Pod排到Node之後，誰負責把它真的跑起來？*

[scheduler](chap-8-scheduler.md#scheduler怎麼選node)只決定Pod去哪台Node，也就是寫上`spec.nodeName`。接下來由那台Node上的**kubelet**接手：**建Pod、啟動container、回報狀態**。kubelet是每台Node上最核心的元件，見[kubelet與各個interface](chap-3-kubernetes-architecture-operations.md#-1-kubelet與各個interface)。

> [!NOTE]
> 🧑‍🤝‍🧑 **kubelet和SIG-Node**
>
> kubelet是Kubernetes***真正跟container打交道的地方***，也是***第二個不能替換的元件***，**第一個是kube-apiserver**。所以**不建議大幅改kubelet的code**：跟kube-apiserver一樣，要盡量和upstream保持一致。
>
> Kubernetes的開發照領域分成很多個**SIG**（Special Interest Group），例如SIG-Network、SIG-Storage、SIG-Scheduling。kubelet歸**SIG-Node**，它負責Node上的東西：
>
> - kubelet
> - CRI，以及和high-level runtime的整合
> - Pod的生命週期，例如sidecar container、probe
> - Node上的資源管理，例如cgroup、device plugin、in-place調整Pod的資源
>
> 一般使用Kubernetes時不會直接碰到SIG-Node，回報kubelet的bug、追Node功能的進度時，才會看到`sig/node`這個label。

### 🔁 1. SyncLoop：kubelet的主迴圈

kubelet和其他controller一樣，核心也是一個control loop。kubelet一啟動，第一件事就是替它關心的object註冊[Informer](chap-7-crd-operator.md#-5a-informercontroller怎麼知道network變了)，也就是設定好Lister。***這些Informer就是SyncLoop要處理的資料的來源***。kubelet關心的object主要有**Pod、Node、Service、ConfigMap、Secret**等。

註冊好Informer之後，kubelet接著初始化cgroup和CRI連線、啟動各個Manager，做完這些初始化，才進入主迴圈SyncLoop。**SyncLoop被下面五類event觸發**：

| event                                | 從哪來                                                                                              | 什麼時候產生                                      |
| ------------------------------------ | --------------------------------------------------------------------------------------------------- | ------------------------------------------------- |
| **Pod的變化**{ .nowrap }       | **watch API server**裡`spec.nodeName`是自己的Pod                                            | Pod新增、修改、刪除                               |
| **container的變化**{ .nowrap } | **PLEG**（Pod Lifecycle Event Generator）定期透過CRI問high-level runtime「container現在怎樣」 | 發現有container啟動、結束                         |
| **probe的結果**{ .nowrap }     | **Probe Manager**跑liveness、readiness、startup probe                                         | probe的結果改變，例如liveness probe失敗，要重啟container |
| **定期同步**{ .nowrap }        | kubelet自己的**timer**                                                                        | 每隔一段時間，把每個Pod的實際狀態和期望狀態對一遍 |
| **定期清理**{ .nowrap }        | kubelet自己的**timer**                                                                        | 每隔一段時間，例如回收已經刪掉的Pod留下的資源     |

![kubelet的工作原理。啟動時載入config、初始化cgroup和CRI連線、啟動各個Manager，再進入SyncLoop。左邊是Pod的來源：API server（watch）、static Pod檔案、manifest URL。中間的大圓是SyncLoop，收Pod的變化、container的變化（PLEG）、定期同步和清理、各Manager的更新；外圍一圈是各個Manager：Probe Manager、PLEG、Status Manager、Volume Manager、Image / Container GC、Eviction Manager、Container Manager、Node Lease。SyncLoop把Pod交給HandlePods（Add、Update、Remove、Reconcile），再交給Pod Workers，每個Pod一條syncPod流程：產生Pod status、等volume和secret、建sandbox和container，最後透過CRI（gRPC、unix socket）交給container runtime：一般container的containerd、CRI-O，或沙箱container（RuntimeClass）的Kata、gVisor](images/ch10/kubelet-syncloop.svg){ width="100%" }

***SyncLoop絕對不能被卡住***。所以真正處理Pod的工作，交給每個Pod自己的goroutine（**Pod worker**）去做；拉image、準備volume這些慢的事，也都在別的goroutine裡做。

### 🧰 2. Manager：kubelet裡的小control loop

SyncLoop旁邊，kubelet還維護著很多**子control loop**（大圓外的小圓）。它們一般叫做「某某Manager」，例如Container Manager、Volume Manager、Status Manager。每個Manager都用[控制器模式](chap-5-container-orchestration-controller.md#控制器模式)，***負責kubelet的一項具體工作***：**一直比對實際狀態和期望狀態，有差就動手調整：**

| 組                                                                           | manager                                                    | 管什麼                                                                                                                                                                         |
| ---------------------------------------------------------------------------- | ---------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| <span class="doc-tag doc-tag-official doc-group">Pod和container的狀態</span> | <span class="doc-c doc-c-orange">Probe Manager</span>      | 跑liveness、readiness、startup probe                                                                                                                                           |
|                                                                              | <span class="doc-c doc-c-purple">PLEG</span>               | 定期透過CRI問container現在的狀態，產生event給SyncLoop                                                                                                                          |
|                                                                              | <span class="doc-c doc-c-green">Status Manager</span>      | 把Pod的狀態寫回API server                                                                                                                                                      |
| <span class="doc-tag doc-tag-local doc-group">資源</span>                    | <span class="doc-c doc-c-gold">Container Manager</span>    | 管Node上的cgroup。底下還有CPU Manager（獨占CPU核，`cpuset.cpus`）、Memory Manager、Device Manager等                                                                          |
|                                                                              | <span class="doc-c doc-c-orange">Eviction Manager</span>   | Node資源不夠時evict Pod，見[eviction和OOM](chap-8-scheduler.md#-4-node資源不夠時eviction和oom)                                                                                  |
| <span class="doc-tag doc-tag-cloud doc-group">disk</span>                    | <span class="doc-c doc-c-teal">Volume Manager</span>       | 把Pod要的volume mount到Node上、Pod刪掉後unmount；attach一般由control plane做，見[從PV到container裡的目錄](chap-9-volume.md#-2-從pv到container裡的目錄csi-plugin的attach和mount) |
|                                                                              | <span class="doc-c doc-c-pink">Image / Container GC</span> | image GC：disk使用率超過門檻時，才刪沒在用的image；container GC：定期刪已經結束的container，和disk滿不滿無關                                                                   |
| <span class="doc-tag doc-tag-self doc-group">Node</span>                     | <span class="doc-c doc-c-gold">Node Lease</span>           | 定期更新Node的Lease，告訴control plane這台Node還活著                                                                                                                           |

### 📥 3. kubelet怎麼處理Pod：ADD、UPDATE和DELETE

Pod的變化進到SyncLoop後，kubelet拿它和自己mem裡的Pod比對，判斷是哪一種event。最常見的是ADD、UPDATE和DELETE：

#### ➕ ADD：新的Pod來了

1. **收到event**：kubelet watch到一個`spec.nodeName`是自己、但自己還不認識的Pod，判斷是**ADD**。
2. **交給Pod worker**：開一個goroutine處理這個Pod（上圖右邊紫色的**Pod Workers**，***每個Pod一個***）；SyncLoop繼續處理下一個event。
3. **Prepare**：建立Pod的status，等Volume Manager把volume準備好。
4. **建container**：透過CRI請high-level runtime建Pod的sandbox和container，詳見[一個Pod怎麼建](#-4-一個pod怎麼建)。

#### 🔄 UPDATE：Pod改了

kubelet根據Pod具體改了什麼，***透過CRI請high-level runtime重建對應的container***。例如container的`image`改了，就刪掉舊的container，用新的image建一個；只改了label這類不影響container的欄位，就不用重建。

#### 🗑️ DELETE：Pod要刪掉了

`kubectl delete pod`不會馬上把Pod從API server刪掉：API server只在Pod上寫`deletionTimestamp`和grace period（default 30秒），Pod進入**Terminating**。kubelet看到這個變化，判斷是**DELETE**，開始**graceful termination**：

1. **preStop hook**：Pod有設`preStop`的話，先執行。***grace period從這一步就開始算***。
2. **SIGTERM**：透過CRI的`StopContainer`請high-level runtime停container。runtime先送SIGTERM（或image設定的`STOPSIGNAL`）給container的PID 1，讓app自己收尾。
3. **SIGKILL**：grace period到了還沒結束，runtime送SIGKILL強制結束。
4. **收尾**：container都停了，用`StopPodSandbox`拆掉sandbox和網路；kubelet再請API server把Pod真的刪掉。unmount volume、刪掉已經結束的container，交給後面的定期清理和container GC。

> [!IMPORTANT]
> ***kubelet從不直接操作container***，所有和container有關的事，都透過CRI交給high-level runtime。

> [!TIP]
> 💡 **一句話總結**
>
> ***kubelet是Node上的controller***：SyncLoop收五類event，把每個Pod交給自己的Pod worker；各個Manager各管一項工作，例如probe、volume、cgroup；和container有關的事，全部透過CRI交給high-level runtime。

## CRI（Container Runtime Interface）

*kubelet怎麼叫high-level runtime建Pod、建container？*

### 🏗️ 1. 三個角色：CRI、container runtime、container

kubelet自己不建container，而是照CRI交給high-level runtime，再由low-level runtime [runc](#shimcontainerd和low-level-runtime之間)真正把container建起來。用蓋房子來比喻：

![kubelet到container的一路，用蓋房子比喻。kubelet是業主，決定要蓋哪幾間；CRI是建築施工規範，業主和營造公司都照這套規範；container runtime是營造公司，containerd或CRI-O負責接案、備料，也就是pull image、準備rootfs，照規範施工就能接，換一家不用改，runc是動手打造apartment隔間的工人；runc建立的container是住戶加上為他隔出的apartment，住戶就是host上的一個process，住戶搬走，apartment就拆掉](images/ch10/kubelet-cri-runtime.svg){ width="65%" }

圖裡的三個角色：

- **CRI**：**管理container的interface**，kubelet和high-level runtime之間的interface規格，是一套gRPC API，例如`RunPodSandbox`、`CreateContainer`、`StartContainer`。
- **container runtime**：**管理container的實際程式**，分兩層：
  - **high-level，如containerd、CRI-O**：***是CRI的implementation***，負責pull image、準備rootfs，管理container的整個生命週期。
  - **low-level，如runc、Kata、gVisor**：真正開[namespace](chap-1-container-namespace-cgroups.md#namespace)、設[cgroup](chap-1-container-namespace-cgroups.md#cgroups)、用[`pivot_root`](chap-2-container-fs-security.md#pivot_root在container中如何工作)換rootfs，最後啟動process。***它照的是[OCI](#ociopen-container-initiative) runtime規格***。
- **container**：**一個被namespace隔離、被cgroup限制、有自己rootfs的process**。一般的container不是VM，在host上用`ps`看得到它；用Kata Containers的話例外，見[RuntimeClass](#runtimeclass)。

### 🔌 2. 為什麼要有CRI

如果kubelet要直接支援每一種high-level和low-level runtime，kubelet的code會越來越難維護，每加一種都要改kubelet。有了CRI，***kubelet只需要維護CRI接口，換high-level runtime不用改kubelet***；low-level runtime接在high-level runtime底下，由Pod的[RuntimeClass](#runtimeclass)決定用哪個。kubelet透過unix socket呼叫high-level runtime，例如containerd的`/run/containerd/containerd.sock`。

> [!NOTE]
> **containerd、CRI-O和Docker**
>
> |                         | 是什麼                                                                          | 和Kubernetes的關係                                                      |
> | ----------------------- | ------------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
> | **containerd**    | 通用的high-level runtime，CRI內建                                               | **最常用**：kubeadm自建的cluster，以及GKE、EKS、AKS這些managed Kubernetes，default都是containerd |
> | **CRI-O**         | 專門為Kubernetes寫的high-level runtime，只implement CRI                         | OpenShift（Red Hat的**企業版**Kubernetes）的default            |
> | **Docker Engine** | 開發者用來build、run container的工具；**建container時呼叫底層containerd** | 沒有implement CRI，**kubelet不能直接用**                          |
>
> ***Docker build出來的image，在Kubernetes上照樣能跑***：image是[OCI](#ociopen-container-initiative)格式，containerd、CRI-O都看得懂，和用不用Docker Engine無關。

### 📞 3. 兩組API：RuntimeService和ImageService

CRI的gRPC API依照管的東西分成兩組：***①RuntimeService管Pod sandbox和container，②ImageService管image***。high-level runtime兩組都要implement，kubelet建Pod時兩組都會用到，例如先用`PullImage`拉image，再用`CreateContainer`建container：

| 組                       | 管什麼                           | 主要的RPC                                                                                                                                 |
| ------------------------ | -------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| **RuntimeService** | Pod sandbox和container的生命週期 | `RunPodSandbox`、`CreateContainer`、`StartContainer`、`StopContainer`、`RemoveContainer`、`Exec`、`Attach`、`PortForward` |
| **ImageService**   | image                            | `PullImage`、`ListImages`、`RemoveImage`、`ImageFsInfo`                                                                           |

![Kubelet與CRI架構。上面是control plane：Scheduling從api-server拿Pod和Node列表、寫回bind，api-server背後是etcd，Workloads Orchestration也透過api-server運作。api-server把Pod交給kubelet（watch）。kubelet裡SyncLoop把Pod交給GenericRuntime的SyncPod，再透過CRI gRPC（unix socket）呼叫container runtime。中間那條線是CRI Spec，分成三類API：Sandbox（Create、Delete、List）、Container（Create、Start、Exec）、Image（Pull、List）。右邊container runtime是CRI的implementation：containerd、CRI-O，再呼叫low-level runtime：runc，或沙箱的Kata、gVisor（RuntimeClass）](images/ch10/kubelet-cri.svg){ width="100%" }

***CRI裡沒有`CreatePod`***：**Pod是Kubernetes編排層的抽象概念，high-level runtime不一定有對應的東西**。CRI只有一個比較抽象的**Pod sandbox**：kubelet把Pod裡和建container有關的欄位，例如hostname、DNS、cgroup parent，交給`RunPodSandbox`；***每個high-level runtime自己決定sandbox要怎麼implement***。

CRI和[OCI](#ociopen-container-initiative)是兩種不同形狀的接口：***kubelet用CRI接containerd或CRI-O，containerd或CRI-O再用OCI接runc、Kata或gVisor***。形狀一樣的就插得進去，換掉其中一塊，其他塊不用改：

![CRI和OCI：兩種形狀的接口。第一行拼起來的是kubelet、containerd、runc：kubelet右邊是圓形凸頭（CRI），插進containerd左邊的圓形凹口；containerd右邊是三角形凸頭（OCI），插進runc左邊的三角形凹口。下面是可以替換的：CRI-O和containerd一樣，左邊圓形、右邊三角形；Kata、gVisor和runc一樣，左邊三角形。圖例：圓形接口是CRI（gRPC API），三角形接口是OCI（config.json + rootfs）](images/ch10/cri-oci-puzzle.svg){ width="60%" }

### 🫛 4. 一個Pod怎麼建

以一個有兩個container（A、B）的Pod為例，kubelet依序呼叫CRI的API：

1. **`RunPodSandbox`**：建Pod的sandbox。high-level runtime在這一步呼叫[CNI plugin](chap-3-kubernetes-architecture-operations.md#kube-proxy和networkingcni的差別)，替sandbox設定網路、分IP。
2. **`CreateContainer`、`StartContainer`**：建A、啟動A。
3. **`CreateContainer`、`StartContainer`**：建B、啟動B。

同樣是containerd收到同樣的CRI呼叫，底下的**low-level runtime**不同，sandbox就長得完全不一樣。用哪一個，由Pod的[RuntimeClass](#runtimeclass)決定：

| containerd用的low-level runtime                                                 | sandbox是什麼                                                                                                                          | Node上看到                 |
| ------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- | -------------------------- |
| **runc**<br />（default）                                                 | 一個[pause container](chap-4-container-orchestration-pod.md#pod的implementationpause-container)，拿著Pod的network namespace，A、B加入它 | 3個container：pause、A、B  |
| **Kata Containers**<br /><span class="nowrap">（用RuntimeClass選）</span> | 一台輕量VM，A、B是VM裡的container，共用VM的network                                                                                     | 1台VM的process，看不到A、B |

Kata是透過containerd的[shim](#-2-shim是什麼做什麼)（`containerd-shim-kata-v2`）接上來的，***不是CRI***；CRI一直是containerd implement的。

這就是CRI刻意寫得寬鬆的好處：***要支援新的high-level runtime，implement CRI就好；要支援新的low-level runtime，接在containerd底下就好；都不用改kubelet***。

### 🔧 5. Exec、Attach、PortForward這類streaming請求

除了container的生命週期之外，high-level runtime還有一個重要的工作：**讓`kubectl exec`、`kubectl attach`、`kubectl port-forward`能夠運作**。這些指令要的是一條**long-lived connection**，這種API稱為**Streaming API**。因此，***high-level runtime（例如containerd、CRI-O）都在自己的process裡內建一個streaming server***。

1. `kubectl exec`送到API server，API server轉給那台Node的kubelet。
2. kubelet呼叫CRI的`Exec`。high-level runtime不直接執行指令，而是回傳一個streaming server的URL。
3. kubelet連到這個URL，在API server和streaming server之間轉送資料，`kubectl`就像直接連進container一樣。

![kubectl exec的路徑。① kubectl exec送到API server，② API server轉送給node-a上的kubelet，③ kubelet呼叫CRI的Exec，④ containerd回傳自己streaming server的URL，⑤ kubectl到API server、API server到kubelet、kubelet到streaming server，3條各自的long-lived connection串起來，來回傳stdin、stdout，⑥ streaming server透過shim在container裡執行sh，用pipe傳stdin、stdout](images/ch10/streaming-exec.svg){ width="80%" }

一個例外是`kubectl logs`：它***不經過CRI和streaming server***。container的stdout、stderr先交給shim，shim再透過FIFO（named pipe）交給containerd，***由containerd的CRI plugin寫進Node上的log檔***；kubelet直接讀這個檔案。

![kubectl logs的路徑。① kubectl logs -f送到API server，② API server轉送給node-a上的kubelet，③ kubelet直接讀log檔0.log，不呼叫CRI。container的stdout、stderr交給shim，shim透過FIFO交給containerd，由containerd的CRI plugin寫入0.log；containerd裡的streaming server不經過。④ 加-f時，kubectl到API server、API server到kubelet這兩段一直開著，持續把新的log傳回來。log檔在Node的/var/log/pods/底下](images/ch10/logs-path.svg){ width="80%" }

### 🛠️ 6. 用crictl直接對CRI下指令

**crictl**是對CRI下指令的CLI，就像**直接扮演kubelet，在Node上執行**：

```bash
crictl pods                     # 列出Pod sandbox
crictl ps                       # 列出container
crictl images                   # 列出image
crictl exec -it <container-id> sh
```

`kubectl`連不上API server、要查Node上到底發生什麼事時，crictl特別有用。

![crictl直接對CRI下指令。正常時是node-a上的kubelet透過CRI呼叫containerd；API server連不上時，在node-a上執行crictl，像扮演kubelet一樣直接透過CRI下指令給containerd（high-level runtime），常用的有pods、ps、images、exec。containerd再透過shim管理pause、container A、container B](images/ch10/crictl.svg){ width="80%" }

> [!TIP]
> 💡 **`crictl exec`也用streaming server**
>
> crictl和kubelet一樣呼叫CRI的`Exec`，containerd一樣只回傳[streaming server](#-5-execattachportforward這類streaming請求)的URL。差別在於拿到URL後，是***crictl自己連過去***。所以只有1條connection（crictl → streaming server），不經過API server和kubelet。

### 🗂️ 7. Snapshotter：把image變成rootfs

除了implement CRI的API，high-level runtime還需要一個元件***把image變成container的rootfs***：拉下來的image要存在Node上，建container時再疊出rootfs。containerd負責這件事的是**snapshotter**；CRI-O用的是另一套lib，containers/storage。

container的rootfs是image的好幾層疊起來的，見[Copy-on-Write與layering](chap-2-container-fs-security.md#-3-copy-on-write與layeringoverlayfs--unionfs)。containerd最常用的是`overlayfs` snapshotter：

- **image的每一層**：`PullImage`時解開，存成一個唯讀的snapshot。
- **container**：`CreateContainer`時在最上面加一層可寫的snapshot，用overlayfs疊成container看到的rootfs。

> [!TIP]
> 💡 **一句話總結**
>
> ***CRI是kubelet和high-level runtime之間的gRPC API***：RuntimeService管sandbox和container，ImageService管image。
>
> - **CRI裡沒有Pod**：只有sandbox，由high-level runtime和low-level runtime決定它長什麼樣。
> - **streaming**：exec、attach、port-forward走high-level runtime的streaming server；`kubectl logs`例外，kubelet直接讀Node上的log檔。
> - **rootfs**：containerd用snapshotter把image疊成container的rootfs。

## shim：containerd和low-level runtime之間

*containerd底下，container是怎麼被建出來、又由誰看著的？*

### 🧱 1. kubelet → containerd → shim → low-level runtime

1. **kubelet**：透過CRI呼叫containerd。
2. **containerd**：high-level runtime，常駐的daemon，CRI的implementation直接內建在containerd裡。它管image、rootfs和container的生命週期。
3. **shim**：每個Pod一個，例如`containerd-shim-runc-v2`，由它去呼叫low-level runtime。
4. **runc**：low-level runtime，依照[OCI](#ociopen-container-initiative)規格，用namespace、cgroups、[pivot_root](chap-2-container-fs-security.md#pivot_root工作原理)把container建出來。最後由runc fork出來的child（`runc init`）呼叫`execve`，***這個child就變成container的process***，runc指令本身則結束。
5. **container的process**：留下來繼續跑，parent是shim。

![從kubelet到container process。kubelet透過CRI呼叫containerd；containerd為每個Pod啟動一個containerd-shim-runc-v2；shim呼叫runc；runc依照OCI的config.json建出namespace、cgroups和rootfs後就結束，container的process留下來，parent是shim](images/ch10/containerd-runc.svg){ width="85%" }

> [!IMPORTANT]
> ***CRI-O不用shim，它用的是conmon***。conmon是一個用C寫的小程式，***每個container一個***（shim是每個Pod一個），做的事和shim一樣：
>
> - **建立**：呼叫low-level runtime（runc或crun）把container建出來，之後留下來當container process的parent。
> - **接輸出**：接住container的stdout、stderr，寫進Node上的log檔。
> - **收結果**：container結束時記下exit code，交給CRI-O。

### 🐚 2. shim是什麼、做什麼

***shim是每個Pod一個、一直留在Node上的小process，代替containerd守在container旁邊***。它的位置在建立和運行時不一樣：

- **建立的時候**：containerd → shim → runc → container。shim叫runc把container建出來。
- **運行的時候**：containerd → shim → container。runc已經結束，shim留下來看著container。

同一個Pod裡的container都掛在同一個shim底下：

```
containerd
containerd-shim-runc-v2     # Pod的shim，parent不是containerd
 ├─ pause
 ├─ container A
 └─ container B
```

> [!NOTE]
> **shim和supervisord很像，當process的parent、守著它、接它的輸出，但不重啟container**

### 📦 3. 交給low-level runtime的OCI bundle

containerd先在disk上準備好一個目錄，叫**OCI bundle**，裡面有[config.json + rootfs](#-2-bundleconfigjson--rootfs)。***containerd把bundle路徑告訴runc，由它自己去讀裡面的東西***。例如shim執行runc時，用參數傳入bundle：

```bash
runc create --bundle /run/containerd/.../<container-id> <container-id>
runc start <container-id>
```

runc讀`config.json`，設namespace、cgroup，把`rootfs/`換成container的`/`，最後`execve`。***runc就是一個「在execve之前，先把隔離環境全部設好」的fork + exec***。

### ⚖️ 4. 三種low-level runtime：runc、Kata、gVisor

三種讀的都是同一種OCI bundle，差在怎麼隔離。

#### 🔨 建立的時候

|                            | runc                             | Kata                                                                                         | gVisor                                         |
| -------------------------- | -------------------------------- | -------------------------------------------------------------------------------------------- | ---------------------------------------------- |
| **containerd叫誰**   | `containerd-shim-runc-v2`      | `containerd-shim-kata-v2`                                                                  | `containerd-shim-runsc-v1`                   |
| **shim接著做什麼**   | 執行runc，告訴它bundle在哪       | ***自己就是low-level runtime***：開一台輕量VM，把`config.json`交給VM裡的kata-agent | 執行runsc，告訴它bundle在哪                    |
| **隔離環境**         | host kernel上的namespace、cgroup | 一台VM，有自己的Linux kernel                                                                 | Sentry（user-space kernel）＋Gofer（檔案存取） |
| **誰做最後的execve** | `runc init`，在host上          | VM裡的kata-agent                                                                             | runsc在Sentry上啟動app                         |
| **建完之後**         | runc結束                         | shim留著，同時看管VM                                                                         | Sentry、Gofer留著                              |

#### 🏃 運行的時候

|                                | runc                | Kata                         | gVisor                         |
| ------------------------------ | ------------------- | ---------------------------- | ------------------------------ |
| **container的parent**    | host上的shim        | VM裡的kata-agent             | Sentry                         |
| **app的sys call交給誰**  | host kernel         | VM自己的kernel               | 被Sentry攔下來自己處理         |
| **host上`ps`看到什麼** | app本身，例如nginx  | VMM process和shim，看不到app | Sentry、Gofer                  |
| **app攻破kernel的話**    | 直接碰到host kernel | 只攻破VM的kernel             | 只攻破Sentry，它跑在user space |

> [!TIP]
> 💡 **一句話總結**
>
> ***shim是每個Pod一個、代替containerd守在container旁邊的process***：建立時把OCI bundle交給low-level runtime，建好後留下來當container的parent。三種low-level runtime讀的是同一種bundle：
>
> - **runc**：在host上fork + execve。
> - **Kata**：先開一台VM，再請VM裡的agent做fork + execve。
> - **gVisor**：在一個假的kernel（Sentry）上跑app。

## OCI（Open Container Initiative）

*runc怎麼知道要建什麼樣的container？*

### 📜 1. 三份規格

**OCI**（Open Container Initiative）定了三份規格，讓不同工具做出來的image和container可以互通，見[統一的OCI標準](chap-2-container-fs-security.md#-4-統一的ociopen-container-initiative標準)：

| 規格                        | 規定什麼                                                   | 例子                                       |
| --------------------------- | ---------------------------------------------------------- | ------------------------------------------ |
| **Runtime Spec**      | container怎麼跑：bundle的格式、create/start/delete這些操作 | runc、crun                                 |
| **Image Spec**        | image長什麼樣：manifest、config、每一層                    | `docker build`、`buildah`做出來的image |
| **Distribution Spec** | registry的API：怎麼push、pull image                        | Docker Hub、GHCR                           |

### 📦 2. bundle：config.json + rootfs

runc的參數包括一個**bundle**目錄，裡面只有兩樣東西：

- **`rootfs/`**：container的根目錄，containerd用[snapshotter](#-7-snapshotter把image變成rootfs)準備好。
- **`config.json`**：containerd根據image和Pod的設定產生，描述container要怎麼跑。

<!-- hl: 3 8 9 10 12 -->

```json
{
  "process": {
    "args": ["nginx", "-g", "daemon off;"],
    "env": ["PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin"]
  },
  "root": { "path": "rootfs" },
  "linux": {
    "namespaces": [{ "type": "pid" }, { "type": "mount" }, { "type": "network", "path": "/proc/1234/ns/net" }],
    "cgroupsPath": "/kubepods/burstable/pod1234/nginx",
    "resources": { "cpu": { "shares": 256 } }
  },
  "mounts": [{ "destination": "/data", "source": "/var/lib/kubelet/pods/.../volumes/...", "options": ["rbind"] }]
}
```

- **`process.args`**：container要執行的指令。
- **`linux.namespaces`**：要建哪些[namespace](chap-1-container-namespace-cgroups.md#namespace)。network namespace寫了`path`，表示***加入pause container已經建好的那一個network ns***，這樣同一個Pod的container共用網路。
- **`cgroupsPath`、`resources`**：放進哪個[cgroup](chap-1-container-namespace-cgroups.md#cgroups)、限制多少資源，數字來自Pod的`requests`和`limits`。
- **`mounts`**：要bind mount進container的目錄，例如Pod的volume。GPU的device file、driver lib也是在這裡加進來的，見[Device Plugin](chap-8-scheduler.md#-2-device-plugin告訴kubernetes-gpu的數量)。

> [!TIP]
> 💡 **一句話總結**
>
> ***OCI定了image、runtime、registry三份規格***。low-level runtime只看bundle：`rootfs/`由snapshotter準備，`config.json`寫著要執行什麼、建哪些namespace、放進哪個cgroup、mount哪些目錄。

## RuntimeClass

*同一個cluster裡，不同的Pod能不能用不同的low-level runtime？*

### 🛡️ 1. 安全的container：Kata Containers和gVisor

一般的container共用host的kernel，隔離的只是「視圖」，見[container隔離的limit與solution](chap-2-container-fs-security.md#container隔離的limit與solution)。kernel只要有一個漏洞，container就可能逃出來。跑不信任的程式時，需要更強的隔離。Kata Containers和gVisor的共同做法是：***每個Pod有自己的kernel，不和host共用***。

![runc：Pod A、Pod B的app只用namespace和cgroup隔開，sys call直接進同一個host kernel，所有Pod共用一個kernel](images/ch10/isolation-runc.svg){ width="32%" } ![Kata Containers：每個Pod是一台輕量VM，app的sys call交給VM裡的guest kernel，VM跑在VMM（QEMU、Firecracker）上，VMM透過KVM使用host kernel](images/ch10/isolation-kata.svg){ width="32%" } ![gVisor：每個Pod是一個sandbox，app的sys call被user-space kernel Sentry攔下來自己處理，Sentry只用seccomp限制的少量sys call碰host kernel](images/ch10/isolation-gvisor.svg){ width="32%" }

|                                | runc                                              | Kata Containers                                            | gVisor                                                                               |
| ------------------------------ | ------------------------------------------------- | ---------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| **怎麼隔離**             | namespace、cgroup，***和host共用kernel*** | 每個Pod一台輕量VM，VM裡跑真正的Linux kernel                | 每個Pod一個user-space kernel **Sentry**（用Go寫的），攔截app的sys call自己處理 |
| **需要什麼**             | 不需要額外的東西，containerd的default             | VMM，例如QEMU、Cloud Hypervisor、Firecracker；Node要能跑VM | 不需要VM；檔案存取交給另一個process **Gofer**                                  |
| **相容性**               | 最好：直接用host的kernel                          | 好：跑的是真正的Linux kernel                               | 只implement了一部分sys call，少數app跑不起來                                         |
| **效能**                 | 最好：和直接跑process一樣                         | 啟動比一般container慢，跑起來接近VM                        | 啟動快、占資源少；sys call多的app（大量I/O、網路）會明顯變慢                         |
| **在containerd裡的shim** | `containerd-shim-runc-v2`                       | `containerd-shim-kata-v2`                                | `containerd-shim-runsc-v1`（runsc是gVisor的low-level runtime）                     |

- **Kata的sandbox就是VM**：CRI的`RunPodSandbox`建VM，`CreateContainer`只在VM裡建process，見上面的[一個Pod怎麼建](#-4-一個pod怎麼建)。
- **gVisor攔截sys call的方式叫platform**：default的**systrap**用seccomp攔截；有KVM的機器可以用**KVM** platform，效能更好。

### 🏷️ 2. RuntimeClass怎麼用

**RuntimeClass**是一個cluster-level的API object，替一種low-level runtime取名字。Pod用`runtimeClassName`選要用哪一種：

<!-- hl: 5 6 7 8 9 10 11 12 22 -->

```yaml
apiVersion: node.k8s.io/v1
kind: RuntimeClass
metadata:
  name: gvisor
handler: runsc
scheduling:
  nodeSelector:
    runtime: gvisor
overhead:
  podFixed:
    cpu: 100m
    memory: 64Mi
---
apiVersion: v1
kind: Pod
metadata:
  name: untrusted-app
spec:
  containers:
  - name: app
    image: nginx
  runtimeClassName: gvisor
```

- **`handler`**：對應到containerd config裡設定的low-level runtime名字。containerd看到`runsc`，就用gVisor的shim建這個Pod。
- **`scheduling.nodeSelector`**：不是每台Node都裝了gVisor。這個欄位會被加進Pod的nodeSelector，讓scheduler只把Pod排到有裝的Node。
- **`overhead`**：Sentry、Kata的VM本身也要用資源。scheduler排程、kubelet算cgroup時，會把這部分加到Pod的`requests`上，見[Filter：哪些Node放得下](chap-8-scheduler.md#-filter哪些node放得下)。
- **`runtimeClassName`**：沒寫的話，Pod用containerd default的low-level runtime，也就是runc。

Node上的containerd要先設定好`runsc`這個handler。containerd 2.x的config在`/etc/containerd/config.toml`：

```toml
[plugins."io.containerd.cri.v1.runtime".containerd.runtimes.runsc]
  runtime_type = "io.containerd.runsc.v1"
```

### ⚖️ 3. 什麼時候需要

- **多租戶**：同一個cluster跑不同客戶的程式，彼此不能互相影響。
- **跑不信任的code**：例如線上執行使用者上傳的程式、AI agent產生的code。
- **一般的app**：用default的runc就好，效能最好、相容性最高。

> [!NOTE]
> **cloud上的例子**
>
> GKE的**GKE Sandbox**就是gVisor；**AWS Lambda、Fargate**用的是Firecracker VM，和Kata是同一個思路。

> [!TIP]
> 💡 **一句話總結**
>
> ***RuntimeClass讓同一個cluster裡的Pod選不同的low-level runtime***：一般app用runc；跑不信任的code時，用Kata（每個Pod一台VM）或gVisor（user-space kernel）。
>
> - **`handler`**：對到containerd config裡的runtime。
> - **`scheduling`**：把Pod排到有裝這個runtime的Node。
> - **`overhead`**：把sandbox本身用的資源算進Pod。

## 思考題
