---
title: SAP 权限对象类与权限对象的 OOP 命名错位
type: gotcha
domains: [sap-auth]
supersedes: 误将 SAP「权限对象类（Authorization Object Class）」当成 OOP 的 class、把「权限对象」当成 package 或实例
reviewed: false
updated: 2026-12-31
---

# SAP 权限对象类与权限对象的 OOP 命名错位

- **误区/现象**: 从 Java / OOP 视角理解 SAP 权限时，容易被名字带 `Class` 的术语误导，把 `SU21` 的层级顺序记错一格，混淆静态定义与运行时实例化阶段。
- **根因/真相**: SAP 的 **Authorization Object Class（表 `TOBC`）** 只是管理分类文件夹，运行时零鉴权逻辑；真正组合 1–10 个字段的 **Authorization Object（表 `TOBJ`）** 才是静态类定义，且 `SU21` 勾选的 Permitted Values（`TACTZ`）是合法动作白名单而非给用户赋值 [extracted]。
- **判断/避坑法则**: 严格按 6 步口语链路对照记忆 ^[inferred]：
  1. 建字段（`SU20` / `AUTHX`）≈ Field
  2. 建包（`SU21` Object Class / `TOBC`）≈ `package`（纯文件夹）
  3. 建类（`SU21` Object / `TOBJ`）≈ `class`
  4. 实例化赋值 + 编译配置文件（`PFCG` 填值并 Generate → `UST12`/`UST10S`）≈ `new Object()` + 打包 `.jar`
  5. 挂人并对比（`SU01`/`PFUD` → `UST04`/`USRBF2`）
  6. 登录刷入内存缓存（User Buffer）
- **相关链接**: [[sap-ecc6-auth-static-metamodel-and-tables|SAP ECC6 权限静态元模型与双表映射]]
