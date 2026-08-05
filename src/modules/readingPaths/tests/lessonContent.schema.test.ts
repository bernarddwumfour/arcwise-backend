import { describe, expect, it } from "vitest";
import { validateLessonContent } from "../schemas/readingPath.schemas.js";

const markdownLesson = `# A focused lesson

This lesson explains the topic in plain language and keeps every idea readable in a standard Markdown renderer. ${"The explanation includes useful context and a concrete example. ".repeat(8)}

## Key ideas

- Start with the foundation.
- Compare the available approaches.
- Apply the idea in a small exercise.

| Concept | Meaning |
| --- | --- |
| Foundation | The knowledge needed before practice |
| Application | A practical use of that knowledge |

\`\`\`ts
const lessonIsReadable = true;
\`\`\`
`;

describe("validateLessonContent", () => {
  it("accepts renderer-safe GitHub-Flavored Markdown", () => {
    expect(validateLessonContent({ content: markdownLesson }).content).toBe(markdownLesson.trim());
  });

  it.each([
    ["generic type syntax", "A `Map<String, Node>` stores each peer's last known state."],
    ["comparison operators", "A write succeeds once responses < majority is no longer true, i.e. once acks > N / 2."],
    ["quorum inequality", "Durability requires N > 2f replicas to tolerate f faults."],
  ])("does not false-positive on %s", (_label, snippet) => {
    expect(validateLessonContent({ content: `${markdownLesson}\n${snippet}` }).content).toContain(snippet);
  });

  it.each([
    ["Mermaid", "```mermaid\ngraph TD; A-->B;\n```"],
    ["Markdown images", "![diagram](https://example.com/diagram.png)"],
    ["HTML", "<div>Unsupported content</div>"],
    ["SVG", "<svg><circle /></svg>"],
    ["LaTeX", "$$x = y + z$$"],
  ])("rejects %s content", (_label, unsupported) => {
    expect(() =>
      validateLessonContent({ content: `${markdownLesson}\n${unsupported}` }),
    ).toThrow("AI returned unexpected lesson content");
  });
});
