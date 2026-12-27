---
title: Tool-Use Loop
aliases: [Tool-Use Loop, 工具调用循环, Agent Loop]
domain: ai-agents
type: concept
truth: draft
corroboration: single
sources: ["https://docs.anthropic.com/"]
source_version: "2026-12"
reviewed: false
reviewed_by: ""
reviewed_at: ""
mastery: new
last_recall: ""
next_review: "2026-12-29"
attempts: 0
error_tags: []
updated: 2026-12-27
---

# Tool-Use Loop（工具调用循环）

> 样板种子页：尚待补充 `raw/` 一手官方文档摘录并经人工核验后方可升级为 `truth: verified`。

## 核心机制
1. 宿主（Host/Harness）把系统指令、对话历史与工具 Schema 放入上下文。 `^[inferred]`
2. 模型决定直接回复用户，或输出结构化工具调用请求（函数名 + JSON 参数）。 `^[inferred]`
3. 宿主负责权限校验、沙箱执行与超时控制，并将结果作为观察值（observation）追加回消息流，绝不盲信模型参数。 `^[inferred]`
4. 循环直到满足终止条件（无新工具调用、达到最大步数、或触发人工审批/熔断）。 `^[inferred]`

## 常见盲区（待查证）
- 工具失败时应直接抛出结构化错误给模型自纠，还是无限重试？ `^[ambiguous]`
- 上下文随循环膨胀时，何时触发摘要压缩或把大输出落盘为文件引用？ `^[ambiguous]`

## 关联
- 术语口径：[[glossary|ai-agents glossary]]
- 进度追踪：[[progress|ai-agents progress]]
