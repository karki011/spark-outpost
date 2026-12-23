interface MeetingReadiness {
  helper: boolean;
  enabled: boolean;
  model: boolean;
}

export function meetingBlocker({ helper, enabled, model }: MeetingReadiness): string | null {
  if (!helper) return 'This build of Spark Outpost cannot record meetings.';
  if (!enabled) return 'Turn on Voice in Settings → Voice to record meetings.';
  if (!model)
    return 'Voice is still getting its speech model. Settings → Voice shows its download.';
  return null;
}
