---
title: SAP ECC6 权限静态元模型与双表映射
aliases: [SAP Authorization Metamodel, Profile & User Buffer, AGR vs UST Tables, SAP权限静态模型与双表映射]
domain: sap-auth
type: concept
truth: draft
corroboration: single
sources: ["SAP NetWeaver 7.40 Official Docs - Authorizations", "SAP Note 410993 (待复核)", "SAP KBA 2838243 (待复核)", "SAP KBA 3094674 (待复核)"]
source_version: "NW 7.40 / ECC 6.0"
reviewed: false
reviewed_by: ""
reviewed_at: ""
mastery: new
last_recall: ""
next_review: "2027-01-02"
attempts: 0
error_tags: []
updated: 2026-12-31
---

# SAP ECC6 权限静态元模型与双表映射

> SAP ECC 6.0 将“给人维护的角色源码（设计态）”与“给内核高频查表的配置文件及内存缓冲（运行态）”彻底分离，每次授权变更必须走完“保存 → 编译生成 → 用户对比 → 重登加载”四段同步链路。

## 核心运转机制 (How)

### 1. 五级静态装配结构（OOP 映射视角）
1. **权限字段（Authorization Field，`SU20` / 表 `AUTHX`）**：最小校验维度原子（如 `WERKS`、`ACTVT`），绑定数据字典 Data Element 继承类型与搜索帮助 [extracted]；类比 Java 字段类型 ^[inferred]。
2. **权限对象类（Authorization Object Class，`SU21` / 表 `TOBC`）**：纯逻辑分类文件夹，运行时无任何鉴权逻辑 [extracted]；类比 Java `package` ^[inferred]。
3. **权限对象（Authorization Object，`SU21` / 表 `TOBJ`、`TACTZ`）**：归属某对象类下，静态组合 1–10 个权限字段构成“组合锁”，含 `ACTVT` 时由全局表 `TACT` 与对象白名单表 `TACTZ` 约束合法动作码 [extracted]；类比 Java `class` ^[inferred]。
4. **权限实例（Authorization）与角色（Role，`PFCG`）**：在 `PFCG` 中为权限对象字段填入具体值/区间（`VON`–`BIS`）即形成实例；角色打包菜单、实例与组织层级 [extracted]。
5. **配置文件（Profile）与用户缓冲区（User Buffer）**：内核运行时不读角色表，仅读取编译后的 Profile 及登录加载至会话内存的 User Buffer [extracted]。

### 2. 四步动作与“设计态 → 运行态”双表同步流

```mermaid
flowchart LR
  S1["Step 1: PFCG Save<br/>AGR_DEFINE / AGR_1251 / 1252<br/>AGR_1016 (仅占位)"] -->|"Generate / SUPC"| S2["Step 2: 编译 Profile<br/>UST12 (实例值)<br/>UST10S (指针清单)"]
  S2 -->|"SU01 + PFUD"| S3["Step 3: 用户对比<br/>UST04 (≤312 Profile)<br/>USRBF2 (指针索引)"]
  S3 -->|"退出重登 / SU56"| S4["Step 4: 会话内存<br/>User Buffer"]
```

- **Step 1：`PFCG` 编辑并 Save**：仅写入设计态表 `AGR_DEFINE`、`AGR_TCODES`、`AGR_1251`（权限草稿值）、`AGR_1252`（组织层级值）；首次保存弹窗确认的 Profile 名仅在 `AGR_1016` 占位，内核无感知 [extracted]。
- **Step 2：`PFCG` 点击 Generate（或批量跑 `SUPC`）**：将 `AGR_1251/1252` 一次性编译写入运行态实例值表 **`UST12`**（同步 `USR12`）与 Profile 指针清单表 **`UST10S`**（存 `(OBJCT, AUTH)` 引用，同步 `USR10`），并回写 `AGR_1016` [extracted]。
- **Step 3：分配用户（`SU01`/`PFCG` → `AGR_USERS`）并执行 User Comparison（`PFUD`）**：按有效期（`FROM_DAT`/`TO_DAT`）将生效 Profile 写入 **`UST04`**，并在 `auth/new_buffering = 4` 时刷新数据库缓冲指针索引表 **`USRBF2`**（存 `BNAME, OBJCT, AUTH`）[extracted]。
- **Step 4：用户退出并重新登录（或 `SU56` 核验）**：内核依据 `USRBF2` 指针关联 `UST12` 真实字段值，加载进当前应用服务器的会话内存 **User Buffer** [extracted]。

