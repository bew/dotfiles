# Writing guidelines

## Prose style

- Use semantic line breaks without wrapping: one sentence per line, never breaking a sentence
  across two lines.
- One sentence per line: do not chain multiple sentences on a single line.
- Keep every sentence short enough to fit one line — a soft editorial cap around 300
  characters, not mechanically enforced.
  Prefer splitting an over-long sentence over letting it wrap.
- Keep sentences direct and relatively short — prefer clarity over verbosity.
- Break prose into paragraphs by logical grouping to ease reading by human.
  Start a new paragraph when the topic or sub-point shifts.
  Never stack a long run of sentences into one unbroken block — big paragraphs are prohibited.
- Introduction: terse prose, no compression, no padding.
- Terminology & Key Concepts (if present): follows general prose rules above.
  Should read well — bullets and concise phrasing are allowed but not the default.
- Other sections: terse, imperative, concrete.
- Use `NOTE:` / `FIXME:` / `WARNING:` for callouts.

Bad:
```text
This is a sentence. This is another sentence
that wraps and continues here.
```

Good:
```text
This is a sentence.
This is another sentence that wraps and continues here.
```

## Naming discipline

- Define canonical name for each concept.
  If Terminology & Key Concepts section exists, define names there.
- Use that exact name everywhere — in prose, code comments, section headings.
- If concept has short internal form (e.g. `P` for provider inside impl), define at first use.
- Never use synonyms: pick one word and hold it.

## Interface / How to use sections

- Show the most complete realistic example, not a toy.
- Preserve honest comments (`-- FIXME`, `-- NOTE`) — they are design signals, not noise.
- If the interface has multiple forms (named / anonymous, shorthand / full), show all.
- If a field has a type annotation, show both simple and more-defined type variants if relevant.
