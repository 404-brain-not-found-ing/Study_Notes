---
title: PFCG 保存不等于生效：双表编译、PFUD 与会话缓冲断链
type: gotcha
domains: [sap-auth]
supersedes: 误以为 PFCG 改完保存（或开启 auth/new_buffering=4）即可直接写入 User Buffer 并对在线用户生效
reviewed: false
updated: 2026-12-31
---

# PFCG 保存不等于生效：双表编译、PFUD 与会话缓冲断链

- **误区/现象**: QAS 测试中明明在 `PFCG` 改了权限并保存，或在 `SU01` 看到账号挂了角色，但测试运行仍报无权（或角色已过期却依然有权）。
- **根因/真相**: `PFCG` 点 Save 仅写设计态 `AGR_1251/1252`（首次弹窗的 Profile 名只是 `AGR_1016` 空占位）；只有 Generate/`SUPC` 才编译写 `UST10S`/`UST12`，只有 `PFUD` 才同步进 `UST04`/`USRBF2`（NW 7.40 单用户 `UST04` 上限 312 个 Profile，超限静默截断）[extracted]。`auth/new_buffering = 4` 只即时刷新 DB 表 `USRBF2`，不会自动刷新旧在线会话内存 [extracted]。
- **判断/避坑法则**: QAS 遇“配了不生效”按 4 步顺查定位 ^[inferred]：
  1. 查 `AGR_1251` 有值但 `UST12` 无变化 → 漏了 **Generate / `SUPC`**（或 `PROFILE_TRANSPORT = NO`）；
  2. 查 `AGR_USERS` 有账号但 `UST04` 无对应 Profile → 漏了 **`PFUD`**，或触发 NW 7.40 的 **312 Profile 上限**；
  3. 审计真实权限切勿只查 `AGR_USERS` → 必须查 **`UST04`** 防漏看直挂的 `SAP_ALL`；
  4. `UST04`/`USRBF2` 均正确仍报错 → 让测试账号**彻底退出并重新登录**刷新内存 Buffer（辅以 `SU56` 核验）。
- **相关链接**: [[sap-ecc6-auth-static-metamodel-and-tables|SAP ECC6 权限静态元模型与双表映射]]
