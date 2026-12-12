<!--
  @file docs/README.md
  @description Documentation index, English and Chinese
  @version 1.0.0
-->
# Documentation

English | [简体中文](zh-CN/README.md)

## English

| Document | What it covers |
|---|---|
| [architecture.md](en/architecture.md) | Layer responsibilities, bridge design, build environment, risks, and trade-offs |
| [bridge-contract.md](en/bridge-contract.md) | Every `window.webapp` method: signature, call sites, degradation path, and the `runJava` scripts |
| [development.md](en/development.md) | File headers, naming, stack constraints, commit format, documentation rules |
| [repository-guide.md](en/repository-guide.md) | Two-repository model, language policy, self-check suite, release checklist |
| [third-party.md](en/third-party.md) | Dependencies and their licences |
| [roadmap.md](en/roadmap.md) | Completed stages, remaining work and next release goals |

## 中文

| 文档 | 内容 |
|---|---|
| [architecture.md](zh-CN/architecture.md) | 分层职责、桥接设计、构建环境、风险与取舍 |
| [bridge-contract.md](zh-CN/bridge-contract.md) | `window.webapp` 全部方法：签名、调用点、降级路径与 `runJava` 脚本 |
| [development.md](zh-CN/development.md) | 文件头、命名、技术栈约束、提交格式、文档规则 |
| [repository-guide.md](zh-CN/repository-guide.md) | 双仓库模型、语言策略、自检套件、发布检查单 |
| [third-party.md](zh-CN/third-party.md) | 依赖与许可证 |
| [roadmap.md](zh-CN/roadmap.md) | 已完成阶段、剩余工作与下一版本目标 |

## Reading order

New to the project? Start with the architecture, then the bridge contract — together they explain
why the code is split the way it is. Contributors should also read the development conventions
before the first pull request.

刚接触本项目？先读架构方案，再读接口契约，两者合起来解释了代码为什么这样分层。
贡献者还应在第一次 PR 之前读完开发规范。

## Keeping the two in step

A change to one language is a change to both. `scripts/check_docs.py` fails the build when an
English document has no Chinese counterpart, so the pairing cannot drift silently.
