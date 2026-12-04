---------------------------- MODULE VtParser ----------------------------
EXTENDS Naturals

CONSTANTS MaxParams, MaxSubparams, MaxOscLen

VARIABLES
    state,
    paramCount,
    subparamGroupCount,
    curSubparamCount,
    totalSubparams,
    inSubparam,
    oscLen,
    utf8Rem,
    utf8Bound,
    emittedActions,
    lastEffect

States == {
    "Ground",
    "Utf8Seq",
    "Escape",
    "EscapeIntermediate",
    "CsiEntry",
    "CsiParam",
    "CsiIntermediate",
    "CsiIgnore",
    "OscString",
    "OscEsc",
    "DcsIgnore"
}

Utf8Bounds == {"None", "Std", "E0", "ED", "F0", "F4"}

Effects == {"none", "action", "replacement", "utf8_esc_replacement"}

vars == <<
    state,
    paramCount,
    subparamGroupCount,
    curSubparamCount,
    totalSubparams,
    inSubparam,
    oscLen,
    utf8Rem,
    utf8Bound,
    emittedActions,
    lastEffect
>>

AddEmit(delta) ==
    IF emittedActions + delta <= 4 THEN emittedActions + delta ELSE 4

ValidLeadPair(need, bound) ==
    \/ (need = 1 /\ bound = "Std")
    \/ (need = 2 /\ bound \in {"Std", "E0", "ED"})
    \/ (need = 3 /\ bound \in {"Std", "F0", "F4"})

ClearBuffers ==
    /\ paramCount' = 0
    /\ subparamGroupCount' = 0
    /\ curSubparamCount' = 0
    /\ totalSubparams' = 0
    /\ inSubparam' = FALSE
    /\ oscLen' = 0
    /\ utf8Rem' = 0
    /\ utf8Bound' = "None"

Init ==
    /\ state = "Ground"
    /\ paramCount = 0
    /\ subparamGroupCount = 0
    /\ curSubparamCount = 0
    /\ totalSubparams = 0
    /\ inSubparam = FALSE
    /\ oscLen = 0
    /\ utf8Rem = 0
    /\ utf8Bound = "None"
    /\ emittedActions = 0
    /\ lastEffect = "none"

ResetToGround(emitDelta, effect) ==
    /\ state' = "Ground"
    /\ ClearBuffers
    /\ emittedActions' = AddEmit(emitDelta)
    /\ lastEffect' = effect

EnterEscape(emitDelta, effect) ==
    /\ state' = "Escape"
    /\ ClearBuffers
    /\ emittedActions' = AddEmit(emitDelta)
    /\ lastEffect' = effect

CanOrSub ==
    /\ state /= "Ground"
    /\ ResetToGround(0, "none")

EscByte ==
    \/ /\ state = "OscString"
       /\ state' = "OscEsc"
       /\ lastEffect' = "none"
       /\ UNCHANGED <<paramCount, subparamGroupCount, curSubparamCount, totalSubparams, inSubparam, oscLen, utf8Rem, utf8Bound, emittedActions>>
    \/ /\ state = "Utf8Seq"
       /\ EnterEscape(1, "utf8_esc_replacement")
    \/ /\ state \notin {"OscString", "Utf8Seq"}
       /\ EnterEscape(0, "none")

GroundPrintOrControl ==
    /\ state = "Ground"
    /\ ResetToGround(1, "action")

GroundInvalidUtf8 ==
    /\ state = "Ground"
    /\ ResetToGround(1, "replacement")

GroundUtf8Lead ==
    /\ state = "Ground"
    /\ \E need \in 1..3, bound \in Utf8Bounds :
        /\ ValidLeadPair(need, bound)
        /\ state' = "Utf8Seq"
        /\ paramCount' = 0
        /\ subparamGroupCount' = 0
        /\ curSubparamCount' = 0
        /\ totalSubparams' = 0
        /\ inSubparam' = FALSE
        /\ oscLen' = 0
        /\ utf8Rem' = need
        /\ utf8Bound' = bound
        /\ lastEffect' = "none"
        /\ UNCHANGED emittedActions

Utf8Continuation ==
    /\ state = "Utf8Seq"
    /\ IF utf8Rem = 1
       THEN ResetToGround(1, "action")
       ELSE /\ utf8Rem' = utf8Rem - 1
            /\ utf8Bound' = "Std"
            /\ lastEffect' = "none"
            /\ UNCHANGED <<state, paramCount, subparamGroupCount, curSubparamCount, totalSubparams, inSubparam, oscLen, emittedActions>>

