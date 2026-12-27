import type {
  ArchiveInactiveDays,
  PrGoals,
  BusyEnterAction,
  InvolvementLevel,
  Personality,
  WideWindowLayout,
  ProviderId,
} from '@spark-outpost/contracts';
import type { Queryable } from './db.ts';

export interface ProfileRow {
  display_name: string;
  default_provider: ProviderId | null;
  default_acp_agent_id: string | null;
  onboarding_completed_at: Date | null;
  auto_continue_seconds: number | null;
  pr_ready_for_review: boolean;
  pr_follow_up: boolean;
  pr_follow_up_checks: boolean;
  pr_follow_up_reviews: boolean;
  pr_follow_up_replies: boolean;
  pr_follow_up_ask: boolean;
  pr_follow_up_bots: string[];
  pr_goals: PrGoals;
  personality: Personality;
  agent_instructions: string;
  agent_instructions_file: string;
  default_level: InvolvementLevel;
  default_level_notice: boolean;
  morning_brief: boolean;
  morning_brief_time: string;
  week_recap: boolean;
  week_recap_day: number;
  week_recap_time: string;
  compact_warn_percent: number;
  compact_at_percent: number;
  auto_compact: boolean;
  compact_at_break: boolean;
  handoff_usd: number | null;
  compact_cold_cache: boolean;
  heartbeat: boolean;
  wide_window: WideWindowLayout;
  busy_enter: BusyEnterAction;
  archive_inactive_days: ArchiveInactiveDays;
  terminal_record_like_chat: boolean;
  mac_control: boolean;
  code_mode: boolean;
  chat_delegation: boolean;
  delegation_pairs: string[];
  acp_v2: boolean | null;
  collapse_finished_turns: boolean;
  suggest_as_you_type: boolean;
  compact_idle_conversations: boolean;
  claude_ai_connectors: boolean;
  check_threads: boolean;
  thread_reviewer: unknown;
}

export async function ensureProfile(db: Queryable, workspaceId: string): Promise<ProfileRow> {
  await db.query('INSERT INTO profiles (workspace_id) VALUES ($1) ON CONFLICT DO NOTHING', [
    workspaceId,
  ]);
  const { rows } = await db.query<ProfileRow>(
    `SELECT display_name, default_provider, default_acp_agent_id, onboarding_completed_at, auto_continue_seconds,
       pr_ready_for_review, pr_follow_up, pr_follow_up_checks,
       pr_follow_up_reviews, pr_follow_up_replies, pr_follow_up_ask, pr_follow_up_bots,pr_goals, personality, agent_instructions, agent_instructions_file, default_level,
       default_level_notice,
       morning_brief, compact_warn_percent, compact_at_percent, auto_compact,
       compact_at_break, compact_cold_cache, handoff_usd,
       heartbeat, wide_window, busy_enter, archive_inactive_days, terminal_record_like_chat,
       mac_control, code_mode, chat_delegation, delegation_pairs, acp_v2, collapse_finished_turns, suggest_as_you_type, compact_idle_conversations, claude_ai_connectors,
       check_threads, thread_reviewer,
       week_recap, week_recap_day, to_char(week_recap_time, 'HH24:MI') AS week_recap_time,
       to_char(morning_brief_time, 'HH24:MI') AS morning_brief_time
     FROM profiles WHERE workspace_id = $1`,
    [workspaceId],
  );
  return rows[0]!;
}
