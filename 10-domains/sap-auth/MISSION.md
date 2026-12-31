# MISSION: sap-auth

## 学习目标
建立对 SAP ECC 6.0（ABAP 7.40）权限管理模型（静态元模型与双表映射、SU24 桥梁、PFCG 建模、运行时三道鉴权关卡、DEV → QAS 全链路实测与排障）的可验证理解，能独立设计最小权限角色并定位常见权限故障。

## 通关标准（费曼自测）
1. 不看资料画出从 `SU20`/`SU21` → `SU24` → `PFCG Save` → `Generate/SUPC` → `SU01/PFUD` → 重登载入 `User Buffer` 的完整链路，并标出每一步对应的核心底表。
2. 解释为什么 `PFCG` 保存不等于生效、`auth/new_buffering = 4` 不能刷新旧会话内存，以及为什么 `AUTHORITY-CHECK` 不跨实例拼凑字段。
3. 面对 `sy-subrc = 4` 与 `sy-subrc = 12`（及 `40`），能直接说出根因定位路径与最小权限修复手段（而非随意挂 `SAP_ALL`）。

## 约束
- 仅使用 L0/L1 公开权威文档与个人脱敏实验记录（**严禁引入内部主机、Client、真实账号、业务单据或 `D:\SAP Learn` 文件**）。
- 概念升级为 `truth: verified` 前，需 2 个独立公开来源交叉印证或标注 `authoritative_primary` 并经人工确认。
