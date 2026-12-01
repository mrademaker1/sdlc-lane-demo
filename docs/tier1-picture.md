# An AI-native delivery pipeline: the low-risk lane

Usage: in VS-Code, CMD + SHIFT + V to view.

Draft v1, 2026-11-24. Tier 1 of the Native SDLC Demo. For discussion with dev leads.
A picture of where we could get to, not a description of today. Nothing here is decided.

## How to read this
- **Human** steps are blue, **agent** steps are orange, **automation** steps are green.
- Running example: a simple task board web page (demo app, dummy data). The change is **"add a due date to a card, editable in the edit window."**
- This is the **low-risk lane**. The only human work is writing and reviewing the spec. High-risk work gets its own picture later.

## 1. The flow, end to end

```mermaid
flowchart TD
    S1["1 · Write the spec<br/>acceptance criteria with IDs,<br/>the signal that watches it,<br/>how to roll it back"]:::human
    S2["2 · QA reviews the spec<br/>testable? right signal?<br/>rollback real?"]:::human
    S3["3 · Spec check<br/>template complete, risk = low"]:::auto
    S4["4 · Builder agent<br/>writes the code from the spec"]:::agent
    S5["5 · Test agent<br/>writes tests from the spec,<br/>not from the code"]:::agent
    S6["6 · Code checks<br/>lint, unit tests, security scan,<br/>every criterion has a passing test"]:::auto
    S7["7 · Reviewer agent<br/>checks code against spec<br/>and review checklist"]:::agent
    S8["8 · Staging<br/>deploy, browser tests"]:::auto
    S9["9 · Production<br/>merge and deploy"]:::auto
    S10{"10 · Signal healthy<br/>through bake time?"}:::auto
    DONE["Done"]:::auto
    RB["11 · Automatic rollback<br/>to last good version,<br/>people notified"]:::auto
    ET["12 · Escape trace<br/>QA leads, see section 4"]:::human
    FIX["Failed check goes back<br/>to the builder agent.<br/>After 3 tries, a person is called."]:::agent

    S1 --> S2 --> S3 --> S4 --> S5 --> S6 --> S7 --> S8 --> S9 --> S10
    S3 -- "missing piece" --> S1
    S6 -- fail --> FIX
    S7 -- "changes needed" --> FIX
    S8 -- fail --> FIX
    FIX --> S4
    S10 -- yes --> DONE
    S10 -- "no, signal fires" --> RB --> ET

    classDef human fill:#dbeafe,stroke:#1e40af,color:#1e3a8a
    classDef agent fill:#ffedd5,stroke:#c2410c,color:#7c2d12
    classDef auto fill:#dcfce7,stroke:#15803d,color:#14532d
```

**Rules that make it work**
- Three different agents build, test and review. No agent approves its own work.
- The test agent works from the spec. Tests written from the code tend to repeat the code's mistakes.
- An approved spec starts the agents. Nobody hands work over by hand.

## 2. Who qualifies for this lane

Based on the draft risk framework (Ray, first pass, nothing decided). Simplified here; the framework has the full questions.

```mermaid
flowchart TD
    A["A change is proposed"] --> B{"Stakes<br/>Could it harm members, lose data or money,<br/>be impossible to undo, or reach customers?"}
    B -- "any yes" --> H["Not this lane.<br/>Medium, high or critical path"]
    B -- "all no" --> C{"Must-haves<br/>A clear signal watches it?<br/>A rollback we have used?"}
    C -- "missing" --> H
    C -- "both yes" --> D{"Overrides<br/>Auth, payments, security, shared contracts,<br/>pipeline or agent config? Large or cross-service?<br/>Recent escape on this system?"}
    D -- "any yes" --> H
    D -- "none" --> L["Low-risk lane"]

    classDef human fill:#dbeafe,stroke:#1e40af,color:#1e3a8a
    classDef auto fill:#dcfce7,stroke:#15803d,color:#14532d
    class L auto
```

**Examples that would fit:** a change to an internal tool only employees use; a spelling fix; the demo's due-date field.
**The key idea:** the low-risk lane is earned. A change gets there only when the quality system can see it fail and undo it.

## 3. The quality system: what QA owns

QA works mostly on the system that checks the product, not on each change.

```mermaid
flowchart LR
    subgraph QS["Quality system · QA owns"]
        T["Spec template"]
        R["Risk rules<br/>(with dev leadership)"]
        G["Signal list<br/>what we watch, per feature"]
        P["Pipeline checks<br/>which checks, in what order"]
        E["Escape log"]
    end
    subgraph PL["Pipeline · every change"]
        a["Spec"] --> b["Build and test"] --> c["Checks and staging"] --> d["Production"] --> f["Signal and rollback"]
    end
    T --> a
    R --> a
    P --> c
    G --> f
    f -. "escape" .-> E
    E -. "improves" .-> P
    E -. "improves" .-> T
```

- Changes to these files need QA review. Changes to product code don't.
- Every escape makes the system stronger: a new test, a new check or a better template.

## 4. When something gets through: the escape loop

Example: a "Clear due date" button ships with a bug. Tests pass, but the production check sees cards fail to open.

```mermaid
sequenceDiagram
    participant Sig as Production signal
    participant Pipe as Pipeline
    participant People as Dev and PDM
    participant QA
    Sig->>Pipe: Check fails: card won't open
    Pipe->>Pipe: Roll back to last good version
    Pipe->>People: Notified: rolled back, users safe
    Pipe->>QA: Escape opened
    QA->>QA: Which criterion? Did it exist?
    QA->>QA: Which layer should have caught it? Unit, API or browser
    QA->>Pipe: New test: fails on the bad version, passes on the fix
    QA->>Pipe: Pipeline change so this kind of bug is caught next time
    Note over QA,Pipe: This system leaves the low-risk lane until the next cycle review
```

## 5. Where QA touches the system

| When | What QA does | New or same as today |
|---|---|---|
| Before code | Reviews every spec: testable criteria, right signal, real rollback | **New** |
| Always | Owns the spec template, signal list and pipeline checks | **New** |
| Before release | Nothing by hand in this lane. The checks QA designed do the work. | **New** (today QA tests every PR) |
| After an escape | Leads the trace, adds the missing test and pipeline change | **New** |
| High-risk work | Hands-on testing where we decide people must look | Same (separate picture, later) |

## Open points for discussion
1. **Sampled human review.** The draft risk framework's low path includes PQA as a sampled review afterward, with an AI first pass. This picture has none. Add it?
2. **Spec review on every change** is deliberate for now, to build the skill. It may become the new wait. When do we switch to sampling?
3. **Who writes the spec:** PDM, developer, or both?
4. **Signals:** which of ours could watch a low-risk change today?
