'use strict';

const WORK_PHASES = new Set(['thinking', 'coding', 'wrench', 'reading', 'searching', 'sweat']);

function normalizeToolName(raw) {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 160) return '';
  return trimmed
    .toLowerCase()
    .replace(/^(?:client:|mcp:[^:]+:|default_api:|cortex_step_type_)+/, '');
}

function classifyTool(rawTool) {
  const tool = normalizeToolName(rawTool);
  if (!tool) return 'thinking';
  if (/(?:write|edit|patch|apply_edits|replace_file_content|multi_replace_file_content|create_file|delete_files?)/.test(tool)) {
    return 'coding';
  }
  if (/^(?:exec|run_command|run_checks|command_|shell|terminal|send_command_input|manage_task)/.test(tool) || /run_command|terminal|shell/.test(tool)) {
    return 'wrench';
  }
  if (/^(?:view_file|read_file|read_slices|list_|view_code_item|lookup_skills|get_skill_resources|quick_outline|open_url|open_page|read_resource)|browse|webfetch/.test(tool)) {
    return 'reading';
  }
  if (/(?:search|grep|find|glob|query|batch_search|call_mcp_tool|ctx_search)/.test(tool)) {
    return 'searching';
  }
  return 'thinking';
}

class HookTurnTracker {
  constructor() {
    this.turns = new Map();
    this.maxTurns = 16;
  }

  _key(conversationId) {
    return conversationId || '__default__';
  }

  _getOrCreate(conversationId, now, startTokens = 0) {
    const key = this._key(conversationId);
    let rec = this.turns.get(key);
    if (!rec) {
      rec = {
        turnId: `${now}-${Math.random().toString(36).slice(2, 7)}`,
        startedAt: now,
        updatedAt: now,
        toolCount: 0,
        sawPreToolUse: false,
        hadError: false,
        phase: 'thinking',
        lastTool: '',
        startTokens: Number(startTokens) || 0
      };
      this.turns.set(key, rec);
      while (this.turns.size > this.maxTurns) {
        this.turns.delete(this.turns.keys().next().value);
      }
    }
    return rec;
  }

  onEvent(evt, now = Date.now(), currentTotalTokens = 0) {
    const type = String(evt?.type || '').trim();
    const cid = String(evt?.conversationId || '').trim();
    const toolName = String(evt?.toolName || '').trim();
    const error = String(evt?.error || '').trim();
    const terminationReason = String(evt?.terminationReason || '').trim();
    const key = this._key(cid);

    if (type === 'SessionStart') {
      this.turns.delete(key);
      return { action: 'session-start', phase: 'idle', reward: null };
    }

    if (type === 'PreInvocation') {
      const existing = this.turns.get(key);
      const rec = existing || this._getOrCreate(cid, now, currentTotalTokens);
      rec.updatedAt = now;
      rec.phase = rec.hadError ? 'sweat' : 'thinking';
      return {
        action: 'work-phase',
        phase: rec.phase,
        toolName: '',
        hadError: rec.hadError,
        toolCount: rec.toolCount
      };
    }

    if (type === 'PreToolUse') {
      const rec = this._getOrCreate(cid, now, currentTotalTokens);
      rec.updatedAt = now;
      rec.sawPreToolUse = true;
      rec.toolCount += 1;
      rec.lastTool = toolName;
      const toolPhase = classifyTool(toolName);
      rec.phase = rec.hadError ? 'sweat' : toolPhase;
      return {
        action: 'work-phase',
        phase: rec.phase,
        toolPhase,
        toolName,
        hadError: rec.hadError,
        toolCount: rec.toolCount
      };
    }

    if (type === 'PostToolUse' || type === 'PostInvocation') {
      const rec = this._getOrCreate(cid, now, currentTotalTokens);
      rec.updatedAt = now;
      if (type === 'PostToolUse' && !rec.sawPreToolUse) {
        rec.toolCount += 1;
      }
      if (error) {
        rec.hadError = true;
        return {
          action: 'error',
          phase: 'error',
          toolName: toolName || rec.lastTool,
          error,
          hadError: true,
          toolCount: rec.toolCount
        };
      }
      if (toolName) rec.lastTool = toolName;
      const toolPhase = toolName ? classifyTool(toolName) : rec.phase;
      rec.phase = rec.hadError ? 'sweat' : (WORK_PHASES.has(toolPhase) ? toolPhase : 'thinking');
      return {
        action: 'work-phase',
        phase: rec.phase,
        toolName: rec.lastTool,
        hadError: rec.hadError,
        toolCount: rec.toolCount
      };
    }

    if (type === 'Stop') {
      const rec = this.turns.get(key);
      this.turns.delete(key);
      if (error || /error|fail|abort|cancel|^max_|terminal_custom_hook/i.test(terminationReason)) {
        return {
          action: 'error',
          phase: 'error',
          toolName: toolName || (rec && rec.lastTool) || 'Session',
          error: error || terminationReason || 'stopped',
          reward: null
        };
      }
      const durationMs = rec ? Math.max(0, now - rec.startedAt) : 0;
      const toolCount = rec ? rec.toolCount : 0;
      const tokenDelta = rec && currentTotalTokens > rec.startTokens
        ? currentTotalTokens - rec.startTokens
        : 0;
      let reward = 'done';
      if (tokenDelta >= 15000) reward = 'eat_tokens';
      else if (toolCount >= 4) reward = 'spin';
      else if (durationMs >= 20000) reward = 'proud';
      return {
        action: 'turn-complete',
        phase: 'idle',
        reward,
        toolCount,
        durationMs,
        tokenDelta
      };
    }

    return { action: 'noop', phase: null, reward: null };
  }
}

module.exports = {
  WORK_PHASES,
  normalizeToolName,
  classifyTool,
  HookTurnTracker
};
