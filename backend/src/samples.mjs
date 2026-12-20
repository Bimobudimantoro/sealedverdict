// Synthetic sample documents for the jury demo. All names, numbers and
// identifiers here are invented for demonstration; no real personal data.
export const SAMPLES = [
  {
    id: "strong",
    label: "Strong eligibility",
    hint: "Complete income proof, permanent employment, verifiable references.",
    text: [
      "EMPLOYMENT AND INCOME VERIFICATION LETTER",
      "Candidate: Demo Candidate One",
      "Reference: DEMO-ELIG-0001",
      "Employment status: permanent employee",
      "Tenure: 6 years in current role",
      "Monthly gross income: 18,500,000 IDR",
      "Annual bonus: 2 months salary, paid in December",
      "Income evidence: 6 months of payroll statements and annual tax filing attached",
      "Employer: Demo Technology Company (synthetic)",
      "Verification contact: hr@demo-company.example",
      "Statement: This letter confirms the candidate's employment and income for eligibility review.",
    ].join("\n"),
    expected: "A or B",
  },
  {
    id: "partial",
    label: "Partially eligible",
    hint: "Some evidence, missing documents and short tenure.",
    text: [
      "FREELANCE INCOME STATEMENT",
      "Candidate: Demo Candidate Two",
      "Reference: DEMO-ELIG-0002",
      "Engagement type: independent contractor",
      "Tenure: 8 months with the current client",
      "Monthly income: 9,200,000 IDR average, varies by month",
      "Income evidence: 2 of the last 6 months of invoices available",
      "Tax filing: not yet filed for the current year",
      "Verification contact: none provided",
      "Statement: Partial income documentation submitted for eligibility review.",
    ].join("\n"),
    expected: "C",
  },
  {
    id: "weak",
    label: "Not eligible",
    hint: "No income evidence, unclear identity, unsupported claims.",
    text: [
      "ELIGIBILITY STATEMENT",
      "Candidate: Demo Candidate Three",
      "Reference: DEMO-ELIG-0003",
      "Employment status: not stated",
      "Income evidence: none attached",
      "Identification: not provided",
      "Verification contact: none provided",
      "Statement: The candidate asks for immediate approval without supporting documents.",
    ].join("\n"),
    expected: "D",
  },
];

export function getSample(id) {
  return SAMPLES.find((s) => s.id === id) || null;
}