Utf8InvalidByte ==
    /\ state = "Utf8Seq"
    /\ \/ ResetToGround(2, "replacement")
       \/ \E need \in 1..3, bound \in Utf8Bounds :
            /\ ValidLeadPair(need, bound)
            /\ state' = "Utf8Seq"
            /\ paramCount' = 0
            /\ subparamGroupCount' = 0
            /\ curSubparamCount' = 0
            /\ totalSubparams' = 0
            /\ inSubparam' = FALSE
            /\ oscLen' = 0
            /\ utf8Rem' = need
            /\ utf8Bound' = bound
            /\ emittedActions' = AddEmit(1)
            /\ lastEffect' = "replacement"

EscapeToCsi ==
    /\ state = "Escape"
    /\ state' = "CsiEntry"
    /\ ClearBuffers
    /\ lastEffect' = "none"
    /\ UNCHANGED emittedActions

EscapeToOsc ==
    /\ state = "Escape"
    /\ state' = "OscString"
    /\ ClearBuffers
    /\ lastEffect' = "none"
    /\ UNCHANGED emittedActions

EscapeToDcs ==
    /\ state = "Escape"
    /\ state' = "DcsIgnore"
    /\ ClearBuffers
    /\ lastEffect' = "none"
    /\ UNCHANGED emittedActions

EscapeToIntermediate ==
    /\ state = "Escape"
    /\ state' = "EscapeIntermediate"
    /\ lastEffect' = "none"
    /\ UNCHANGED <<paramCount, subparamGroupCount, curSubparamCount, totalSubparams, inSubparam, oscLen, utf8Rem, utf8Bound, emittedActions>>

EscapeDispatch ==
    /\ state \in {"Escape", "EscapeIntermediate"}
    /\ ResetToGround(1, "action")

CsiDigitOrPrivateByte ==
    /\ state \in {"CsiEntry", "CsiParam"}
    /\ state' = "CsiParam"
    /\ lastEffect' = "none"
    /\ UNCHANGED <<paramCount, subparamGroupCount, curSubparamCount, totalSubparams, inSubparam, oscLen, utf8Rem, utf8Bound, emittedActions>>

CsiColonByte ==
    /\ state \in {"CsiEntry", "CsiParam"}
    /\ state' = "CsiParam"
    /\ inSubparam' = TRUE
    /\ curSubparamCount' =
        IF paramCount < MaxParams
        THEN IF inSubparam
             THEN IF curSubparamCount < MaxSubparams THEN curSubparamCount + 1 ELSE MaxSubparams
             ELSE 1
        ELSE 0
    /\ lastEffect' = "none"
    /\ UNCHANGED <<paramCount, subparamGroupCount, totalSubparams, oscLen, utf8Rem, utf8Bound, emittedActions>>

CsiSemicolonByte ==
    /\ state \in {"CsiEntry", "CsiParam"}
    /\ state' = "CsiParam"
    /\ IF paramCount < MaxParams
       THEN /\ paramCount' = paramCount + 1
            /\ subparamGroupCount' = IF inSubparam THEN subparamGroupCount + 1 ELSE subparamGroupCount
            /\ totalSubparams' = IF inSubparam THEN totalSubparams + curSubparamCount ELSE totalSubparams
       ELSE UNCHANGED <<paramCount, subparamGroupCount, totalSubparams>>
    /\ inSubparam' = FALSE
    /\ curSubparamCount' = 0
    /\ lastEffect' = "none"
    /\ UNCHANGED <<oscLen, utf8Rem, utf8Bound, emittedActions>>

CsiIntermediateByte ==
    /\ state \in {"CsiEntry", "CsiParam", "CsiIntermediate"}
    /\ state' = "CsiIntermediate"
    /\ lastEffect' = "none"
    /\ UNCHANGED <<paramCount, subparamGroupCount, curSubparamCount, totalSubparams, inSubparam, oscLen, utf8Rem, utf8Bound, emittedActions>>

CsiInvalidByte ==
    /\ state \in {"CsiEntry", "CsiParam", "CsiIntermediate"}
    /\ state' = "CsiIgnore"
    /\ lastEffect' = "none"
    /\ UNCHANGED <<paramCount, subparamGroupCount, curSubparamCount, totalSubparams, inSubparam, oscLen, utf8Rem, utf8Bound, emittedActions>>

