# 30-brain — 个人高密度记忆区（默认不上云）

> **边界红线**：本目录存放个人反思、跨领域原则、未解盲区与实战陷阱。**默认且首阶段永不自动导出至 Google Doc 或 Gemini Notebook。**

- `principles/`：一原则一文件，严格 `<=50` 行，通过 `[[CanonicalFileName|Alias]]` 链向具体领域 `wiki/` 例证。
- `reviews/`：周度复盘记录。
- `questions/`：跨领域未解决盲区与 `^[ambiguous]` 清单。
- `gotchas/`：实战踩坑与纠偏（不重复定义基础概念）。

## Gotchas（`sap-auth`）
- [[sap-auth-object-class-vs-oop-class|SAP 权限对象类与权限对象的 OOP 命名错位]] — Java 视角建权或查表时防 Object Class 与 Object 错位一格
- [[sap-pfcg-save-generate-pfud-buffer-sync|PFCG 保存不等于生效：双表编译、PFUD 与会话缓冲断链]] — QAS 权限不生效时按 AGR / UST12 / UST04 / 重登四步定性排障
- [[sap-authority-check-instance-atomicity-and-su24|AUTHORITY-CHECK 实例原子性与 SU24 避坑法则]] — 自研走 SU24 防僵尸权限，遇 RC=4/12 秒判跨实例与缺失对象