### 3. Role、Profile 与 User 三者基数关系
- **单一/派生角色 → Profile（`1 : 1..N`，表 `AGR_1016`）**：正常 1:1 独占；单个 Profile 达到实例数上限时静默裂变出多个子 Profile [extracted]。
- **复合角色 → Profile（`1 : 0`，表 `AGR_AGRS`）**：复合角色仅为打包袋，自身不存权限值、不生成 Profile，且不可嵌套复合角色；分配给用户时展开其单一角色写入 `AGR_USERS` 并打 `COL_FLAG = 'X'` 标记 [extracted]。
- **User ↔ Role（`M : N`，表 `AGR_USERS`）** 与 **User ↔ Profile 旁路（`M : N`，表 `UST04`）**：无 Role 的历史特权 Profile（如 `SAP_ALL`，存于 `UST10C`/`UST10S`）可在 `SU01` Profiles 页签直写 `UST04`，仅查 `AGR_USERS` 会漏掉此类授权 [extracted]。

## 设计权衡与边界条件 (Why & Limits)
- **为何多套 Profile 与缓冲层**：历史兼容 R/3 时代 `SU02`/`SU03` 架构，同时以“配置异步编译成本”换取高并发业务下 `AUTHORITY-CHECK` 的微秒级内存查表性能 ^[inferred]。
- **NW 7.40 单用户 312 个 Profile 硬上限**：在 SAP_BASIS 7.50 SP00 之前（含 ECC 6.0 / NW 7.40），单用户 `UST04` 最多挂载 312 个 Profile，超限将在 `PFUD` 对比时被静默截断（SAP KBA 2838243）[extracted]。
- **单 Profile 实例数上限**：传统上限为 150 个权限实例（SAP Note 410993），高补丁/后续版本扩展至 170 个（KBA 3372901），具体阈值视当前系统 SP 补丁级别而定 ^[ambiguous]。
- **QAS 传输写入时机**：`PRGN_CUST` 开关 `PROFILE_TRANSPORT` 默认为 `YES`，开启且 DEV 已生成时，STMS 导入 QAS 瞬间同步落表 `UST10S`/`UST12`；若 QAS 实际配置为 `NO` 或漏生成，则需在 QAS 跑 `SUPC`（目标 QAS 实际参数值待核验）^[ambiguous]。
- **角色到期不自动断权**：内核不校验 `AGR_USERS` 有效期，必须定期跑 `PFUD` 才能将过期 Profile 从 `UST04` 清除 [extracted]。

## 交互式全链路架构图（需启用 `Embed HTML` 插件）

![[20-assets/sap-auth/sap-ecc6-auth-l1-l2-map.html|100%xfit-content]]

> 也可点击独立打开：[[20-assets/sap-auth/sap-ecc6-auth-l1-l2-map.html|SAP ECC6 权限 L1+L2 全链路交互架构图]]

## 关联
- [[sap-ecc6-su24-pfcg-and-runtime-check|SAP ECC6 SU24 桥梁、PFCG 建模与运行时校验]] — 承接本层静态数据，说明 `SU24` 驱动 `PFCG` 赋值与运行时查验 User Buffer 的联动机制
- [[10-domains/sap-auth/wiki/glossary|sap-auth glossary]]
- [[10-domains/sap-auth/progress|sap-auth progress]]
- [[10-domains/sap-auth/wiki/index|sap-auth MOC]]
