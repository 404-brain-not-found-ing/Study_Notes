# sap-auth — Glossary（中英文权威术语口径）

> 本文件随公开资料包提供给云端 Gemini / Google Doc / Notebook，保持译名与概念口径一致。

| English Term | 中文口径 | 简称 / 表 / T-Code | 定义边界 / 关联笔记 |
| :--- | :--- | :--- | :--- |
| Authorization Field | 权限字段 | `SU20` / `AUTHX` | 最小校验维度原子，绑定 Data Element 继承类型与搜索帮助 |
| Authorization Object Class | 权限对象类 | `SU21` / `TOBC` | 纯逻辑分类文件夹，运行时无鉴权逻辑（类比 Java `package`） |
| Authorization Object | 权限对象 | `SU21` / `TOBJ`, `TACTZ` | 组合 1–10 个权限字段构成的静态锁定义（类比 Java `class`） |
| Profile | 配置文件 | `AGR_1016`, `UST10S`, `UST12` | 内核运行态读取的编译产物；单一角色与 Profile 为 `1:1..N` |
| User Buffer | 用户缓冲区 | `USRBF2` / `SU56` | 用户登录时加载至当前应用服务器会话内存的权限实例集合 |
| Check Indicator | 检查标识 | `SU24` / `USOBX_C` | 控制运行时 `AUTHORITY-CHECK` 是否跳过检查（`Check` / `Do not check`） |
| Default Status | 默认建议状态 | `SU24` / `USOBT_C` | 控制 `PFCG` 引入 T-Code 时是否自动拉取权限对象及默认值 |
| Derived Role | 派生角色 | `PFCG` / `AGR_1252` | 单向继承主角色菜单与功能权限，组织层级独立隔离 |
| Composite Role | 复合角色 | `PFCG` / `AGR_AGRS` | 单一角色的打包容器（`Role : Profile = 1:0`），不可嵌套 |
| User Comparison | 用户对比 | `PFUD` / `UST04` | 按有效期将生效 Profile 同步至 `UST04` 并刷新 `USRBF2` |
| Merge Status | Merge 状态 | `PFCG`（四态） | `Standard` / `Maintained` 随菜单删除清理；`Changed` / `Manual` 永不自动清理 |
| Organization Level | 组织层级 | `USORG` / `PFCG_ORGFIELD_CREATE` | 跨 Client 升级的组织维度字段（NW 7.40 下 `SUPO` 不可用） |
| Runtime Check | 运行时鉴权 | `AUTHORITY-CHECK` | 遵循“单实例内 AND、多实例间 OR”，返回码写入 `sy-subrc`；见 [[sap-ecc6-su24-pfcg-and-runtime-check\|SU24与PFCG及运行时校验]] |