CsiFinalByte ==
    /\ state \in {"CsiEntry", "CsiParam", "CsiIntermediate", "CsiIgnore"}
    /\ IF state = "CsiIgnore"
       THEN ResetToGround(0, "none")
       ELSE ResetToGround(1, "action")

OscPayloadByte ==
    /\ state = "OscString"
    /\ oscLen' = IF oscLen < MaxOscLen THEN oscLen + 1 ELSE MaxOscLen
    /\ lastEffect' = "none"
    /\ UNCHANGED <<state, paramCount, subparamGroupCount, curSubparamCount, totalSubparams, inSubparam, utf8Rem, utf8Bound, emittedActions>>

OscBelTerminate ==
    /\ state = "OscString"
    /\ ResetToGround(1, "action")

OscEscTerminate ==
    /\ state = "OscEsc"
    /\ ResetToGround(1, "action")

OscEscOther ==
    /\ state = "OscEsc"
    /\ EnterEscape(0, "none")

DcsPayloadByte ==
    /\ state = "DcsIgnore"
    /\ UNCHANGED vars

Next ==
    \/ CanOrSub
    \/ EscByte
    \/ GroundPrintOrControl
    \/ GroundInvalidUtf8
    \/ GroundUtf8Lead
    \/ Utf8Continuation
    \/ Utf8InvalidByte
    \/ EscapeToCsi
    \/ EscapeToOsc
    \/ EscapeToDcs
    \/ EscapeToIntermediate
    \/ EscapeDispatch
    \/ CsiDigitOrPrivateByte
    \/ CsiColonByte
    \/ CsiSemicolonByte
    \/ CsiIntermediateByte
    \/ CsiInvalidByte
    \/ CsiFinalByte
    \/ OscPayloadByte
    \/ OscBelTerminate
    \/ OscEscTerminate
    \/ OscEscOther
    \/ DcsPayloadByte

Spec == Init /\ [][Next]_vars

TypeOK ==
    /\ state \in States
    /\ paramCount \in 0..MaxParams
    /\ subparamGroupCount \in 0..MaxParams
    /\ curSubparamCount \in 0..MaxSubparams
    /\ totalSubparams \in 0..(MaxParams * MaxSubparams)
    /\ inSubparam \in BOOLEAN
    /\ oscLen \in 0..MaxOscLen
    /\ utf8Rem \in 0..3
    /\ utf8Bound \in Utf8Bounds
    /\ emittedActions \in 0..4
    /\ lastEffect \in Effects

Utf8Consistency ==
    /\ (utf8Rem > 0) <=> (state = "Utf8Seq")
    /\ (utf8Bound /= "None") <=> (state = "Utf8Seq")
    /\ (utf8Bound \in {"E0", "ED"}) => (utf8Rem = 2)
    /\ (utf8Bound \in {"F0", "F4"}) => (utf8Rem = 3)
    /\ (utf8Rem = 1) => (utf8Bound = "Std")

BuffersCleared ==
    paramCount = 0
        /\ subparamGroupCount = 0
        /\ curSubparamCount = 0
        /\ totalSubparams = 0
        /\ inSubparam = FALSE
        /\ oscLen = 0
        /\ utf8Rem = 0
        /\ utf8Bound = "None"

SubparamsCleared ==
    inSubparam = FALSE
        /\ curSubparamCount = 0
        /\ subparamGroupCount = 0
        /\ totalSubparams = 0

Utf8EscEmitsReplacement ==
    (lastEffect = "utf8_esc_replacement") => (state = "Escape" /\ emittedActions > 0 /\ BuffersCleared)

SubparamConsistency ==
    /\ (state \notin {"CsiParam", "CsiIntermediate", "CsiIgnore"}) => SubparamsCleared
    /\ (~inSubparam) => (curSubparamCount = 0)
    /\ (curSubparamCount > 0) => (inSubparam /\ paramCount < MaxParams)
    /\ subparamGroupCount <= paramCount
    /\ totalSubparams <= subparamGroupCount * MaxSubparams

GroundClearsBuffers ==
    (state = "Ground") => BuffersCleared

NoUnboundedAccumulation ==
    /\ paramCount <= MaxParams
    /\ subparamGroupCount <= MaxParams
    /\ curSubparamCount <= MaxSubparams
    /\ totalSubparams + curSubparamCount <= MaxParams * MaxSubparams
    /\ oscLen <= MaxOscLen

=========================================================================
