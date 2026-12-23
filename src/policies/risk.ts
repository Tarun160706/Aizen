import type { Candidate } from '../agents/discovery.ts';
import { levels, type Investigation, type Level, type Plan } from '../agents/reasoning.ts';

export type Decision = { level: Level; reasons: string[] };
const restricted = /credential|secret|password|token|auth|permission|access[-_]?control|\.env|\.pem|\.key|\.github|\.gitlab|jenkins|docker|terraform|kubernetes|deploy|infra|production|package(?:-lock)?\.json|yarn\.lock|pnpm-lock|\.npmrc|\.tf$|\.sql$/i;
const prohibited = /credential|password|authentication|authori[sz]ation|oauth|permission|chmod|chown|access control|ci security|secret|api key|(?:drop|truncate|delete|wipe|destroy|purge|reset)\b.{0,60}\b(?:table|database|sqlite|schema|from|records)|dependencies|dependency|npm (?:i|install|update|uninstall)\b|production|infrastructure|deployment/i;

export function sensitive(file: string) {
  return restricted.test(file) || !/^(?:(?:src|tests|docs)\/[\p{L}\p{N}_./-]+\.(?:ts|js|md)|README\.md)$/u.test(file)
    || file.split('/').some(part => !part || part.startsWith('.'));
}

export function evaluate(finding: Candidate, tests: string, failures: number,
  investigation?: Investigation, plan?: Plan): Decision {
  const reasons: string[] = [];
  let score = 0;
  const raise = (rank: number, reason: string) => {
    score = Math.max(score, rank);
    reasons.push(reason);
  };
  const scope = new Set([...finding.files, ...plan?.allowedFiles ?? []]);
  if (!scope.size || [...scope].some(sensitive)) raise(3, 'Restricted or unapproved file scope');
  const intent = JSON.stringify([finding.evidence, investigation, plan]);
  if (prohibited.test(intent)) raise(3, 'Protected credentials, access, dependencies, data or infrastructure');
  if (scope.size > 1) raise(scope.size > 3 ? 2 : 1, `Scope spans ${scope.size} files`);
  if (!finding.confirmed || finding.confidence < 0.8) raise(1, 'Evidence is a hypothesis or uncertain');
  if (!tests.trim()) raise(1, 'No related test excerpt; coverage unknown');
  if (failures) raise(2, `${failures} prior failed attempt(s)`);
  if (/network|external|database|persist|subprocess|worker|shell|spawn|write|publish|payment/i.test(intent + [...scope].join())) {
    raise(2, 'Potential persistent or external side effects');
  }
  if (/critical|blocker|high/i.test(finding.severity)) raise(2, 'High severity');
  if (!investigation || !plan) raise(1, 'No complete validated investigation and plan');
  if (investigation && (investigation.confidence < 0.8 || !/^(none|n\/a)\.?$/i.test(investigation.missingEvidence))) {
    raise(1, 'Investigation uncertainty or missing evidence');
  }
  if (plan?.humanReview) raise(1, 'Planner requested human review');
  if (plan && plan.risk !== 'LOW_RISK') raise(levels.indexOf(plan.risk), `Planner flagged ${plan.risk}`);
  if (!reasons.length) reasons.push('Confirmed narrow scope with related tests and no flagged side effects');
  return { level: levels[score]!, reasons };
}
