// The JSON each agent expects back from a hook. Always printed on stdout with exit code 0.
//   start: Cursor `additional_context`; the others `hookSpecificOutput.additionalContext`.
//   stop:  Cursor `followup_message`; Claude and Codex `decision: "block"`; Gemini `decision: "deny"`.
//   edit:  Cursor `permission: "allow" | "deny"`; Claude Code and Codex `hookSpecificOutput.permissionDecision`.

/** Context to add at the start of a session. */
export function startOutput(agent, text) {
  if (!text) return {};
  if (agent === 'cursor') return { additional_context: text };
  return { hookSpecificOutput: { hookEventName: 'SessionStart', additionalContext: text } };
}

/** Send the agent back to work with `reason`. */
export function blockOutput(agent, reason) {
  if (agent === 'cursor') return { followup_message: reason };
  if (agent === 'gemini') return { decision: 'deny', reason };
  return { decision: 'block', reason };
}

/** Let the agent stop. `notice` reaches the user on the agents that have a user-facing message field. */
export function allowOutput(agent, notice = '') {
  if (notice && (agent === 'claude' || agent === 'gemini')) return { systemMessage: notice };
  return {};
}

/**
 * Let an edit through. Cursor treats an answer without `permission` as invalid and then BLOCKS the edit
 * (permission hooks fail closed on a malformed answer), so it always gets an explicit allow. The others
 * read `{}` as "no objection", which also keeps their own permission prompts in charge.
 */
export function allowEdit(agent) {
  return agent === 'cursor' ? { permission: 'allow' } : {};
}

/** Refuse an edit. `user` is for the person, `model` is what the agent reads as the reason. */
export function denyEdit(agent, { user, model }) {
  if (agent === 'cursor') return { permission: 'deny', user_message: user, agent_message: model };
  return { hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: model } };
}

/** True for an answer that sends the agent back to work (a failed gate), as `blockOutput` makes them. */
export const isBlock = (out) => Boolean(out?.followup_message) || out?.decision === 'block' || out?.decision === 'deny';

/** JSON with every non-ASCII character escaped, so no terminal encoding can garble it. */
export function asciiJson(value) {
  return JSON.stringify(value).replace(/[\u007f-\uffff]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`);
}
