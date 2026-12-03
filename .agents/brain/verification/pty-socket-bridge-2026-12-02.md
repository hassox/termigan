# Verification: Gateway G6 (`PtySocketBridge`)

- Date: 2026-12-02
- Command: `make models` (`everystate 0.4.6`)
- Model: `.agents/brain/models/PtySocketBridge.tla` + `.agents/brain/models/PtySocketBridge.cfg`
- Outcome: Passed with 0 errors (500 states generated, 99 distinct states, depth 5).
- Invariants verified:
  - `TypeOK`
  - `BridgeNeverClosesSocket`
  - `ListenersMatchState`
  - `NoEffectWhenDetached`
  - `SendRequiresOpenAndAttached`
  - `ReadOnlyNeverSends`
  - `ResizeDisabledNeverSendsResize`
