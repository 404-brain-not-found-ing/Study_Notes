# ai-agents — Glossary（中英文权威术语口径）

> 本文件随公开资料包提供给云端 Gemini / Google Doc / Notebook，保持译名与概念口径一致。

| English Term | 中文口径 | 简称 | 定义边界 / 关联笔记 |
| :--- | :--- | :--- | :--- |
| Tool-Use Loop | 工具调用循环 | — | 模型生成工具请求 → 宿主执行 → 结果回传 → 继续推理或终止；见 [[Tool-Use-Loop\|Tool-Use Loop]] |
| Context Engineering | 上下文工程 | — | 有意识地筛选、压缩、组织进入模型上下文窗口的指令、工具定义与外部事实 |
| Prompt Injection | 提示词注入 | PI | 不可信外部数据中夹带指令，诱导模型越权调用工具或篡改输出 |
| Grounding | 证据锚定 | — | 要求回答显式引用可核验来源并区分摘录、推断与歧义 |
| Model Context Protocol | 模型上下文协议 | MCP | 标准化 LLM 宿主与外部工具/数据源通信的开放协议 |
| Human-in-the-Loop | 人在回路 | HITL | 高风险或不可逆操作前强制人工确认的护栏机制 |
