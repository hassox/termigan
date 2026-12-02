---------------------------- MODULE VtParser ----------------------------
EXTENDS Naturals

CONSTANTS MaxParams, MaxOscLen

VARIABLES state, paramCount, oscLen, utf8Rem, emittedActions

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

vars == <<state, paramCount, oscLen, utf8Rem, emittedActions>>

Init ==
    /\ state = "Ground"
    /\ paramCount = 0
    /\ oscLen = 0
    /\ utf8Rem = 0
    /\ emittedActions = 0

ResetToGround(emitDelta) ==
    /\ state' = "Ground"
    /\ paramCount' = 0
    /\ oscLen' = 0
    /\ utf8Rem' = 0
    /\ emittedActions' = IF emittedActions + emitDelta <= 4 THEN emittedActions + emitDelta ELSE 4

EnterEscape ==
    /\ state' = "Escape"
    /\ paramCount' = 0
    /\ oscLen' = 0
    /\ utf8Rem' = 0
    /\ UNCHANGED emittedActions

CanOrSub ==
    /\ state /= "Ground"
    /\ ResetToGround(0)

EscByte ==
    \/ /\ state = "OscString"
       /\ state' = "OscEsc"
       /\ UNCHANGED <<paramCount, oscLen, utf8Rem, emittedActions>>
    \/ /\ state /= "OscString"
       /\ EnterEscape

GroundPrintOrControl ==
    /\ state = "Ground"
    /\ ResetToGround(1)

GroundUtf8Lead ==
    /\ state = "Ground"
    /\ \E need \in 1..3 :
        /\ state' = "Utf8Seq"
        /\ utf8Rem' = need
        /\ paramCount' = 0
        /\ oscLen' = 0
        /\ UNCHANGED emittedActions

Utf8Continuation ==
    /\ state = "Utf8Seq"
    /\ IF utf8Rem = 1
       THEN ResetToGround(1)
       ELSE /\ utf8Rem' = utf8Rem - 1
            /\ UNCHANGED <<state, paramCount, oscLen, emittedActions>>

Utf8InvalidByte ==
    /\ state = "Utf8Seq"
    /\ ResetToGround(1)

EscapeToCsi ==
    /\ state = "Escape"
    /\ state' = "CsiEntry"
    /\ paramCount' = 0
    /\ oscLen' = 0
    /\ utf8Rem' = 0
    /\ UNCHANGED emittedActions

EscapeToOsc ==
    /\ state = "Escape"
    /\ state' = "OscString"
    /\ paramCount' = 0
    /\ oscLen' = 0
    /\ utf8Rem' = 0
    /\ UNCHANGED emittedActions

EscapeToDcs ==
    /\ state = "Escape"
    /\ state' = "DcsIgnore"
    /\ paramCount' = 0
    /\ oscLen' = 0
    /\ utf8Rem' = 0
    /\ UNCHANGED emittedActions

EscapeToIntermediate ==
    /\ state = "Escape"
    /\ state' = "EscapeIntermediate"
    /\ UNCHANGED <<paramCount, oscLen, utf8Rem, emittedActions>>

EscapeDispatch ==
    /\ state \in {"Escape", "EscapeIntermediate"}
    /\ ResetToGround(1)

CsiParamByte ==
    /\ state \in {"CsiEntry", "CsiParam"}
    /\ state' = "CsiParam"
    /\ paramCount' = IF paramCount < MaxParams THEN paramCount + 1 ELSE MaxParams
    /\ UNCHANGED <<oscLen, utf8Rem, emittedActions>>

CsiIntermediateByte ==
    /\ state \in {"CsiEntry", "CsiParam", "CsiIntermediate"}
    /\ state' = "CsiIntermediate"
    /\ UNCHANGED <<paramCount, oscLen, utf8Rem, emittedActions>>

CsiInvalidByte ==
    /\ state \in {"CsiEntry", "CsiParam", "CsiIntermediate"}
    /\ state' = "CsiIgnore"
    /\ UNCHANGED <<paramCount, oscLen, utf8Rem, emittedActions>>

CsiFinalByte ==
    /\ state \in {"CsiEntry", "CsiParam", "CsiIntermediate", "CsiIgnore"}
    /\ ResetToGround(IF state = "CsiIgnore" THEN 0 ELSE 1)

OscPayloadByte ==
    /\ state = "OscString"
    /\ oscLen' = IF oscLen < MaxOscLen THEN oscLen + 1 ELSE MaxOscLen
    /\ UNCHANGED <<state, paramCount, utf8Rem, emittedActions>>

OscBelTerminate ==
    /\ state = "OscString"
    /\ ResetToGround(1)

OscEscTerminate ==
    /\ state = "OscEsc"
    /\ ResetToGround(1)

OscEscOther ==
    /\ state = "OscEsc"
    /\ EnterEscape

DcsPayloadByte ==
    /\ state = "DcsIgnore"
    /\ UNCHANGED vars

Next ==
    \/ CanOrSub
    \/ EscByte
    \/ GroundPrintOrControl
    \/ GroundUtf8Lead
    \/ Utf8Continuation
    \/ Utf8InvalidByte
    \/ EscapeToCsi
    \/ EscapeToOsc
    \/ EscapeToDcs
    \/ EscapeToIntermediate
    \/ EscapeDispatch
    \/ CsiParamByte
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
    /\ oscLen \in 0..MaxOscLen
    /\ utf8Rem \in 0..3
    /\ emittedActions \in 0..4

Utf8Consistency ==
    (utf8Rem > 0) <=> (state = "Utf8Seq")

GroundClearsBuffers ==
    (state = "Ground") => (paramCount = 0 /\ oscLen = 0 /\ utf8Rem = 0)

NoUnboundedAccumulation ==
    /\ paramCount <= MaxParams
    /\ oscLen <= MaxOscLen

=========================================================================
