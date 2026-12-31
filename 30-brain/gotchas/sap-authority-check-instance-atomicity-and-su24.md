---
title: AUTHORITY-CHECK 实例原子性与 SU24 避坑法则
type: gotcha
domains: [sap-auth]
supersedes: 误以为 PFCG 手工插入对象会随菜单清理、派生角色可绕过 Org Levels 弹窗硬改，或跨角色字段值可拼凑通过校验
reviewed: false
updated: 2026-12-31
---

# AUTHORITY-CHECK 实例原子性与 SU24 避坑法则

- **误区/现象**: 权限配置中直接去 `PFCG` 手工插入权限对象、绕过弹窗修改派生角色组织值，或误以为不同角色的字段值可以跨实例拼凑通过校验。
- **根因/真相**:
  1. `AUTHORITY-CHECK` 遵循**单实例内 AND、多实例间 OR**，绝不跨实例拼凑；且内核不自动中断程序，全靠后续 `IF sy-subrc` 处置 [extracted]。
  2. `PFCG` 中 `Manual` / `Changed` 状态对象在删除菜单后 Merge 永不自动清理，易残留僵尸越权；派生角色绕过 Org Levels 弹窗硬改字段会变 `Changed` 并断开主角色同步 [extracted]。
- **判断/避坑法则**:
  1. **自研标准流程**：新 T-Code 必走 `SU24` 配置对象映射再入 `PFCG` 菜单；要求强制手工填敏感范围时配 **`Check` + `Yes, Without Values`** [extracted]。
  2. **返回码秒判根因**：`sy-subrc = 4` 说明 Buffer 有该对象但字段值错配或被拆进两个实例；`sy-subrc = 12` 说明 Buffer 压根无该对象（漏配/漏生成/未 `PFUD`/未重登）[extracted]。
  3. **纯白名单意识**：SAP 无 `DENY` 规则，跨角色权限只做并集叠加，数据隔离必须拆分派生角色而非叠加限制角色 [extracted]。
- **相关链接**: [[sap-ecc6-su24-pfcg-and-runtime-check|SAP ECC6 SU24 桥梁、PFCG 建模与运行时校验]]
