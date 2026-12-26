import type { MacAction, SparkAction } from '@spark-outpost/contracts';

function isMac(action: SparkAction): action is MacAction {
  return (
    action.action === 'mac_use_app' ||
    action.action === 'mac_act' ||
    action.action === 'mac_draft' ||
    action.action === 'mac_press'
  );
}

export function MacFacts({ action }: { action: MacAction }) {
  return (
    <dl className="sac-facts">
      <dt>App</dt>
      <dd>
        {action.app} ({action.bundleId})
      </dd>
      {action.action === 'mac_use_app' && (
        <>
          <dt>First step</dt>
          <dd>{action.first}</dd>
        </>
      )}
      {action.action === 'mac_act' && (
        <>
          <dt>First step</dt>
          <dd>{action.did}</dd>
        </>
      )}
      {action.action === 'mac_draft' && (
        <>
          <dt>Document</dt>
          <dd>
            {action.window} · {action.ref}
          </dd>
          <dt>Exact text</dt>
          <dd className="sac-text">{action.text}</dd>
        </>
      )}
      {action.action === 'mac_press' && (
        <>
          <dt>Press</dt>
          <dd>{action.what}</dd>
          {action.window && (
            <>
              <dt>Window</dt>
              <dd>{action.window}</dd>
            </>
          )}
        </>
      )}
    </dl>
  );
}

export function macByline(action: SparkAction, agent: string): string | null {
  if (!isMac(action)) return null;
  if (action.action === 'mac_use_app' && action.pilotIntent === 'open_app')
    return 'Spark can open this app directly.';
  if (action.action === 'mac_use_app' && action.pilotIntent === 'read_app')
    return `${agent} wants to read ${action.app}.`;
  if (action.action === 'mac_use_app') return `${agent} wants to read and use ${action.app}.`;
  if (action.action === 'mac_act')
    return `${agent} wants to press buttons and menus in ${action.app}.`;
  if (action.action === 'mac_draft')
    return `Pilot wants to type into an empty document in ${action.app}.`;
  if (action.pilot) return `Pilot wants to press a control in ${action.app}.`;
  return `${agent} wants to press something that may send, delete, submit or publish.`;
}

export function macNote(action: SparkAction): string | null {
  if (!isMac(action)) return null;
  if (action.action === 'mac_use_app') {
    if (action.pilotIntent === 'open_app')
      return 'Open only. Spark won’t read the window or interact with its controls.';
    if (action.pilotIntent === 'read_app')
      return 'Read only. The window content goes to your model provider.';
    if (action.pilot)
      return 'Only this app and this request. App content goes to your model provider. Other actions need your approval.';
    return 'What the agent reads in this app goes to the model provider, and Spark treats it as untrusted. Allowing covers this app for the rest of this chat.';
  }
  if (action.action === 'mac_act') {
    return 'Allowing covers pressing in this app for the rest of this chat. Sends and deletes still ask each time.';
  }
  if (action.action === 'mac_draft')
    return 'This allows one insertion only. The app may autosave. Spark will not submit the text.';
  return 'Spark asks for every press like this, in every mode. Allowing covers this one press only.';
}
