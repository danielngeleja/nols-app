import React from "react";
import type { TermsSection } from "./Terms";

/**
 * Numbered policy clauses: section "2. Title", clause "2.1 Heading", sub-clause
 * "2.1.1 Label:". Numbers come from the order, so clauses can never be misnumbered.
 * A section or clause that another one refers to by number must keep its place.
 */
type SubClause = [label: string, text: React.ReactNode];
type Clause = [heading: string, text: React.ReactNode, ...subs: SubClause[]];
export type PolicyPart = { title: string; clauses?: Clause[]; body?: React.ReactNode[] };

export function numberPolicy(parts: PolicyPart[]): TermsSection[] {
  return parts.map((part, s) => ({
    title: `${s + 1}. ${part.title}`,
    content: (
      <div className="space-y-4">
        {part.body?.map((text, i) => <p key={`b${i}`}>{text}</p>)}
        {part.clauses?.map(([heading, text, ...subs], c) => (
          <React.Fragment key={heading}>
            <p><strong>{s + 1}.{c + 1} {heading}</strong><br />{text}</p>
            {subs.map(([label, detail], i) => <p key={label}><strong>{s + 1}.{c + 1}.{i + 1} {label}:</strong> {detail}</p>)}
          </React.Fragment>
        ))}
      </div>
    ),
  }));
}
