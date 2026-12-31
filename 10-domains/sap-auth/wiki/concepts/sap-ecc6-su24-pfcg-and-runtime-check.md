---
title: SAP ECC6 SU24 桥梁、PFCG 建模与运行时校验
aliases: [SU24 Check Indicator, PFCG Derived Role, AUTHORITY-CHECK Runtime, SU24与PFCG及运行时权限联动]
domain: sap-auth
type: concept
truth: draft
corroboration: single
sources: ["SAP NetWeaver 7.40 Official Docs - SU24 / PFCG / Authorization Checks", "ABAP Keyword Documentation - AUTHORITY-CHECK", "SAP Note 314513 (待复核)"]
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

# SAP ECC6 SU24 桥梁、PFCG 建模与运行时校验

> `SU24` 一端通过默认建议值驱动 `PFCG` 自动化建模、消除手工僵尸权限，另一端通过检查开关动态裁剪运行时 `AUTHORITY-CHECK`，最终由内存 User Buffer 按“单实例内 AND、多实例间 OR”给出判定结果。

## 核心运转机制 (How)

### 1. `SU25` / `SU24` 双向桥梁
- **初始化（`SU25`）**：将 SAP 出厂默认表 `USOBX`/`USOBT` 拷贝至客户可维护表 `USOBX_C`/`USOBT_C` [extracted]。
- **两套解耦维度（`SU24`）**：
  - **Check Indicator（`USOBX_C`）**：控制运行时查不查（`Check` / `Do not check`），生效前提是系统参数 `auth/no_check_in_some_cases = Y` [extracted]。
  - **Default Status（`USOBT_C`）**：控制 `PFCG` 引入事务码时拉不拉对象（`Yes` 带初值拉取；`Yes, Without Values` 拉入空壳黄灯实例强制手工填值；`No` 不自动拉取）[extracted]。

### 2. `PFCG` Merge 四态与派生角色建模
- **Merge 清理规则**：菜单删除某 T-Code 后，`Standard` 与 `Maintained` 状态对象会被自动清理；`Changed`（改写 `SU24` 默认值或绕过弹窗改组织值）与 `Manual`（手工插入对象）**永不自动清理** [extracted]。
- **派生角色（Derived Role）**：单向继承主角色（Master Role）的菜单与功能权限（批量同步程序 `SUPRN_REGENERATE_DEPENDENT`），主角色通常不直接分配给业务用户；组织层级字段（`AGR_1252`，如 `$WERKS`、`$BUKRS`）仅首次同步拷贝，维护后主角色推送不会覆盖（SAP Note 314513），用户分配各自独立 [extracted]。
- **自定义组织层级（NW 7.40）**：`SU20` 自建字段默认不是组织层级，需运行 `PFCG_ORGFIELD_CREATE` 写入跨 Client 表 `USORG`（事务码 `SUPO` 仅适用于 NW 7.50 SP09+）[extracted]。

### 3. 运行时三道鉴权关卡

```mermaid
flowchart LR
  G1["关卡 1: 内核入口门禁<br/>TSTC + S_TCODE (不可关)<br/>SE93 / TSTCA"] --> G2["关卡 2: SU24 开关<br/>按当前 T-Code 查 USOBX_C<br/>Do not check → RC=0"]
  G2 --> G3["关卡 3: User Buffer<br/>单实例内 AND / 多实例间 OR<br/>sy-subrc = 0 / 4 / 12 / 40"]
  G3 --> G4["业务代码兜底<br/>IF sy-subrc <> 0"]
```

1. **内核入口门禁（代码未加载）**：核对 `TSTC` 后强制查 **`S_TCODE`**（不可关闭），再查 `SE93` 绑定的附加对象（表 `TSTCA`，受 `SU24` 开关控制）；非 T-Code 入口分别查 `S_PROGRAM`（报表）、`S_RFC`（远程接口）及 `S_TABU_DIS`/`S_TABU_NAM`（通用查表）[extracted]。
2. **代码查 `SU24` 开关**：执行 `AUTHORITY-CHECK` 时，若 `auth/no_check_in_some_cases = Y`，内核先按**当前事务码上下文**查 `USOBX_C`，标为 `Do not check` 则直接跳过并置 `sy-subrc = 0` [extracted]。
3. **User Buffer 原子匹配与代码兜底**：
   - 遍历内存 User Buffer 中该对象的所有实例，严格遵循**“单实例内 AND（不可拆分），多实例间 OR（纯白名单并集，无 DENY）”**，语句中标 `DUMMY` 或省略的字段不查 [extracted]。
   - 返回码写入 `sy-subrc`：`0` 通过或被 `SU24` 跳过；`4` Buffer 有该对象但无单一实例同时满足全部字段；`12` Buffer 根本无该对象；`40` 使用 `FOR USER` 时用户名无效（`24` 自 Basis 6.20 起停用）[extracted]。
   - 内核**绝不自动中断程序**，阻断、置灰或静默过滤完全由后续 `IF sy-subrc <> 0` 决定 [extracted]。

## 设计权衡与边界条件 (Why & Limits)
- **为何拆分入口与代码校验**：敲 T-Code 瞬间未知业务单据归属哪家工厂/公司代码，因此入口控功能面、业务代码拿到单据属性后再控数据面 ^[inferred]。
- **Basis / HR 硬保护**：NetWeaver Basis 与 HR 类权限对象在 `SU24` 中受内核强保护，永远不可设为 `Do not check` [extracted]。
- **`SU24` 上下文边界**：`Do not check` 绑定当前事务码；同一底层 Function Module 换由其他 T-Code 或 RFC 调用时，校验将重新按新上下文触发 [extracted]。
- **跨 Client 变更风险**：运行 `PFCG_ORGFIELD_CREATE` 修改跨 Client 表 `USORG` 会波及同一 DEV 服务器下所有 Client [extracted]；目标 QAS 中 `auth/no_check_in_some_cases` 当前取值待实测确认 ^[ambiguous]。

## 关联
- [[sap-ecc6-auth-static-metamodel-and-tables|SAP ECC6 权限静态元模型与双表映射]] — 底层 `AGR_*` / `UST*` / `USRBF2` 存储与编译生效前提
- [[20-assets/sap-auth/sap-ecc6-auth-l1-l2-map.html|SAP ECC6 权限 L1+L2 全链路交互架构图]]
- [[10-domains/sap-auth/wiki/glossary|sap-auth glossary]]
- [[10-domains/sap-auth/progress|sap-auth progress]]
- [[10-domains/sap-auth/wiki/index|sap-auth MOC]]
