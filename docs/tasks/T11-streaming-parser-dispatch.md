---
id: T11
title: Stream VT parser actions directly without per-byte list allocations
priority: P1
status: done
area: [core]
gateways: [G1]
depends_on: [T04, T05]
files:
  - core/Parser.roc
  - core/Terminal.roc
---

# T11: Stream VT parser actions directly without per-byte list allocations

## Problem

`Parser.feed` (`core/Parser.roc`) allocates a 1-element `List(Parser.Action)` on nearly every byte plus a chunk-sized action list for the entire input buffer. Writing a 64 KB chunk triggers tens of thousands of heap allocations.

## Acceptance criteria

- Replace per-byte `List(Parser.Action)` returns with a scalar union (`None | One(Action) | Two(Action, Action)`).
- Fold parsed actions directly into `Terminal` inside `Terminal.write` without allocating an intermediate `List(Parser.Action)` for the chunk.
- Keep `Parser.feed` (or test helper) compatible with unit tests without duplicating parser transitions.
- Preserve exact parsing semantics verified in `VtParser.tla` and `core/Layer2Tests.roc`.

## Process checklist

- [x] Requirements verified in `docs/requirements/` (`docs/requirements/wave1-parser.md`)
- [x] `VtParser.tla` passes `make models`
- [x] Regression/benchmark tests written first (`tests/wave1-parser.test.mjs`)
- [x] Implementation matches verified model
- [x] `make test` and `make test-pack` pass
- [x] `docs/architecture.md` and `.agents/brain/` notes updated
