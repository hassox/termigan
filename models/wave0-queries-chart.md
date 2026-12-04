# Wave 0 query gateway chart (`T18`)

## OSC 10/11 color query flow (G1 -> G2 -> G5)

```mermaid
stateDiagram-v2
    [*] --> OscString : ESC ]
    OscString --> DispatchBel : 0x07 (BEL)
    OscString --> OscEsc : 0x1b (ESC)
    OscEsc --> DispatchSt : 0x5c (\)
    DispatchBel --> QueueReplyBel : payload is "10;?" or "11;?"
    DispatchSt --> QueueReplySt : payload is "10;?" or "11;?"
    DispatchBel --> NoReply : other non-title OSC
    DispatchSt --> NoReply : other non-title OSC
    QueueReplyBel --> DrainOnWrite : takeReplies -> onInput
    QueueReplySt --> DrainOnWrite : takeReplies -> onInput
```

## DECRQM mode query flow (G2 -> G5)

```mermaid
stateDiagram-v2
    [*] --> Idle
    Idle --> ReplyPrivate : CSI ? Ps $ p -> CSI ? Ps ; Pm $ y
    Idle --> ReplyAnsi : CSI Ps $ p -> CSI Ps ; Pm $ y
    ReplyPrivate --> Idle : screen, cursor, scrollback, modes unchanged
    ReplyAnsi --> Idle : screen, cursor, scrollback, modes unchanged
```

## Invariants

- Query handling never alters `cols`, `rows`, `activeScreen`, `curRow`, `curCol`, `scrollTop`, `scrollBottom`, `scrollbackLen`, or `dirtyCount`.
- `OSC 10 ; ?` and `OSC 11 ; ?` reply terminator matches the query terminator (`Bel` -> `0x07`, `St` -> `ESC \`).
- `DECRPM` status byte `Pm` is always in `{0, 1, 2}` and equals `1` when active, `2` when inactive, and `0` when unrecognized.
- `default_fg` and `default_bg` survive `reset()` and `RIS`.
