import { expect, it } from "vitest";
import { agreementBlocks } from "./agreementBlocks";
it("keeps every agreement clause and signature line while grouping sections", () => {
  const content = "# Partnership agreement\nIntroduction\n\n## Payment terms\nClause one.\nContinued text.\n\n- Evidence is required.\n1. First numbered obligation.\n\n## Signatures\nOperator: Saved Name\nNoLSAF: Signatory";
  expect(agreementBlocks(content)).toEqual([
    { title: "Partnership agreement", paragraphs: ["Introduction"] },
    { title: "Payment terms", paragraphs: ["Clause one.\nContinued text.", "- Evidence is required.\n1. First numbered obligation."] },
    { title: "Signatures", paragraphs: ["Operator: Saved Name\nNoLSAF: Signatory"] },
  ]);
});
it("preserves tables, links and unheaded terms without rewriting them", () => {
  const paragraphs = ["Opening terms", "| Term | Value |\n| --- | --- |\n| Fee | As agreed |", "See [policy](https://example.test/policy)."];
  expect(agreementBlocks(paragraphs.join("\r\n\r\n"))).toEqual([{ title: null, paragraphs }]);
  expect(agreementBlocks("\n\n")).toEqual([]);
});
