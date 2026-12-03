---
icon: lucide/network
---
# Ch-11 Network

**目錄**

- [網路基礎](#網路基礎)
- [單機的container網路](#單機的container網路)
- [跨Node的Pod網路](#跨node的pod網路)
- [Kubernetes網路模型和CNI](#kubernetes網路模型和cni)
- [Service和kube-proxy](#service和kube-proxy)
- [DNS](#dns)
- [從cluster外面連進來](#從cluster外面連進來)
- [Ingress和Gateway API](#ingress和gateway-api)
- [NetworkPolicy](#networkpolicy)
- [Service除錯](#service除錯)
- [思考題](#思考題)

## 網路基礎

### 🧱 1. 網路分層：L1～L7

網路的工作分成好幾層，**每一層只管一件事，用下一層提供的服務**。一般說的L2、L4、L7，用的是OSI（Open Systems Interconnection）model的編號。實際上L5、L6很少單獨出現，通常併進L7，所以常用的是下面5層：

![網路分層：L7 Application（HTTP / gRPC / DNS，資料單位message，Kubernetes裡的Ingress / Gateway API）；L4 Transport（TCP / UDP，segment，位址是port，Service port / kube-proxy）；L3 Network（IP，packet，IP address，Pod IP / routing table）；L2 Data link（Ethernet / Wi-Fi，frame，MAC address，bridge / ARP）；L1 Physical（cable / fiber / radio，bit）](images/ch11/osi-layers.svg){ width="100%" }

- **送出去時由上往下**：每往下一層，就在前面加上這一層的header，例如L4加port、L3加IP address、L2加MAC address。
- **收到時由下往上**：每一層拆掉自己的header，再交給上一層。

![Ethernet frame的結構：MAC header（dst MAC、src MAC、EtherType）、IP header（src IP、dst IP、protocol）、TCP header（src port、dst port）、data（payload，例如HTTP request），最後是FCS（CRC）。TCP header加data是segment（L4），再加IP header是packet（L3），整個再加MAC header和FCS是frame（L2）](images/ch11/ethernet-frame.svg){ width="100%" }

### 🗄️ 2. 網路設備：network adapter、switch、router

#### 🧰 三種設備

![三種網路設備的3D圖示：network adapter（NIC，OS裡看到的是network interface）是一張插在機器裡的卡，金屬擋板上露出RJ45接口；switch是機架型設備，正面有很多RJ45接口和SFP插槽；router（default gateway）比較薄，正面有console、USB和幾個RJ45接口](images/ch11/network-devices.svg){ width="75%" }

- **① network interface/adapter（NIC）**：**L1/L2設備，把Node接到網路上的硬體**。同一個東西，從兩個角度看，叫法不同：
  - **network adapter**：硬體那張卡，出廠就有一個MAC address，沒有IP address。
  - **network interface**：OS視角看到的，例如`eth0`。OS會為interface設置IP address（***L3的IP address**屬於OS的network stack，不屬於NIC*）。
- **② switch**：**L2設備，照目的MAC address轉發frame**。switch有很多個port。它用MAC table記錄每個MAC address在哪個port後面。
- **③ router**：**L3設備，連接不同的subnet**。它用**routing table**決定packet下一步交給誰（**next hop**）。subnet裡的機器把它設成**default gateway**。

#### 📮 packet怎麼送

看目的IP和自己**在不在同一個subnet**：

- **同一個subnet：經過switch，只看MAC address**：先用ARP查出對方的MAC address，dst MAC填對方的。switch查MAC table轉發，***switch不看IP address***。
- **不同subnet：交給router，一段一段送**：dst MAC填default gateway（router）的MAC address，dst IP還是最終的目的地。router查routing table找到next hop，***把dst MAC換成next hop的MAC address***，再送出去。每經過一台router就換一次MAC，dst IP全程不變。

#### 🧩 虛擬版本

container和VM用的是這些設備的虛擬版本：

| 實體設備           | 虛擬版本                 | 本章                                                  |
| ------------------ | ------------------------ | ----------------------------------------------------- |
| ① network adapter | veth pair                | [veth pair和bridge](#-1-兩個基本元件veth-pair和bridge) |
| ② switch          | Linux bridge             | [veth pair和bridge](#-1-兩個基本元件veth-pair和bridge) |
| ③ router          | 打開`ip_forward`的host | [連到host和其他機器](#-3-連到host和其他機器)           |

#### 🏠 例子：At home subnet

![家裡的網路：Internet接到router，router裡有firewall和NAT，對外的IP是203.0.113.5，對內的IP是10.0.0.1。router接到subnet 10.0.0.0/24裡的switch，switch內建Wi-Fi AP；desktop（10.0.0.44）用網路線接到switch，laptop（10.0.0.87）和phone（10.0.0.145）用Wi-Fi連上](images/ch11/home-network.svg){ width="90%" }

- **subnet裡互傳**：desktop、laptop、phone都在`10.0.0.0/24`裡，desktop用網路線、laptop和phone用Wi-Fi接到switch。它們之間互傳，***經過switch就到了，不經過router***。
- **router是default gateway**：要連到Internet時，目的IP不在這個subnet裡，packet就交給default gateway，也就是router對內的IP `10.0.0.1`。
- **firewall**：router上的規則，決定哪些packet可以進出，例如擋掉從Internet主動連進來的連線。
- **NAT**（Network Address Translation）：`10.0.0.x`是只在subnet裡有效的private IP，Internet上不認得。router把packet的source IP換成自己對外的IP `203.0.113.5`再送出去，回來的packet再換回原本的`10.0.0.x`。所以在Internet上看起來，***整個subnet只有一個IP***。一個public IP能對應到多個內部地址，是因為**router連port一起換**，再用一張**NAT table**記下每一組的對應。假設desktop和laptop同時連同一個網站，NAT table見下表。

| 內部（source）<span class="in-bullet"></span> | 換成（source）        | 回來時查表換回         |
| --------------------------------------------- | --------------------- | ---------------------- |
| `10.0.0.44:51000`                           | `203.0.113.5:40001` | → `10.0.0.44:51000` |
| `10.0.0.87:51000`                           | `203.0.113.5:40002` | → `10.0.0.87:51000` |

> [!NOTE]
> - **At home**：「router」通常是一台機器包辦router、switch、Wi-Fi AP、firewall和NAT。圖裡分開畫，是為了看清楚每個角色。
> - **企業和資料中心**：正好相反，每個角色用專門的設備，而且有多台備援：edge router（接ISP）、firewall+NAT、分層的switch（core、distribution、access）、Wi-Fi AP和管理它們的WLAN controller、load balancer等。
> - **cloud**：全部變成軟體，例如route table、NAT gateway、security group。

### 🔌 3. Network stack：5個組成部分

每個container都有自己的[network namespace](chap-1-container-namespace-cgroups.md#namespace)。**每一個network ns中，都有一套獨立的network stack：**

- **① ports（sockets）**：每個network ns有自己的一整套port（`0`～`65535`）和socket，所以***兩個container都可以各自listen自己ns中的`80`，不會衝突***。
- **② protocol stack的設定**：kernel怎麼處理這個ns裡的IPv4 / IPv6 packet，由一組flag和parameter決定，放在`/proc/sys/net`，用`sysctl`看和改。例如`ip_forward`決定***收到不是給自己的packet時，要不要轉發出去***（也就是要不要當router）。
- **③ routing table**：決定packet從哪個interface出去、交給誰。
- **④ iptables / nftables規則**：也就是firewall rules。kernel的netfilter在packet經過時執行的規則，例如NAT、過濾，見[iptables和netfilter](#-4-iptables和netfilter)。
- **⑤ network interface**：例如`eth0`和loopback `lo`（`127.0.0.1`），各自有IP和MAC address（`lo`沒有MAC address）。

這5個部分合起來，就是一個process發出、接收網路request的整套環境。一個packet送出去時，依序經過①③④⑤；②是管整套stack的設定，不是packet經過的一站：

![network namespace裡的network stack，旁邊是protocol stack的設定（/proc/sys/net，例如ip_forward）。照packet送出去的順序：process（例如nginx）呼叫send()把資料寫進socket（port 80），先查routing table決定從哪個interface出去、交給誰，再經過kernel netfilter的iptables / nftables規則（NAT、過濾），最後給自己的packet走lo（127.0.0.1），給別人的packet走eth0（有IP和MAC address），從eth0經過veth pair送到外面](images/ch11/network-stack.svg){ width="60%" }

> [!NOTE]
> 🧭 **怎麼看routing table**<a id="routing-table"></a>
>
> 用`ip route`看。直接執行看到的是目前所在的network namespace（通常是host）的routing table；加上`-n mynamespace`，看的是network namespace `mynamespace`的：
>
> ```bash
> ip -n mynamespace route                         # 看network namespace mynamespace的routing table
> # → default via 10.10.0.1 dev eth0
> #   10.10.0.0/24 dev eth0 proto kernel scope link src 10.10.0.11
> #   192.168.50.0/24 via 10.10.0.254 dev eth0
> ```
>
> 每一行是一條**route**：***目的IP符合左邊的範圍，就照右邊的方式送***。
>
> - **`10.10.0.0/24 dev eth0 proto kernel scope link src 10.10.0.11`**：目的IP在**CIDR** `10.10.0.0/24`範圍（`10.10.0.0`～`10.10.0.255`）裡的packet，從device `eth0`送出去。
>   - **`proto kernel`**：這條route是kernel自動加的：給`eth0`設IP `10.10.0.11/24`時，kernel從`/24`知道subnet範圍，就自動加上這一條。
>   - **`scope link`**：kernel在這條route上標記「目的地就在這條link上（同一個subnet）」，所以***不需要`via`，直接送給對方***。送之前先用[ARP](#-2-packet怎麼走同一台host上的兩個container)查出對方的MAC address。
>   - **`src 10.10.0.11`**：走這條route送出去時，source IP用`10.10.0.11`。
> - **`192.168.50.0/24 via 10.10.0.254 dev eth0`**：目的IP在`192.168.50.0/24`裡的packet，交給next hop `10.10.0.254`，從`eth0`送出去。
>   - **`via 10.10.0.254`**：next hop的IP，通常是另一個router。***next hop必須在同一個subnet裡，直接連得到***。
> - **`default via 10.10.0.1 dev eth0`**：其他route都不符合時走這一條，***交給gateway `10.10.0.1`***再往下轉。這一條kernel不會自動加，需要動手添加。

### 🚦 4. iptables和netfilter

Network stack的第④項是**iptables / nftables規則**。container連到外面時的SNAT、kube-proxy把Service IP轉到Pod、NetworkPolicy擋流量、Istio把流量導到Envoy，***都是在寫這種規則***。

- **netfilter**：kernel裡的一組**hook**。packet經過network stack的固定位置時，kernel就照規則處理它，例如放行、丟掉、改IP。
- **iptables / nftables**：在user space寫規則的工具，規則最後都交給kernel的netfilter執行。***現在的主流是nftables***；很多Linux發行版的`iptables`指令，底下用的其實也是nftables（`iptables-nft`）。

#### 🪝 5個hook點

**netfilter**在network stack上有5個hook，packet經過時就執行掛在上面的規則：

![netfilter的5個hook點。packet進來先經過PREROUTING（nat表，DNAT），再查routing table決定給本機還是轉送：給本機的經過INPUT（filter）交給本機的process，例如nginx；轉送的經過FORWARD（filter），再經過POSTROUTING（nat表，SNAT / MASQUERADE）出去。本機的process送出去的packet經過OUTPUT（nat、filter），再經過POSTROUTING出去](images/ch11/netfilter-hooks.svg){ width="90%" }

- **PREROUTING**：packet剛進來、還沒查routing table。***要改目的IP（DNAT）就在這裡***，改了之後才查routing table，packet才會被送到新的目的地。
- **INPUT**：查完routing table，確定是送給本機process的packet。***要擋掉連到本機的連線（filter）就在這裡***，例如只開放22 port。
- **FORWARD**：查完routing table，確定是要轉送出去的packet，例如送進container。***要擋掉轉送的流量（filter）就在這裡***，例如NetworkPolicy。
- **OUTPUT**：本機process送出去的packet。***本機自己送出的packet，要擋或要改目的IP就在這裡***，例如Node上的process連Service IP時，kube-proxy在這裡做DNAT。
- **POSTROUTING**：查完routing table、packet快要出去。***要改source IP（SNAT）就在這裡***。

packet照它要去哪裡，會經過不同的hook：

| packet從哪來、到哪去                            | 經過的hook                           |
| ----------------------------------------------- | ------------------------------------ |
| **外面進來、送給本機的process**           | PREROUTING → INPUT                  |
| **外面進來、轉送出去**，例如送進container | PREROUTING → FORWARD → POSTROUTING |
| **本機的process送出去**                   | OUTPUT → POSTROUTING                |

> [!NOTE]
> 圖上「寫規則」的虛線只連到PREROUTING，是因為例子是`-A PREROUTING`。***`iptables`可以把規則寫進任何一個橘色的hook***：`-t`選table，`-A`選hook，例如`iptables -A INPUT …`、`iptables -t nat -A POSTROUTING …`。

#### 📋 table、chain、rule、target

- **target**：**處理動作**；符合rule的條件時做什麼，常見的見下表。

| target<span class="in-bullet"></span> | 做什麼                                             | Kubernetes裡的例子                                                                                   |
| ------------------------------------- | -------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| **ACCEPT / DROP**               | 放行 / 丟掉                                        | NetworkPolicy（CNI plugin寫的）                                                                      |
| **DNAT**                        | 改destination IP                                  | kube-proxy把Service IP換成某個Pod的IP                                                                |
| **SNAT / MASQUERADE**           | 改source IP；MASQUERADE自動用出去那張interface的IP | container連到外面，見[連到host和其他機器](#-3-連到host和其他機器)                                     |
| **REDIRECT**                    | 導到本機的某個port                                 | Istio把流量導到Envoy，見[Envoy怎麼接管Pod的流量](chap-6-declarative-api.md#-2-envoy怎麼接管pod的流量) |

- **rule**：**條件 + target**，意思是「如果packet長這樣，就這樣處理」。常用的條件參數，見下面的「iptables的常用命令」。

![一條iptables rule的組成：-d 10.96.152.22（目的IP）、-p tcp（protocol）、--dport 8080（目的port）是條件（match），全部符合才算符合，沒寫條件就是每個packet都符合；-j DNAT --to-destination 10.244.0.14:8080是target（-j），符合時把目的地改成這個Pod](images/ch11/iptables-rule-parts.svg){ width="100%" .in-bullet }

- **chain**：**一串rules**。***每個table在它用到的每個hook上，各有一條***，名字和hook一樣。
- **table**：**rules照用途分組**。
  - table一共有5個，每個table只在某幾個hook上有chain。***同一個hook上有好幾個table時，照raw → mangle → nat → filter → security的順序執行***，見下圖。

![iptables的5個table在哪些hook上有chain，每個勾是一條內建chain。欄是5個hook：PREROUTING、INPUT、FORWARD、OUTPUT、POSTROUTING；列照執行順序由上往下：raw（標記不追蹤conntrack）在PREROUTING、OUTPUT；mangle（改packet的mark、TOS、TTL）5個hook都有；nat（改IP / port，DNAT、SNAT）在PREROUTING、INPUT、OUTPUT、POSTROUTING；filter（放行 / 丟掉）在INPUT、FORWARD、OUTPUT；security（SELinux標籤）在INPUT、FORWARD、OUTPUT。右邊的箭頭表示同一個hook上由上往下執行](images/ch11/iptables-tables-chains.svg){ width="100%" .in-bullet }

整個iptables可以用機場安檢來比喻：

- **hook是檢查站**：機場有5個固定的檢查站，比如：入口大門，轉機通道，登機口等等。packet就是旅客，走哪條路線，就經過哪幾個檢查站。
- **table是部門**：每個部門管一種事，例如：`filter`管理行李人員安檢，`nat`管轉機。
- **chain是某個部門放在某個檢查站的一張list**：同一個檢查站hook上，每個部門各放一張list of chains，旅客照raw → mangle → nat → filter → security的順序一張一張走過
- **rule是清單的一行**：一個行動，比如「目的地是A的，改成B」。

#### 🔗 conntrack：NAT只做第一個packet

***第一個packet負責「做決定」，後面的packet只要「照決定做」***。

netfilter用**conntrack**記錄每條connection。***NAT只在connection的第一個packet比對rule***，之後同一條connection的packet直接照記錄改；回覆的packet會自動改回來。*所以container連出去、Service轉到Pod，回覆都找得到路回來，不用另外寫反方向的rule。*

![conntrack的作用：client laptop（10.0.0.87）經過做NAT的router（Linux，對內10.0.0.1、對外203.0.113.5）連到server網站（198.51.100.7）。router裡分成nat table（rule清單）和conntrack（connection記錄）兩條直線。① SYN（第一個packet）10.0.0.87:51000 → 198.51.100.7:443：在nat table比對rule、符合MASQUERADE，寫入conntrack新增一筆記錄「src換成203.0.113.5:40001」，送出去的src改成203.0.113.5:40001。② SYN-ACK（回覆）198.51.100.7:443 → 203.0.113.5:40001：在conntrack查到記錄，dst改回10.0.0.87:51000，nat table略過、不比對rule。③ ACK、data（之後的packet）：nat table略過、不比對rule，在conntrack查到記錄，src照樣換成203.0.113.5:40001](images/ch11/conntrack.svg){ width="100%" }

#### 🔍 查規則

```bash
iptables -t nat -L -n -v      # 列出nat表的rule和命中次數
iptables-save                 # 輸出全部rule
nft list ruleset              # nftables的全部規則
conntrack -L                  # 目前的connection記錄
```

> [!NOTE]
> 🛠️ **iptables的常用命令**
>
> ```bash
> iptables -t nat -L -n -v --line-numbers        # 看nat表：-n不轉名字、-v命中次數、加編號
> iptables -S FORWARD                            # 看FORWARD：用寫規則的參數格式列出
> iptables -A INPUT -p tcp --dport 22 -j ACCEPT  # -A：加在chain的最後
> iptables -I INPUT 1 -s 203.0.113.9 -j DROP     # -I：插在第1條，最先比對
> iptables -D INPUT 1                            # -D：刪掉第1條
> iptables -P FORWARD DROP                       # -P：設定chain的default policy
> iptables -F INPUT                              # -F：清空整條chain，小心使用
> ```
>
> 規則的條件和動作用這些參數組合：
>
> | 參數                          | 意思                                                                                     |
> | ----------------------------- | ---------------------------------------------------------------------------------------- |
> | **`-t`**              | 選table，不寫就是`filter`                                                              |
> | **`-s` / `-d`**     | source / destination IP，可以寫CIDR；前面加`!`表示「不是」，例如`! -d 10.244.0.0/16` |
> | **`-p`、`--dport`** | protocol、目的port，例如`-p tcp --dport 80`                                            |
> | **`-i` / `-o`**     | 從哪個interface進來 / 從哪個interface出去                                                |
> | **`-j`**              | 符合時做什麼（target），例如`ACCEPT`、`DROP`、`DNAT`、`MASQUERADE`               |
>
> - **`-A`和`-I`的差別很重要**：rule從上往下比對、碰到第一條符合的就執行。要「先擋掉某個IP」，要用`-I`插在前面；用`-A`加在後面的話，前面已經ACCEPT的packet根本比對不到它。
> - **規則不會自動保存**：重開機就消失。要保存，用`iptables-save`存成檔案，開機時用`iptables-restore`載回來。

> [!IMPORTANT]
> 在Kubernetes的Node上，***iptables規則大多是kube-proxy和CNI plugin寫的***，它們會定期重寫。手動改的規則可能被蓋掉，也可能讓Service、Pod網路壞掉，平常只用來查看和debug。

## 單機的container網路

*一個被network namespace隔離的container，怎麼和同一台host上的其他container、host本身溝通？*

### 🧵 1. 兩個基本元件：veth pair和bridge

**被network namespace隔離起來的network stack，要怎麼和外面連起來**？把每個container想成一台獨立的電腦：兩台電腦用一條網路線直接接；很多台電腦，就要都接到一台switch上。Linux裡對應的兩個虛擬設備：

- **veth pair**：**成對建立的兩張虛擬網卡**。從一張送出的packet，會直接從另一張出來，即使兩端在不同的network namespace裡。所以***veth pair常被用來連接兩個network namespace***。（Note：**veth==virtual Ethernet**）<span class="analogy">比喻：一條網路線</span>
- **bridge**：**虛擬switch（L2 data link layer）**。veth pair的一張放進container當`eth0`，另一張（例如`veth-c1`）留在host上插到bridge。***虛擬網卡插到bridge上，就變成bridge的一個port***：*收到的packet不再交給host的network stack（routing table、iptables），而是直接交給bridge。bridge用**FDB**（forwarding database）記錄每個MAC address在哪個port後面*，照目的MAC address轉發。<span class="analogy">比喻：一台switch</span>

![veth pair和bridge怎麼接起來：host上有兩個network namespace c1、c2，各有一個eth0（10.10.0.11、10.10.0.12）。每個eth0是一條veth pair的一端，另一端veth-c1、veth-c2留在host上，接到bridge br0上，成為br0的port。br0是虛擬switch，用FDB記錄MAC address在哪個port後面](images/ch11/veth-bridge.svg){ width="55%" }

Kubernetes裡，Flannel和`bridge` CNI plugin在每台Node上建的bridge叫`cni0`，[Pod的pause container圖](chap-4-container-orchestration-pod.md#pod的implementationpause-container)畫的就是這個接法。

> [!TIP]
> container也可以不要自己的network namespace，直接用host的。Kubernetes裡的寫法是[`hostNetwork: true`](chap-4-container-orchestration-pod.md#hostnetworkhostpidhostipc共用host的namespace)：
>
> - **好處**：少了一層轉發，效能好，設定也簡單。
> - **壞處**：所有Pod共用host的port，***兩個Pod都要listen 80就會衝突***，也沒有網路隔離。
> - **誰在用**：[control plane的Static Pod](chap-3-kubernetes-architecture-operations.md#static-pod)、kube-proxy、CNI plugin自己的agent。它們都比Pod網路更早啟動，或者本來就要設定host的網路。

> [!NOTE]
> 🧪 **DIY：用ip netns接兩個「container」**
>
> `ip`**是Linux上查看、設定網路的標準指令**，來自iproute2 pkg，大部分的Linux distro都已經裝好。它依照要管的東西分成幾個子指令：
>
> | 子指令       | 做什麼                                | 下面用到的例子                                         |
> | ------------ | ------------------------------------- | ------------------------------------------------------ |
> | `ip link`  | 建立、設定network interface           | `ip link add br0 type bridge`：建bridge              |
> | `ip addr`  | 設定interface上的IP                   | `ip addr add 10.10.0.1/24 dev br0`                   |
> | `ip route` | 查看、設定routing table               | `ip netns exec c1 ip route`：看`c1`的routing table |
> | `ip neigh` | 查看ARP表：IP → MAC address          | `ip netns exec c1 ip neigh`                          |
> | `ip netns` | 建立network namespace、在裡面執行指令 | `ip netns exec c1 <指令>`：在`c1`裡執行任何指令    |
>
> **為了理解container的網路怎麼接起來，下面用`ip`指令把[veth pair和bridge的圖](#-1-兩個基本元件veth-pair和bridge)實際接一次**，名字和IP都和圖一樣。Kubernetes裡做這件事的，是container runtime呼叫的[CNI plugin](#kubernetes網路模型和cni)：它不執行`ip`指令，而是和`ip`一樣，透過**netlink**直接請kernel建立這些設備，原理相同。在任一台Linux機器上用root執行，分3步：
>
> 1. [Step 1](#step-1建bridge)：建bridge `br0`，當作switch。
> 2. [Step 2](#step-2建兩個container接到bridge上)：建兩個network namespace `c1`、`c2`當作兩個container，用veth pair接到`br0`上。
> 3. [Step 3](#step-3從c1-ping-c2確認接通了)：從`c1` ping `c2`，再看routing table、ARP表和bridge。
>
> #### Step 1：建bridge
>
> <!-- hl: 1 -->
>
> ```bash
> ip link add br0 type bridge                     # 建bridge，當作switch
> ip addr add 10.10.0.1/24 dev br0                # bridge的IP，也是container的gateway
> ip link set br0 up                              # 啟用bridge：新建的interface預設是down，要up才能收送packet
> ```
>
> #### Step 2：建兩個container，接到bridge上
>
> <!-- hl: 3 4 -->
>
> ```bash
> for n in 1 2; do                                # 每一輪$n是index variable。 比如第一次loop c$N==c1
>   ip netns add c$n                              # 建network namespace
>   ip link add veth-c$n type veth peer name eth0 netns c$n
>                                                 # veth pair：veth-c$n留在host，eth0放進c$n
>   ip link set veth-c$n master br0               # host這端接到bridge上
>   ip link set veth-c$n up                       # 啟用host這端
>   ip -n c$n addr add 10.10.0.1$n/24 dev eth0    # 設定IP：c1是10.10.0.11，c2是10.10.0.12
>                                                 # kernel自動加上route：10.10.0.0/24從eth0直接送
>   ip -n c$n link set eth0 up                    # 啟用container這端
>   ip -n c$n link set lo up                      # 啟用loopback：新的network namespace裡lo也是down
>   ip -n c$n route add default via 10.10.0.1     # 設定routing table：其他IP都交給gateway 10.10.0.1（br0）
> done                                            # loop結束：c1、c2都接到br0上了
> ```
>
> #### Step 3：從c1 ping c2，確認接通了
>
> ```bash
> ip netns exec c1 ping -c 2 10.10.0.12           # 在c1裡ping c2，送2個packet
> # → 64 bytes from 10.10.0.12: seq=0 ttl=64 time=0.063 ms
> #   64 bytes from 10.10.0.12: seq=1 ttl=64 time=0.041 ms
> ```
>
> 看`c1`的routing table、ARP表，以及host上的bridge：
>
> ```bash
> ip netns exec c1 ip route                       # c1的routing table
> # → default via 10.10.0.1 dev eth0
> #   10.10.0.0/24 dev eth0 proto kernel scope link src 10.10.0.11
>
> ip netns exec c1 ip neigh                       # ARP表：IP → MAC address
> # → 10.10.0.12 dev eth0 lladdr 26:88:93:e4:cd:ae REACHABLE
>
> bridge link                                     # 接在bridge上的port
> # → 13: veth-c1@eth0: ... master br0 state forwarding
> #   14: veth-c2@eth0: ... master br0 state forwarding
>
> bridge fdb show br br0 | grep -v permanent      # bridge學到的MAC address
> # → c2:25:db:53:35:dc dev veth-c1 master br0
> #   26:88:93:e4:cd:ae dev veth-c2 master br0
> ```
>
> - **`10.10.0.0/24 dev eth0`**：同一個subnet的IP，從`eth0`直接送，不經過gateway。
> - **`ip neigh`**：`c1`已經知道`10.10.0.12`的MAC address，也就是`c2`的`eth0`。
> - **FDB**：`26:88:…`這個MAC address在`veth-c2`後面，送給`c2`的packet，bridge只轉給`veth-c2`這個port。
>
> 做完後清掉：
>
> ```bash
> ip netns del c1                                 # 刪掉c1，裡面的eth0和它的veth pair一起刪掉
> ip netns del c2                                 # 刪掉c2，同上
> ip link del br0                                 # 刪掉bridge
> ```

### 📦 2. Packet怎麼走：同一台host上的兩個container

`c1`執行`ping 10.10.0.12`時：

![同一台host上的兩個container怎麼互通。host上有三個network namespace c1（eth0 10.10.0.11）、c2（eth0 10.10.0.12）和c3（eth0 10.10.0.13），各用一條veth pair接到bridge br0的port veth-c1、veth-c2、veth-c3。① c1查routing table，10.10.0.0/24 dev eth0，同一個subnet直接從eth0送；② c1發ARP broadcast問誰是10.10.0.12；③ bridge把ARP轉給其他所有port，c2和c3都收到，c3發現問的不是自己就丟掉，bridge在FDB記下c1的MAC在veth-c1；④ c2回ARP reply：10.10.0.12是我，bridge在FDB記下c2的MAC在veth-c2；⑤ c1送出ICMP，目的MAC填c2的eth0；⑥ bridge查FDB，只轉給veth-c2，送進c2，不會送到c3。ARP的箭頭和步驟文字是綠色、ICMP是粉紅色](images/ch11/same-node-bridge.svg){ width="80%" }

| 步驟 | 在哪裡             | 發生什麼                                                                                                       |
| ---- | ------------------ | -------------------------------------------------------------------------------------------------------------- |
| ①   | c1                 | 查[routing table](#routing-table)：`10.10.0.12`在同一個subnet，***直接從`eth0`送***，不經過gateway  |
| ②   | c1 → bridge       | 發**ARP**（Address Resolution Protocol，用IP問MAC address）**broadcast**：「誰是`10.10.0.12`？」 |
| ③   | bridge → c2、c3   | broadcast轉給***所有其他port***；c3發現問的不是自己，就丟掉。FDB記下c1的MAC在`veth-c1`               |
| ④   | c2 → bridge → c1 | c2回**ARP reply**：「`10.10.0.12`是我」。bridge查FDB，只轉給`veth-c1`；FDB記下c2的MAC在`veth-c2`   |
| ⑤   | c1 → bridge       | 送**ICMP**（ping）：目的MAC填c2的`eth0`                                                                |
| ⑥   | bridge → c2       | 查FDB，***只轉給`veth-c2`***，送進c2；c3收不到。c2回覆的pong照同樣的路回去                           |

要看packet實際經過哪裡，可以在host上對某一端抓包：`tcpdump -n -i veth-c2`。

### 🌐 3. 連到host和其他機器

- **host → container**：`ip addr add 10.10.0.1/24 dev br0`的同時，host自動多了一條`10.10.0.0/24 dev br0`的route，所以host直接ping `10.10.0.12`就會經過bridge進到`c2`。
- **container → 其他機器**：目的IP不在`10.10.0.0/24`裡，就走default route，交給gateway `10.10.0.1`（`br0`），packet進到host的network stack，再照host的routing table從host的`eth0`出去。還要兩個設定：
  - **`net.ipv4.ip_forward=1`**：允許host轉發不是給自己的packet。
  - **SNAT**：外面的網路不認識`10.10.0.0/24`，回覆找不到路回來。所以出去前把source IP換成host的IP：`iptables -t nat -A POSTROUTING -s 10.10.0.0/24 ! -o br0 -j MASQUERADE`。

container連不到外面時，照這個順序查：ping得到bridge的IP嗎 → container和host的routing table對嗎 → `ip_forward`開了嗎 → NAT規則在嗎。

### 🚧 4. 問題：跨host的container連不到

上面的bridge只存在這一台host上。另一台host也照同樣的方式建bridge時：

- **subnet可能重複**：每台host都自己決定container的subnet，兩台都用`10.10.0.0/24`，IP就重複了。
- **沒有人知道怎麼走**：就算subnet不重複，host A也不知道`10.10.1.0/24`在host B後面，底下的physical network更不知道。

所以跨host的container網路要解決兩件事：***①cluster-wide IP allocation：每台Node一段不重複的subnet；②讓packet找到目的IP所在的Node***。第②件有兩種做法：把packet包起來，在原本的網路上再疊一層網路（**overlay**）；或者讓host、router知道每段subnet在哪台Node（**路由**）。見[跨Node的Pod網路](#跨node的pod網路)。

> [!TIP]
> 💡 **一句話總結**
>
> container有自己的network namespace，靠***veth pair***把`eth0`接到host上的***bridge***：同一台host的container經過bridge在L2直接互通，連到外面時經過host轉發、SNAT。跨host時，每台host的bridge互不相干，要靠overlay或路由接起來。

## 跨Node的Pod網路

## Kubernetes網路模型和CNI

### 🔧 1. CNI（Container Network Interface）

**CNI**是CNCF的project，由三部分組成：

![CNI的三部分怎麼合作：container runtime（containerd、CRI-O）讀/etc/cni/net.d/10-mynet.conflist這個network config，用② libcni執行/opt/cni/bin裡的plugin binary。① specification規定怎麼呼叫：用env vars傳CNI_COMMAND=ADD（DEL、CHECK…）、CNI_NETNS、CNI_IFNAME=eth0，用stdin傳network config（JSON），plugin再從stdout回傳result JSON（IP、route、interface）。/opt/cni/bin裡有③ 官方plugins（bridge、host-local、loopback）和照spec implement的第三方plugin（calico、flannel、cilium-cni），寫plugin用的lib是② skel](images/ch11/cni-parts.svg){ width="100%" }

- **specification**：規定container runtime怎麼呼叫plugin。runtime***直接執行plugin的binary***，用env vars傳指令（`CNI_COMMAND=ADD`、`DEL`、`CHECK`…）和network namespace的路徑，用stdin傳network config（JSON），plugin再從stdout回傳結果（IP、route）。***spec是vendor-neutral的***，任何廠商都能照它寫plugin。
- **libs**：Go libs。container runtime用**libcni**讀`/etc/cni/net.d/`的config、執行plugin；寫plugin用**skel**處理env vars和stdin。
- **plugins**：官方提供的一組基本plugin，放在`/opt/cni/bin`，例如`bridge`、`host-local`（allocate IP）、`loopback`。Flannel、Calico、Cilium這類第三方plugin也都照這份spec implement。

***CNI只負責container的網路連線***：container建立時，接上網路、allocate IP；container刪除時，把allocate出去的資源收回來。Service、NetworkPolicy不在CNI spec的範圍裡。

在Kubernetes裡，***CNI plugin不是kubelet直接呼叫的***：kubelet透過CRI交給[container runtime](chap-10-container-runtime.md)（containerd或CRI-O），由runtime呼叫CNI plugin。

## Service和kube-proxy

## DNS

## 從cluster外面連進來

## Ingress和Gateway API

## NetworkPolicy

## Service除錯

## 思考題
